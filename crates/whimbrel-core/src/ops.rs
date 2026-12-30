use crate::ai::validate_merged_content;
use crate::error::{Result, SvnError};
use crate::models::{
    BlameLine, ConflictDetail, Credentials, DiffResult, LogEntry, RepoListEntry, StatusEntry,
    SvnInfo, SvnProperty, WcHealth,
};
use crate::path_safety::{
    escape_svn_target, join_svn_url, percent_decode, safe_wc_join, svn_peg_target,
};
use crate::runner::{CancelFlag, OutputCallback, SvnRunner};
use crate::xml::{
    parse_blame_xml, parse_info_xml, parse_list_xml, parse_log_xml, parse_proplist_xml,
    parse_status_xml, parse_tree_conflict_xml,
};
use base64::Engine;
use std::path::Path;

pub struct SvnOps<'a> {
    runner: &'a SvnRunner,
}

impl<'a> SvnOps<'a> {
    pub fn new(runner: &'a SvnRunner) -> Self {
        Self { runner }
    }

    pub async fn version(&self) -> Result<String> {
        let out = self.runner.run_text(&["--version", "--quiet"], None, None, None).await?;
        Ok(out.trim().to_string())
    }

    pub async fn info(&self, target: &str, creds: Option<&Credentials>) -> Result<SvnInfo> {
        let is_url = target.contains("://");
        let owned_target = if is_url {
            escape_svn_target(target)
        } else {
            // SVN does not recognize the verbatim Windows paths returned by std::fs.
            dunce::canonicalize(target)
                .map_err(|e| crate::error::SvnError::Storage(e.to_string()))?
                .to_string_lossy()
                .into_owned()
        };
        let url_hint = if is_url { Some(target) } else { None };
        let xml = self
            .runner
            .run_text(
                &["info", "--xml", "--", owned_target.as_str()],
                None,
                creds,
                url_hint,
            )
            .await?;
        let mut info = parse_info_xml(&xml)?;
        if !is_url && info.path == "." {
            info.path = owned_target;
        }
        Ok(info)
    }

    pub async fn status(
        &self,
        wc_path: &Path,
        show_all: bool,
        creds: Option<&Credentials>,
    ) -> Result<Vec<StatusEntry>> {
        let mut args = vec!["status", "--xml"];
        if show_all {
            args.push("-v");
        }
        let xml = self.runner.run_text(&args, Some(wc_path), creds, None).await?;
        parse_status_xml(&xml, wc_path)
    }

    pub async fn diff_working_file(
        &self,
        wc_path: &Path,
        rel_path: &str,
        item_status: Option<&str>,
        ignore_whitespace: bool,
        creds: Option<&Credentials>,
    ) -> Result<DiffResult> {
        let full_path = safe_wc_join(wc_path, rel_path)?;
        let escaped_rel = escape_svn_target(rel_path);
        if let Some(mime) = image_mime_for_path(rel_path) {
            let base_bytes = self
                .runner
                .run_bytes(
                    &["cat", "-r", "BASE", "--", &escaped_rel],
                    Some(wc_path),
                    creds,
                    None,
                )
                .await
                .ok();
            let working_bytes = std::fs::read(&full_path).ok();
            return Ok(DiffResult {
                path: rel_path.to_string(),
                is_binary: true,
                is_image: true,
                is_unchanged: item_status == Some("normal"),
                plain_content: None,
                unified_diff: String::new(),
                base_image_data_url: base_bytes.map(|b| to_data_url(mime, &b)),
                working_image_data_url: working_bytes.map(|b| to_data_url(mime, &b)),
            });
        }

        // For unchanged ("normal") files, return a clean read-only file preview instead of a fake diff
        if item_status == Some("normal") {
            if full_path.is_file() {
                if let Ok(bytes) = std::fs::read(&full_path) {
                    if bytes.iter().take(8192).any(|&b| b == 0) {
                        return Ok(DiffResult {
                            path: rel_path.to_string(),
                            is_binary: true,
                            is_image: false,
                            is_unchanged: true,
                            plain_content: None,
                            unified_diff: String::new(),
                            base_image_data_url: None,
                            working_image_data_url: None,
                        });
                    }
                    let text = String::from_utf8_lossy(&bytes).to_string();
                    return Ok(DiffResult {
                        path: rel_path.to_string(),
                        is_binary: false,
                        is_image: false,
                        is_unchanged: true,
                        plain_content: Some(text),
                        unified_diff: String::new(),
                        base_image_data_url: None,
                        working_image_data_url: None,
                    });
                }
            }
            return Ok(DiffResult {
                path: rel_path.to_string(),
                is_binary: false,
                is_image: false,
                is_unchanged: true,
                plain_content: None,
                unified_diff: String::new(),
                base_image_data_url: None,
                working_image_data_url: None,
            });
        }

        let mut diff_args = vec!["diff"];
        if ignore_whitespace {
            diff_args.push("-x");
            diff_args.push("-w");
        }
        diff_args.push("--");
        diff_args.push(&escaped_rel);

        let diff_out = match self
            .runner
            .run_text(&diff_args, Some(wc_path), creds, None)
            .await
        {
            Ok(out) => out,
            Err(err)
                if matches!(item_status, Some("unversioned") | Some("added"))
                    && full_path.is_file() =>
            {
                let _ = err;
                String::new()
            }
            Err(err) => return Err(err),
        };

        // Only genuinely unversioned files get a synthesized "new file" diff.
        if diff_out.trim().is_empty()
            && full_path.is_file()
            && matches!(item_status, Some("unversioned") | Some("added"))
        {
            if let Ok(bytes) = std::fs::read(&full_path) {
                if bytes.iter().take(8192).any(|&b| b == 0) {
                    return Ok(DiffResult {
                        path: rel_path.to_string(),
                        is_binary: true,
                        is_image: false,
                        is_unchanged: false,
                        plain_content: None,
                        unified_diff: String::new(),
                        base_image_data_url: None,
                        working_image_data_url: None,
                    });
                }
                let text = String::from_utf8_lossy(&bytes);
                let line_count = text.lines().count().max(1);
                let mut synth = format!(
                    "Index: {rel_path}\n===================================================================\n--- {rel_path}\t(nonexistent)\n+++ {rel_path}\t(working copy)\n@@ -0,0 +1,{line_count} @@\n"
                );
                for line in text.lines() {
                    synth.push('+');
                    synth.push_str(line);
                    synth.push('\n');
                }
                return Ok(DiffResult {
                    path: rel_path.to_string(),
                    is_binary: false,
                    is_image: false,
                    is_unchanged: false,
                    plain_content: None,
                    unified_diff: synth,
                    base_image_data_url: None,
                    working_image_data_url: None,
                });
            }
        }

        if diff_out.trim().is_empty() && full_path.is_file() {
            if let Ok(bytes) = std::fs::read(&full_path) {
                let is_bin = bytes.iter().take(8192).any(|&b| b == 0);
                if is_bin {
                    return Ok(DiffResult {
                        path: rel_path.to_string(),
                        is_binary: true,
                        is_image: false,
                        is_unchanged: true,
                        plain_content: None,
                        unified_diff: String::new(),
                        base_image_data_url: None,
                        working_image_data_url: None,
                    });
                }
                let text = String::from_utf8_lossy(&bytes).to_string();
                return Ok(DiffResult {
                    path: rel_path.to_string(),
                    is_binary: false,
                    is_image: false,
                    is_unchanged: true,
                    plain_content: Some(text),
                    unified_diff: String::new(),
                    base_image_data_url: None,
                    working_image_data_url: None,
                });
            }
        }

        let is_binary = diff_out.contains("Cannot display: file marked as a binary type.");
        Ok(DiffResult {
            path: rel_path.to_string(),
            is_binary,
            is_image: false,
            is_unchanged: false,
            plain_content: None,
            unified_diff: diff_out,
            base_image_data_url: None,
            working_image_data_url: None,
        })
    }

    pub async fn cat_base(
        &self,
        wc_path: &Path,
        rel_path: &str,
        creds: Option<&Credentials>,
    ) -> Result<Vec<u8>> {
        safe_wc_join(wc_path, rel_path)?;
        let escaped = escape_svn_target(rel_path);
        self.runner
            .run_bytes(
                &["cat", "-r", "BASE", "--", &escaped],
                Some(wc_path),
                creds,
                None,
            )
            .await
    }

    pub async fn diff_revision(
        &self,
        target: &str,
        revision: i64,
        path_filter: Option<&str>,
        creds: Option<&Credentials>,
    ) -> Result<DiffResult> {
        let rev_arg = revision.to_string();
        let is_url = target.contains("://");
        let local_path = if is_url { None } else { Some(Path::new(target)) };
        let local_cwd = local_path.and_then(|p| {
            if p.is_file() {
                p.parent().filter(|d| !d.as_os_str().is_empty())
            } else {
                Some(p)
            }
        });
        let target_is_file = local_path.map(|p| p.is_file()).unwrap_or(false);
        let mut cwd = local_cwd;
        let mut url_hint: Option<String> = if is_url { Some(target.to_string()) } else { None };

        let mut args: Vec<String> = vec!["diff".into(), "-c".into(), rev_arg];
        if let Some(p) = path_filter {
            let cli_target = if is_url {
                if p.starts_with('/') {
                    // `svn log -v` paths are repository-root-relative, while the log target
                    // may point at a subdirectory URL.
                    let info = self.info(target, creds).await?;
                    join_svn_url(&info.repo_root, p)
                } else {
                    join_svn_url(target, p)
                }
            } else if p.starts_with('/') {
                let base = local_cwd.unwrap_or_else(|| Path::new("."));
                let info = self.info(&base.to_string_lossy(), creds).await?;
                let base_rel = info
                    .url
                    .strip_prefix(info.repo_root.trim_end_matches('/'))
                    .map(percent_decode)
                    .unwrap_or_default();
                let base_rel = base_rel.trim_end_matches('/');
                let inside = base_rel.is_empty()
                    || p == base_rel
                    || p
                        .strip_prefix(base_rel)
                        .is_some_and(|rest| rest.starts_with('/'));
                if inside {
                    let rel = if base_rel.is_empty() {
                        p.trim_start_matches('/')
                    } else {
                        p[base_rel.len()..].trim_start_matches('/')
                    };
                    let rel = if rel.is_empty() { "." } else { rel };
                    safe_wc_join(base, rel)?;
                    rel.to_string()
                } else {
                    // Pre-copy history can reference paths outside a subdirectory checkout;
                    // diff them against the repository URL instead of the local working copy.
                    let full_target = join_svn_url(&info.repo_root, p);
                    cwd = None;
                    url_hint = Some(full_target.clone());
                    full_target
                }
            } else {
                let base = local_cwd.unwrap_or_else(|| Path::new("."));
                let rel = p.trim_start_matches('/');
                safe_wc_join(base, rel)?;
                rel.to_string()
            };
            args.push("--".into());
            args.push(escape_svn_target(&cli_target));
        } else {
            let cli_target = if is_url {
                escape_svn_target(target)
            } else if target_is_file {
                escape_svn_target(
                    local_path
                        .and_then(|p| p.file_name())
                        .and_then(|n| n.to_str())
                        .unwrap_or("."),
                )
            } else {
                ".".to_string()
            };
            args.push("--".into());
            args.push(cli_target);
        }
        let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();

        let unified_diff = self
            .runner
            .run_text(&arg_refs, cwd, creds, url_hint.as_deref())
            .await?;
        let is_binary = unified_diff.contains("Cannot display: file marked as a binary type.");

        Ok(DiffResult {
            path: path_filter.unwrap_or(target).to_string(),
            is_binary,
            is_image: false,
            is_unchanged: false,
            plain_content: None,
            unified_diff,
            base_image_data_url: None,
            working_image_data_url: None,
        })
    }

    pub async fn diff_range(
        &self,
        target: &str,
        from_rev: i64,
        to_rev: i64,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        let range = format!("{from_rev}:{to_rev}");
        let is_url = target.contains("://");
        let escaped_target = escape_svn_target(target);
        let (cwd, target_arg, url_hint) = if is_url {
            (None, escaped_target.as_str(), Some(target))
        } else {
            (Some(Path::new(target)), ".", None)
        };
        self.runner
            .run_text(&["diff", "-r", &range, "--", target_arg], cwd, creds, url_hint)
            .await
    }

    pub async fn update(&self, wc_path: &Path, creds: Option<&Credentials>) -> Result<String> {
        self.runner.run_text(&["update"], Some(wc_path), creds, None).await
    }

    pub async fn update_streaming(
        &self,
        wc_path: &Path,
        revision: Option<i64>,
        creds: Option<&Credentials>,
        cancel: Option<CancelFlag>,
        on_output: Option<OutputCallback>,
    ) -> Result<String> {
        let rev_arg = match revision {
            Some(rev) if rev <= 0 => return Err(SvnError::InvalidRevision(rev)),
            Some(rev) => Some(rev.to_string()),
            None => None,
        };
        let mut args: Vec<&str> = vec!["update"];
        if let Some(rev) = rev_arg.as_deref() {
            args.push("-r");
            args.push(rev);
        }
        self.runner
            .run_text_streaming(&args, Some(wc_path), creds, None, cancel, on_output)
            .await
    }

    pub async fn commit(
        &self,
        wc_path: &Path,
        paths: &[String],
        message: &str,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        self.commit_streaming(wc_path, paths, message, creds, None, None).await
    }

    pub async fn commit_streaming(
        &self,
        wc_path: &Path,
        paths: &[String],
        message: &str,
        creds: Option<&Credentials>,
        cancel: Option<CancelFlag>,
        on_output: Option<OutputCallback>,
    ) -> Result<String> {
        let escaped: Vec<String> = paths
            .iter()
            .map(|p| {
                safe_wc_join(wc_path, p)?;
                Ok(escape_svn_target(p))
            })
            .collect::<Result<Vec<_>>>()?;
        let mut args: Vec<&str> = vec!["commit", "-m", message, "--"];
        args.extend(escaped.iter().map(String::as_str));
        self.runner
            .run_text_streaming(&args, Some(wc_path), creds, None, cancel, on_output)
            .await
    }

    pub async fn revert(&self, wc_path: &Path, paths: &[String]) -> Result<String> {
        let escaped = escape_rel_paths(wc_path, paths)?;
        let mut args: Vec<&str> = vec!["revert", "-R", "--"];
        args.extend(escaped.iter().map(String::as_str));
        self.runner.run_text(&args, Some(wc_path), None, None).await
    }

    pub async fn add(&self, wc_path: &Path, paths: &[String]) -> Result<String> {
        let escaped = escape_rel_paths(wc_path, paths)?;
        let mut args: Vec<&str> = vec!["add", "--parents", "--"];
        args.extend(escaped.iter().map(String::as_str));
        self.runner.run_text(&args, Some(wc_path), None, None).await
    }

    pub async fn delete(&self, wc_path: &Path, paths: &[String], force: bool) -> Result<String> {
        let escaped = escape_rel_paths(wc_path, paths)?;
        let mut args: Vec<&str> = vec!["delete"];
        if force {
            args.push("--force");
        }
        args.push("--");
        args.extend(escaped.iter().map(String::as_str));
        self.runner.run_text(&args, Some(wc_path), None, None).await
    }

    pub async fn cleanup(&self, wc_path: &Path) -> Result<String> {
        self.runner
            .run_text(&["cleanup"], Some(wc_path), None, None)
            .await
    }

    async fn path_status(
        &self,
        wc_path: &Path,
        rel_path: &str,
        creds: Option<&Credentials>,
    ) -> Result<Option<StatusEntry>> {
        let escaped = escape_svn_target(rel_path);
        let xml = self
            .runner
            .run_text(
                &["status", "--xml", "--", &escaped],
                Some(wc_path),
                creds,
                None,
            )
            .await?;
        let entries = parse_status_xml(&xml, wc_path)?;
        Ok(entries.into_iter().find(|entry| entry.path == rel_path))
    }

    async fn tree_conflict_info(
        &self,
        wc_path: &Path,
        rel_path: &str,
        creds: Option<&Credentials>,
    ) -> Result<Option<crate::models::TreeConflictInfo>> {
        let escaped = escape_svn_target(rel_path);
        let xml = self
            .runner
            .run_text(
                &["info", "--xml", "--", &escaped],
                Some(wc_path),
                creds,
                None,
            )
            .await?;
        parse_tree_conflict_xml(&xml)
    }

    /// Read-only structured detail for one conflicted working-copy path.
    pub async fn conflict_detail(
        &self,
        wc_path: &Path,
        rel_path: &str,
        creds: Option<&Credentials>,
    ) -> Result<ConflictDetail> {
        safe_wc_join(wc_path, rel_path)?;
        let entry = self.path_status(wc_path, rel_path, creds).await?;
        let mut detail =
            crate::conflict::build_conflict_detail(wc_path, rel_path, entry.as_ref())?;
        if detail.is_tree_conflict {
            detail.tree_conflict = self
                .tree_conflict_info(wc_path, rel_path, creds)
                .await
                .ok()
                .flatten();
        }
        Ok(detail)
    }

    pub async fn resolve(
        &self,
        wc_path: &Path,
        paths: &[String],
        accept: &str,
    ) -> Result<String> {
        const ACCEPT_MODES: [&str; 6] = [
            "base",
            "working",
            "mine-conflict",
            "theirs-conflict",
            "mine-full",
            "theirs-full",
        ];
        if !ACCEPT_MODES.contains(&accept) {
            return Err(SvnError::CommandFailed {
                code: None,
                stderr: format!("Unsupported SVN resolve accept mode: {accept}"),
            });
        }
        let escaped = escape_rel_paths(wc_path, paths)?;
        let mut args: Vec<&str> = vec!["resolve", "--accept", accept, "--"];
        args.extend(escaped.iter().map(String::as_str));
        self.runner.run_text(&args, Some(wc_path), None, None).await
    }

    /// Read the current working file as text for conflict previews (no SVN round-trip).
    pub async fn read_working_file_text(&self, wc_path: &Path, rel_path: &str) -> Result<String> {
        let full = safe_wc_join(wc_path, rel_path)?;
        if !full.is_file() {
            return Err(crate::error::SvnError::CommandFailed {
                code: None,
                stderr: format!("Working file is missing: {rel_path}"),
            });
        }
        let bytes = std::fs::read(&full)?;
        if bytes.contains(&0) || std::str::from_utf8(&bytes).is_err() {
            return Err(crate::error::SvnError::CommandFailed {
                code: None,
                stderr: format!("Not a UTF-8 text file: {rel_path}"),
            });
        }
        Ok(String::from_utf8(bytes).expect("validated UTF-8"))
    }

    /// Write an AI-merged text result back to the working file (preserving its EOL style)
    /// and resolve the conflict with `svn resolve --accept working` as one action.
    pub async fn apply_conflict_merge(
        &self,
        wc_path: &Path,
        rel_path: &str,
        merged: &str,
    ) -> Result<()> {
        validate_merged_content(merged)?;
        let full = safe_wc_join(wc_path, rel_path)?;
        if !full.is_file() {
            return Err(crate::error::SvnError::CommandFailed {
                code: None,
                stderr: format!("Conflicted working file is missing: {rel_path}"),
            });
        }
        let existing = std::fs::read(&full)?;
        if existing.contains(&0) || std::str::from_utf8(&existing).is_err() {
            return Err(crate::error::SvnError::CommandFailed {
                code: None,
                stderr: format!("Cannot apply an AI merge to a binary file: {rel_path}"),
            });
        }
        let use_crlf = existing.windows(2).any(|w| w == b"\r\n");
        let normalized = merged.replace("\r\n", "\n");
        let bytes = if use_crlf {
            normalized.replace('\n', "\r\n").into_bytes()
        } else {
            normalized.into_bytes()
        };
        std::fs::write(&full, bytes)?;
        self.resolve(wc_path, &[rel_path.to_string()], "working")
            .await?;
        Ok(())
    }

    pub async fn lock(
        &self,
        wc_path: &Path,
        paths: &[String],
        message: Option<&str>,
        steal: bool,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        let escaped = escape_rel_paths(wc_path, paths)?;
        let mut args: Vec<&str> = vec!["lock"];
        if steal {
            args.push("--force");
        }
        if let Some(m) = message {
            args.push("-m");
            args.push(m);
        }
        args.push("--");
        args.extend(escaped.iter().map(String::as_str));
        self.runner.run_text(&args, Some(wc_path), creds, None).await
    }

    pub async fn unlock(
        &self,
        wc_path: &Path,
        paths: &[String],
        force: bool,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        let escaped = escape_rel_paths(wc_path, paths)?;
        let mut args: Vec<&str> = vec!["unlock"];
        if force {
            args.push("--force");
        }
        args.push("--");
        args.extend(escaped.iter().map(String::as_str));
        self.runner.run_text(&args, Some(wc_path), creds, None).await
    }

    pub async fn changelist_add(
        &self,
        wc_path: &Path,
        name: &str,
        paths: &[String],
    ) -> Result<String> {
        let escaped = escape_rel_paths(wc_path, paths)?;
        let mut args: Vec<&str> = vec!["changelist", "--", name];
        args.extend(escaped.iter().map(String::as_str));
        self.runner.run_text(&args, Some(wc_path), None, None).await
    }

    pub async fn changelist_remove(&self, wc_path: &Path, paths: &[String]) -> Result<String> {
        let escaped = escape_rel_paths(wc_path, paths)?;
        let mut args: Vec<&str> = vec!["changelist", "--remove", "--"];
        args.extend(escaped.iter().map(String::as_str));
        self.runner.run_text(&args, Some(wc_path), None, None).await
    }

    pub async fn log(
        &self,
        target: &str,
        limit: u32,
        search: Option<&str>,
        start_rev: Option<i64>,
        file_path: Option<&str>,
        creds: Option<&Credentials>,
    ) -> Result<Vec<LogEntry>> {
        let limit_str = limit.max(1).to_string();
        let rev_range = match start_rev {
            Some(r) if r > 0 => format!("{r}:0"),
            _ => "HEAD:0".to_string(),
        };
        let is_url = target.contains("://");
        let target_owned: String;
        let cwd: Option<&Path>;
        let url_hint: Option<&str>;
        if is_url {
            target_owned = match file_path.filter(|p| !p.trim().is_empty()) {
                Some(p) => escape_svn_target(&join_svn_url(target, p)),
                None => escape_svn_target(target),
            };
            cwd = None;
            url_hint = Some(target);
        } else {
            let path = Path::new(target);
            let (base, rel) = if path.is_file() {
                (
                    path.parent()
                        .filter(|d| !d.as_os_str().is_empty())
                        .unwrap_or_else(|| Path::new(".")),
                    path.file_name().and_then(|n| n.to_str()).unwrap_or(".").to_string(),
                )
            } else {
                (
                    path,
                    file_path
                        .filter(|p| !p.trim().is_empty())
                        .map(|p| p.trim_start_matches('/').to_string())
                        .unwrap_or_else(|| ".".to_string()),
                )
            };
            if rel != "." {
                safe_wc_join(base, &rel)?;
            }
            target_owned = escape_svn_target(&rel);
            cwd = Some(base);
            url_hint = None;
        }
        let mut args: Vec<&str> = vec!["log", "-v", "--xml", "-r", &rev_range, "-l", &limit_str];
        if let Some(q) = search.filter(|s| !s.trim().is_empty()) {
            args.push("--search");
            args.push(q);
        }
        args.push("--");
        args.push(&target_owned);
        let xml = self.runner.run_text(&args, cwd, creds, url_hint).await?;
        parse_log_xml(&xml)
    }

    pub async fn log_range(
        &self,
        target: &str,
        from_rev: i64,
        to_rev: i64,
        creds: Option<&Credentials>,
    ) -> Result<Vec<LogEntry>> {
        let range = format!("{to_rev}:{from_rev}");
        let is_url = target.contains("://");
        let escaped_target = escape_svn_target(target);
        let (cwd, target_arg, url_hint) = if is_url {
            (None, escaped_target.as_str(), Some(target))
        } else {
            (Some(Path::new(target)), ".", None)
        };
        let xml = self
            .runner
            .run_text(
                &["log", "-v", "--xml", "-r", &range, "--", target_arg],
                cwd,
                creds,
                url_hint,
            )
            .await?;
        parse_log_xml(&xml)
    }

    pub async fn add_ignore(
        &self,
        wc_path: &Path,
        rel_path: &str,
        by_extension: bool,
    ) -> Result<String> {
        safe_wc_join(wc_path, rel_path)?;
        let p = Path::new(rel_path);
        let parent = p
            .parent()
            .filter(|d| !d.as_os_str().is_empty())
            .map(|d| d.to_string_lossy().to_string())
            .unwrap_or_else(|| ".".to_string());
        let file_name = p
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| rel_path.to_string());
        let pattern = if by_extension {
            if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
                format!("*.{ext}")
            } else {
                file_name
            }
        } else {
            file_name
        };

        let existing = match self
            .runner
            .run_text(
                &["propget", "svn:ignore", "--", &escape_svn_target(&parent)],
                Some(wc_path),
                None,
                None,
            )
            .await
        {
            Ok(text) => text,
            Err(crate::error::SvnError::CommandFailed { code: Some(1), stderr })
                if stderr.contains("W200017")
                    || stderr
                        .to_lowercase()
                        .contains("property 'svn:ignore' not found") =>
            {
                String::new()
            }
            Err(err) => return Err(err),
        };
        let mut lines: Vec<String> = existing
            .lines()
            .map(|l| l.trim().to_string())
            .filter(|l| !l.is_empty())
            .collect();
        if !lines.iter().any(|l| l == &pattern) {
            lines.push(pattern.clone());
        }
        let next_val = lines.join("\n");
        self.runner
            .run_text(
                &["propset", "svn:ignore", &next_val, "--", &escape_svn_target(&parent)],
                Some(wc_path),
                None,
                None,
            )
            .await
    }

    pub async fn list_props(&self, wc_path: &Path, rel_path: &str) -> Result<Vec<SvnProperty>> {
        safe_wc_join(wc_path, rel_path)?;
        let escaped = escape_svn_target(rel_path);
        let xml = self
            .runner
            .run_text(
                &["proplist", "-v", "--xml", "--", &escaped],
                Some(wc_path),
                None,
                None,
            )
            .await?;
        parse_proplist_xml(&xml)
    }

    pub async fn set_prop(
        &self,
        wc_path: &Path,
        rel_path: &str,
        name: &str,
        value: &str,
    ) -> Result<String> {
        safe_wc_join(wc_path, rel_path)?;
        let escaped = escape_svn_target(rel_path);
        self.runner
            .run_text(
                &["propset", name, value, "--", &escaped],
                Some(wc_path),
                None,
                None,
            )
            .await
    }

    pub async fn del_prop(
        &self,
        wc_path: &Path,
        rel_path: &str,
        name: &str,
    ) -> Result<String> {
        safe_wc_join(wc_path, rel_path)?;
        let escaped = escape_svn_target(rel_path);
        self.runner
            .run_text(
                &["propdel", name, "--", &escaped],
                Some(wc_path),
                None,
                None,
            )
            .await
    }

    pub async fn create_patch(
        &self,
        wc_path: &Path,
        paths: &[String],
        creds: Option<&Credentials>,
    ) -> Result<String> {
        let escaped = escape_rel_paths(wc_path, paths)?;
        let mut args: Vec<&str> = vec!["diff", "--"];
        args.extend(escaped.iter().map(String::as_str));
        self.runner.run_text(&args, Some(wc_path), creds, None).await
    }

    pub async fn apply_patch(
        &self,
        wc_path: &Path,
        patch_file: &Path,
        dry_run: bool,
    ) -> Result<String> {
        let patch_str = patch_file.to_string_lossy().to_string();
        let mut args = vec!["patch"];
        if dry_run {
            args.push("--dry-run");
        }
        args.push("--");
        args.push(&patch_str);
        if dry_run {
            let out = self.runner.run_text(&args, Some(wc_path), None, None).await?;
            if patch_output_has_conflict(&out) {
                return Err(crate::error::SvnError::CommandFailed {
                    code: None,
                    stderr: format!("Patch conflicts or rejected hunks:\n{out}"),
                });
            }
            return Ok(out);
        }
        // Preflight with --dry-run so conflicting patches never partially modify the working copy.
        let dry_args = vec!["patch", "--dry-run", "--", &patch_str];
        let dry_out = self
            .runner
            .run_text(&dry_args, Some(wc_path), None, None)
            .await?;
        if patch_output_has_conflict(&dry_out) {
            return Err(crate::error::SvnError::CommandFailed {
                code: None,
                stderr: format!("Patch conflicts or rejected hunks (not applied):\n{dry_out}"),
            });
        }
        let out = self.runner.run_text(&args, Some(wc_path), None, None).await?;
        if patch_output_has_conflict(&out) {
            return Err(crate::error::SvnError::CommandFailed {
                code: None,
                stderr: format!("Patch applied with conflicts or rejected hunks:\n{out}"),
            });
        }
        Ok(out)
    }

    pub async fn list(&self, url: &str, creds: Option<&Credentials>) -> Result<Vec<RepoListEntry>> {
        let escaped = escape_svn_target(url);
        let xml = self
            .runner
            .run_text(&["list", "--xml", "--", &escaped], None, creds, Some(url))
            .await?;
        parse_list_xml(&xml)
    }

    pub async fn checkout(
        &self,
        url: &str,
        dest: &Path,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        self.checkout_streaming(url, dest, creds, None, None).await
    }

    pub async fn checkout_streaming(
        &self,
        url: &str,
        dest: &Path,
        creds: Option<&Credentials>,
        cancel: Option<CancelFlag>,
        on_output: Option<OutputCallback>,
    ) -> Result<String> {
        let dest_str = escape_svn_target(&dest.to_string_lossy());
        let escaped_url = escape_svn_target(url);
        self.runner
            .run_text_streaming(
                &["checkout", "--", &escaped_url, &dest_str],
                None,
                creds,
                Some(url),
                cancel,
                on_output,
            )
            .await
    }

    pub async fn blame(
        &self,
        wc_path: &Path,
        rel_path: &str,
        creds: Option<&Credentials>,
    ) -> Result<Vec<BlameLine>> {
        self.blame_opts(wc_path, rel_path, None, false, creds).await
    }

    pub async fn blame_opts(
        &self,
        wc_path: &Path,
        rel_path: &str,
        revision: Option<i64>,
        ignore_whitespace: bool,
        creds: Option<&Credentials>,
    ) -> Result<Vec<BlameLine>> {
        let peg_target = svn_peg_target(rel_path, revision);
        safe_wc_join(wc_path, rel_path)?;
        let mut args: Vec<&str> = vec!["blame", "--xml"];
        if ignore_whitespace {
            args.push("-x");
            args.push("-w");
        }
        args.push("--");
        args.push(&peg_target);
        let xml = self
            .runner
            .run_text(&args, Some(wc_path), creds, None)
            .await?;
        let content = if let Some(rev) = revision {
            let rev_target = format!("{rel_path}@{rev}");
            self.runner
                .run_text(
                    &["cat", "-r", &rev.to_string(), "--", &rev_target],
                    Some(wc_path),
                    creds,
                    None,
                )
                .await?
        } else {
            std::fs::read_to_string(safe_wc_join(wc_path, rel_path)?)?
        };
        parse_blame_xml(&xml, &content)
    }

    pub async fn switch(
        &self,
        wc_path: &Path,
        target_url: &str,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        let escaped = escape_svn_target(target_url);
        self.runner
            .run_text(
                &["switch", "--", &escaped],
                Some(wc_path),
                creds,
                Some(target_url),
            )
            .await
    }

    pub async fn merge(
        &self,
        wc_path: &Path,
        source_url: &str,
        revision_range: Option<&str>,
        dry_run: bool,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        self.merge_streaming(wc_path, source_url, revision_range, dry_run, creds, None, None)
            .await
    }

    pub async fn merge_streaming(
        &self,
        wc_path: &Path,
        source_url: &str,
        revision_range: Option<&str>,
        dry_run: bool,
        creds: Option<&Credentials>,
        cancel: Option<CancelFlag>,
        on_output: Option<OutputCallback>,
    ) -> Result<String> {
        let mut args = vec!["merge"];
        if dry_run {
            args.push("--dry-run");
        }
        if let Some(range) = revision_range.filter(|s| !s.trim().is_empty()) {
            args.push("-c");
            args.push(range);
        }
        let escaped_source = escape_svn_target(source_url);
        args.push("--");
        args.push(&escaped_source);
        self.runner
            .run_text_streaming(&args, Some(wc_path), creds, Some(source_url), cancel, on_output)
            .await
    }

    pub async fn reverse_merge(
        &self,
        wc_path: &Path,
        revision: i64,
        rel_path: Option<&str>,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        if revision < 0 {
            return Err(crate::error::SvnError::CommandFailed {
                code: None,
                stderr: "Revision must be non-negative".into(),
            });
        }
        let rev_flag = format!("-{revision}");
        let target = match rel_path.filter(|p| !p.trim().is_empty()) {
            Some(p) => {
                safe_wc_join(wc_path, p)?;
                // Resolve relative to this working copy's actual URL (handles subdir checkouts).
                let info = self.info(&wc_path.to_string_lossy(), creds).await?;
                join_svn_url(&info.url, p)
            }
            None => ".".to_string(),
        };
        let escaped_target = escape_svn_target(&target);
        self.runner
            .run_text(
                &["merge", "-c", &rev_flag, "--", &escaped_target],
                Some(wc_path),
                creds,
                None,
            )
            .await
    }

    pub async fn copy_branch_or_tag(
        &self,
        src_url: &str,
        dst_url: &str,
        message: &str,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        let src = escape_svn_target(src_url);
        let dst = escape_svn_target(dst_url);
        self.runner
            .run_text(
                &["copy", "-m", message, "--parents", "--", &src, &dst],
                None,
                creds,
                Some(src_url),
            )
            .await
    }

    pub async fn mkdir_remote(
        &self,
        url: &str,
        message: &str,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        let url_arg = escape_svn_target(url);
        self.runner
            .run_text(
                &["mkdir", "-m", message, "--parents", "--", &url_arg],
                None,
                creds,
                Some(url),
            )
            .await
    }

    pub async fn delete_remote(
        &self,
        url: &str,
        message: &str,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        let url_arg = escape_svn_target(url);
        self.runner
            .run_text(&["delete", "-m", message, "--", &url_arg], None, creds, Some(url))
            .await
    }

    pub async fn move_remote(
        &self,
        src_url: &str,
        dst_url: &str,
        message: &str,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        let src = escape_svn_target(src_url);
        let dst = escape_svn_target(dst_url);
        self.runner
            .run_text(
                &["move", "-m", message, "--", &src, &dst],
                None,
                creds,
                Some(src_url),
            )
            .await
    }

    pub async fn import_remote(
        &self,
        local_path: &Path,
        dst_url: &str,
        message: &str,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        let local = local_path.to_string_lossy().to_string();
        let local_arg = escape_svn_target(&local);
        let dst = escape_svn_target(dst_url);
        self.runner
            .run_text(
                &["import", "-m", message, "--force", "--", &local_arg, &dst],
                None,
                creds,
                Some(dst_url),
            )
            .await
    }

    pub async fn export(
        &self,
        target: &str,
        dest: &Path,
        revision: Option<i64>,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        let dest_str = escape_svn_target(&dest.to_string_lossy());
        let rev_arg = revision.map(|r| r.to_string());
        let escaped_target = escape_svn_target(target);
        let mut args: Vec<&str> = vec!["export"];
        if let Some(ref r) = rev_arg {
            args.push("-r");
            args.push(r.as_str());
        }
        args.push("--");
        args.push(&escaped_target);
        args.push(&dest_str);
        let is_url = target.contains("://");
        let url_hint = if is_url { Some(target) } else { None };
        self.runner.run_text(&args, None, creds, url_hint).await
    }

    pub async fn relocate(
        &self,
        wc_path: &Path,
        from_url: &str,
        to_url: &str,
    ) -> Result<String> {
        let from_arg = escape_svn_target(from_url);
        let to_arg = escape_svn_target(to_url);
        self.runner
            .run_text(
                &["relocate", "--", &from_arg, &to_arg],
                Some(wc_path),
                None,
                Some(to_url),
            )
            .await
    }

    pub async fn revision_info(
        &self,
        target: &str,
        revision: i64,
        creds: Option<&Credentials>,
    ) -> Result<LogEntry> {
        let rev_arg = revision.to_string();
        let is_url = target.contains("://");
        let escaped_target = escape_svn_target(target);
        let cwd: Option<&Path>;
        let local_file_arg;
        let target_arg: &str;
        let url_hint: Option<&str>;
        if is_url {
            cwd = None;
            target_arg = &escaped_target;
            url_hint = Some(target);
        } else {
            let path = Path::new(target);
            if path.is_file() {
                cwd = path.parent().filter(|d| !d.as_os_str().is_empty());
                local_file_arg = escape_svn_target(
                    path.file_name().and_then(|n| n.to_str()).unwrap_or("."),
                );
                target_arg = &local_file_arg;
            } else {
                cwd = Some(path);
                target_arg = ".";
            }
            url_hint = None;
        }
        let xml = self
            .runner
            .run_text(
                &["log", "-v", "--xml", "-r", &rev_arg, "--", target_arg],
                cwd,
                creds,
                url_hint,
            )
            .await?;
        parse_log_xml(&xml)?
            .into_iter()
            .next()
            .ok_or_else(|| crate::error::SvnError::XmlParse(format!("Revision r{revision} not found")))
    }

    pub async fn health(
        &self,
        wc_path: &Path,
        creds: Option<&Credentials>,
    ) -> Result<WcHealth> {
        let path_str = wc_path.to_string_lossy().to_string();
        let info = self.info(&path_str, creds).await?;
        let entries = self.status(wc_path, false, creds).await?;
        let mut modified = 0;
        let mut added = 0;
        let mut deleted = 0;
        let mut conflicted = 0;
        let mut missing = 0;
        let mut unversioned = 0;
        let mut locked = 0;
        for e in &entries {
            if e.lock.is_some() {
                locked += 1;
            }
            if e.tree_conflicted {
                conflicted += 1;
            }
            match e.item_status.as_str() {
                "modified" => modified += 1,
                "added" | "replaced" => added += 1,
                "deleted" => deleted += 1,
                "conflicted" => {
                    if !e.tree_conflicted {
                        conflicted += 1;
                    }
                }
                "missing" => missing += 1,
                "unversioned" => unversioned += 1,
                _ => {}
            }
        }
        let svnversion = self.runner.run_svnversion(wc_path).await;
        // svnversion appends flags like 'M' (local modifications) after the revision;
        // only ':' or 'S'/'P' indicate mixed revisions or switched paths.
        let mixed_revisions = svnversion
            .as_deref()
            .map(|s| s.contains(':') || s.contains('S') || s.contains('P'))
            .unwrap_or(false);
        Ok(WcHealth {
            path: info.path,
            url: info.url,
            repo_root: info.repo_root,
            revision: info.revision,
            last_changed_rev: info.last_changed_rev,
            last_changed_author: info.last_changed_author,
            last_changed_date: info.last_changed_date,
            modified,
            added,
            deleted,
            conflicted,
            missing,
            unversioned,
            locked,
            mixed_revisions,
            svnversion,
        })
    }
}

fn escape_rel_paths(wc_path: &Path, paths: &[String]) -> Result<Vec<String>> {
    paths
        .iter()
        .map(|p| {
            safe_wc_join(wc_path, p)?;
            Ok(escape_svn_target(p))
        })
        .collect()
}

fn patch_output_has_conflict(out: &str) -> bool {
    let lower = out.to_lowercase();
    out.lines().any(|l| {
        let t = l.trim_start();
        t.starts_with("C ") || t.starts_with("C\t") || t.starts_with("C   ")
    }) || lower.contains("rejected hunk")
        || lower.contains("text conflicts:")
        || lower.contains("property conflicts:")
}

pub(crate) fn image_mime_for_path(path: &str) -> Option<&'static str> {
    let ext = Path::new(path)
        .extension()
        .and_then(|s| s.to_str())?
        .to_ascii_lowercase();
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "svg" => Some("image/svg+xml"),
        "bmp" => Some("image/bmp"),
        _ => None,
    }
}

pub(crate) fn to_data_url(mime: &str, bytes: &[u8]) -> String {
    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    format!("data:{mime};base64,{b64}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command as StdCommand;
    use tempfile::TempDir;

    #[tokio::test]
    async fn end_to_end_real_svn_workflow() {
        // Skip gracefully if svnadmin is missing on the machine
        if StdCommand::new("svnadmin").arg("--version").output().is_err() {
            return;
        }

        let tmp = TempDir::new().unwrap();
        let repo_dir = tmp.path().join("repo with spaces");
        let wc_dir = tmp.path().join("wc");

        let status = StdCommand::new("svnadmin")
            .args(["create", repo_dir.to_str().unwrap()])
            .status()
            .unwrap();
        assert!(status.success());

        let repo_url = reqwest::Url::from_file_path(&repo_dir).unwrap().to_string();
        let runner = SvnRunner::default();
        runner.configure(None, false, Vec::new());
        let ops = SvnOps::new(&runner);

        // Checkout empty repo
        ops.checkout(&repo_url, &wc_dir, None).await.unwrap();

        // Info
        let info = ops.info(wc_dir.to_str().unwrap(), None).await.unwrap();
        assert_eq!(info.revision, 0);
        assert_eq!(info.url, repo_url);

        // Stored credentials must still capture stdout/stderr (password is piped via stdin).
        let creds = Credentials {
            username: "alice".into(),
            password: "test-password".into(),
        };
        let creds_info = ops
            .info(wc_dir.to_str().unwrap(), Some(&creds))
            .await
            .unwrap();
        assert_eq!(creds_info.revision, 0);
        assert_eq!(creds_info.url, repo_url);

        // Create file -> status unversioned -> add -> commit
        let file = wc_dir.join("hello.txt");
        std::fs::write(&file, "line 1\nline 2\n").unwrap();

        let entries = ops.status(&wc_dir, false, None).await.unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].item_status, "unversioned");

        ops.add(&wc_dir, &["hello.txt".into()]).await.unwrap();
        ops.commit(&wc_dir, &["hello.txt".into()], "Initial commit", None)
            .await
            .unwrap();

        // Modify file -> changelist -> diff -> revert
        std::fs::write(&file, "line 1\nline 2 modified\n").unwrap();
        ops.changelist_add(&wc_dir, "feature-a", &["hello.txt".into()])
            .await
            .unwrap();

        let entries = ops.status(&wc_dir, false, None).await.unwrap();
        assert_eq!(entries[0].item_status, "modified");
        assert_eq!(entries[0].changelist.as_deref(), Some("feature-a"));

        let diff = ops
            .diff_working_file(&wc_dir, "hello.txt", Some("modified"), false, None)
            .await
            .unwrap();
        assert!(diff.unified_diff.contains("+line 2 modified"));

        ops.changelist_remove(&wc_dir, &["hello.txt".into()])
            .await
            .unwrap();
        ops.revert(&wc_dir, &["hello.txt".into()]).await.unwrap();

        // Log + Blame + List
        let logs = ops
            .log(wc_dir.to_str().unwrap(), 10, None, None, None, None)
            .await
            .unwrap();
        assert_eq!(logs.len(), 1);
        assert_eq!(logs[0].message, "Initial commit");
        assert_eq!(logs[0].paths.len(), 1);

        let blame = ops.blame(&wc_dir, "hello.txt", None).await.unwrap();
        assert_eq!(blame.len(), 2);
        assert_eq!(blame[0].content, "line 1");

        let list = ops.list(&repo_url, None).await.unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].name, "hello.txt");

        // Transcript recorded commands
        assert!(!runner.transcript().is_empty());
    }

    #[tokio::test]
    async fn dash_and_at_paths_are_escaped_and_traversal_rejected() {
        if StdCommand::new("svnadmin").arg("--version").output().is_err() {
            return;
        }
        let tmp = TempDir::new().unwrap();
        let repo_dir = tmp.path().join("repo");
        let wc_dir = tmp.path().join("wc");
        assert!(StdCommand::new("svnadmin")
            .args(["create", repo_dir.to_str().unwrap()])
            .status()
            .unwrap()
            .success());
        let repo_url = reqwest::Url::from_file_path(&repo_dir).unwrap().to_string();
        let runner = SvnRunner::default();
        let ops = SvnOps::new(&runner);
        ops.checkout(&repo_url, &wc_dir, None).await.unwrap();

        for name in ["-foo.txt", "a@2.txt"] {
            std::fs::write(wc_dir.join(name), "v1\n").unwrap();
        }
        let targets: Vec<String> = ["-foo.txt", "a@2.txt", "a@2.txt@"]
            .iter()
            .take(2)
            .map(|s| s.to_string())
            .collect();
        ops.add(&wc_dir, &targets).await.unwrap();
        ops.commit(&wc_dir, &targets, "special names", None).await.unwrap();
        ops.update(&wc_dir, None).await.unwrap();

        // Traversal and absolute paths must be rejected before touching SVN.
        assert!(ops
            .diff_working_file(&wc_dir, "../repo", Some("modified"), false, None)
            .await
            .is_err());
        assert!(ops
            .diff_working_file(&wc_dir, "/etc/passwd", Some("normal"), false, None)
            .await
            .is_err());
        // After editing, diff and revert must still work for names with leading '-' and '@'.
        std::fs::write(wc_dir.join("-foo.txt"), "v2\n").unwrap();
        let diff = ops
            .diff_working_file(&wc_dir, "-foo.txt", Some("modified"), false, None)
            .await
            .unwrap();
        assert!(diff.unified_diff.contains("+v2"));
        ops.revert(&wc_dir, &["-foo.txt".into()]).await.unwrap();
        assert_eq!(std::fs::read_to_string(wc_dir.join("-foo.txt")).unwrap(), "v1\n");

        // A local modification is not a mixed-revision working copy.
        std::fs::write(wc_dir.join("-foo.txt"), "v3\n").unwrap();
        let health = ops.health(&wc_dir, None).await.unwrap();
        assert!(!health.mixed_revisions, "svnversion={:?}", health.svnversion);
        assert_eq!(health.modified, 1);

        // Repository listing percent-encodes names in generated URLs.
        let list = ops.list(&repo_url, None).await.unwrap();
        assert!(list.iter().any(|e| e.name == "a@2.txt" && e.url.contains("a%402.txt")));

        // Blame must not double-escape paths containing `@`.
        let blame = ops.blame(&wc_dir, "a@2.txt", None).await.unwrap();
        assert_eq!(blame.len(), 1);
        assert_eq!(blame[0].content, "v1");

        // ignore patterns reject traversal and work for names containing `@`.
        assert!(ops.add_ignore(&wc_dir, "../outside.txt", false).await.is_err());
        ops.add_ignore(&wc_dir, "a@2.txt", false).await.unwrap();
        let props = ops.list_props(&wc_dir, ".").await.unwrap();
        assert!(props
            .iter()
            .any(|p| p.name == "svn:ignore" && p.value.contains("a@2.txt")));

        // Exporting into an existing target must not overwrite it implicitly.
        assert!(ops.export(&repo_url, &wc_dir, None, None).await.is_err());
    }

    #[tokio::test]
    async fn diff_revision_maps_log_paths_for_subdirectory_checkout() {
        if StdCommand::new("svnadmin").arg("--version").output().is_err() {
            return;
        }
        let tmp = TempDir::new().unwrap();
        let repo_dir = tmp.path().join("repo");
        let trunk_wc = tmp.path().join("trunk-wc");
        let tag_wc = tmp.path().join("tag-wc");
        assert!(StdCommand::new("svnadmin")
            .args(["create", repo_dir.to_str().unwrap()])
            .status()
            .unwrap()
            .success());
        let repo_url = reqwest::Url::from_file_path(&repo_dir).unwrap().to_string();

        let svn = |args: &[&str]| -> String {
            let out = StdCommand::new("svn")
        .arg("--non-interactive").args(args).output().unwrap();
            assert!(
                out.status.success(),
                "svn {:?} failed: {}",
                args,
                String::from_utf8_lossy(&out.stderr)
            );
            String::from_utf8_lossy(&out.stdout).to_string()
        };
        let rev = |url: &str| -> i64 {
            svn(&["info", "--show-item", "revision", "--", url])
                .trim()
                .parse()
                .unwrap()
        };

        let trunk_url = format!("{repo_url}/im/proj/trunk");
        svn(&["mkdir", "-q", "-m", "layout", "--parents", &trunk_url]);
        svn(&["checkout", "-q", "--", &trunk_url, trunk_wc.to_str().unwrap()]);
        let config_rel = "node_modules/appConfig/lib/config.js";
        let config_path = trunk_wc.join(config_rel);
        std::fs::create_dir_all(config_path.parent().unwrap()).unwrap();
        std::fs::write(&config_path, "v1\n").unwrap();
        svn(&["add", "-q", "--parents", "--", config_path.to_str().unwrap()]);
        svn(&["commit", "-q", "-m", "add config", "--", trunk_wc.to_str().unwrap()]);
        let add_rev = rev(&repo_url);

        let tag_url = format!("{repo_url}/im/proj/tags/proj-tag");
        svn(&["copy", "-q", "-m", "tag", "--parents", "--", &trunk_url, &tag_url]);
        svn(&["checkout", "-q", "--", &tag_url, tag_wc.to_str().unwrap()]);
        let tag_rev = rev(&repo_url);

        std::fs::write(tag_wc.join(config_rel), "v2\n").unwrap();
        svn(&["commit", "-q", "-m", "update config", "--", tag_wc.to_str().unwrap()]);
        let mod_rev = rev(&repo_url);

        let runner = SvnRunner::default();
        let ops = SvnOps::new(&runner);

        // `svn log -v` reports repository-root-relative paths, but this working copy
        // was checked out at a subdirectory (the tag). Clicking a changed file in LogView
        // used to pass the whole repository path to a local svn command.
        let local = ops
            .diff_revision(
                tag_wc.to_str().unwrap(),
                mod_rev,
                Some("/im/proj/tags/proj-tag/node_modules/appConfig/lib/config.js"),
                None,
            )
            .await
            .unwrap();
        assert!(
            local.unified_diff.contains("+v2"),
            "local diff: {}",
            local.unified_diff
        );

        // History before the copy lives on trunk, outside the working-copy subdirectory.
        let trunk_history = ops
            .diff_revision(
                tag_wc.to_str().unwrap(),
                add_rev,
                Some("/im/proj/trunk/node_modules/appConfig/lib/config.js"),
                None,
            )
            .await
            .unwrap();
        assert!(
            trunk_history.unified_diff.contains("+v1"),
            "trunk history diff: {}",
            trunk_history.unified_diff
        );

        // The working-copy root itself is a changed path in the copy revision.
        ops.diff_revision(
            tag_wc.to_str().unwrap(),
            tag_rev,
            Some("/im/proj/tags/proj-tag"),
            None,
        )
        .await
        .unwrap();

        // Remote log targets also receive repository-root-relative changed paths.
        let remote = ops
            .diff_revision(
                &tag_url,
                mod_rev,
                Some("/im/proj/tags/proj-tag/node_modules/appConfig/lib/config.js"),
                None,
            )
            .await
            .unwrap();
        assert!(
            remote.unified_diff.contains("+v2"),
            "remote diff: {}",
            remote.unified_diff
        );
    }

    #[tokio::test]
    async fn update_streaming_to_revision_restores_older_content() {
        if StdCommand::new("svnadmin").arg("--version").output().is_err() {
            return;
        }
        let tmp = TempDir::new().unwrap();
        let repo_dir = tmp.path().join("repo");
        let wc_dir = tmp.path().join("wc");
        assert!(StdCommand::new("svnadmin")
            .args(["create", repo_dir.to_str().unwrap()])
            .status()
            .unwrap()
            .success());
        let repo_url = reqwest::Url::from_file_path(&repo_dir).unwrap().to_string();
        let runner = SvnRunner::default();
        runner.configure(None, false, Vec::new());
        let ops = SvnOps::new(&runner);
        ops.checkout(&repo_url, &wc_dir, None).await.unwrap();

        let file = wc_dir.join("hello.txt");
        std::fs::write(&file, "v1\n").unwrap();
        ops.add(&wc_dir, &["hello.txt".into()]).await.unwrap();
        ops.commit(&wc_dir, &["hello.txt".into()], "v1", None)
            .await
            .unwrap();

        std::fs::write(&file, "v2\n").unwrap();
        ops.commit(&wc_dir, &["hello.txt".into()], "v2", None)
            .await
            .unwrap();

        // Invalid revisions are rejected before spawning svn.
        for invalid in [0, -3] {
            let err = ops
                .update_streaming(&wc_dir, Some(invalid), None, None, None)
                .await
                .unwrap_err();
            assert!(
                matches!(err, SvnError::InvalidRevision(_)),
                "unexpected error: {err}"
            );
        }

        // No revision keeps the one-click update at HEAD.
        ops.update_streaming(&wc_dir, None, None, None, None)
            .await
            .unwrap();
        assert_eq!(
            ops.info(wc_dir.to_str().unwrap(), None)
                .await
                .unwrap()
                .revision,
            2
        );

        // Updating to an older revision restores its content and is transcribed.
        ops.update_streaming(&wc_dir, Some(1), None, None, None)
            .await
            .unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "v1\n");
        assert_eq!(
            ops.info(wc_dir.to_str().unwrap(), None)
                .await
                .unwrap()
                .revision,
            1
        );
        assert!(runner
            .transcript()
            .iter()
            .any(|entry| entry.command.starts_with("svn update -r 1") && entry.ok));
    }
}
