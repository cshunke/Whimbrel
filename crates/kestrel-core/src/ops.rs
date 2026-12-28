use crate::error::Result;
use crate::models::{
    BlameLine, Credentials, DiffResult, LogEntry, RepoListEntry, StatusEntry, SvnInfo, SvnProperty,
    WcHealth,
};
use crate::runner::{CancelFlag, OutputCallback, SvnRunner};
use crate::xml::{
    parse_blame_xml, parse_info_xml, parse_list_xml, parse_log_xml, parse_proplist_xml,
    parse_status_xml,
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
        let (cwd, target_arg, url_hint) = if is_url {
            (None, target, Some(target))
        } else {
            (Some(Path::new(target)), ".", None)
        };
        let xml = self
            .runner
            .run_text(&["info", "--xml", target_arg], cwd, creds, url_hint)
            .await?;
        parse_info_xml(&xml)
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
        let full_path = wc_path.join(rel_path);
        if let Some(mime) = image_mime_for_path(rel_path) {
            let base_bytes = self
                .runner
                .run_bytes(&["cat", "-r", "BASE", rel_path], Some(wc_path), creds, None)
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
        diff_args.push(rel_path);

        let diff_out = self
            .runner
            .run_text(&diff_args, Some(wc_path), creds, None)
            .await
            .unwrap_or_default();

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
        self.runner
            .run_bytes(&["cat", "-r", "BASE", rel_path], Some(wc_path), creds, None)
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
        let (cwd, target_arg, url_hint) = if is_url {
            (None, target, Some(target))
        } else {
            (Some(Path::new(target)), ".", None)
        };

        let mut args = vec!["diff", "-c", &rev_arg];
        let full_target: String;
        if let Some(p) = path_filter {
            if is_url {
                full_target = format!(
                    "{}/{}",
                    target.trim_end_matches('/'),
                    p.trim_start_matches('/')
                );
                args.push(&full_target);
            } else {
                args.push(p.trim_start_matches('/'));
            }
        } else {
            args.push(target_arg);
        }

        let unified_diff = self
            .runner
            .run_text(&args, cwd, creds, url_hint)
            .await
            .unwrap_or_default();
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
        let (cwd, target_arg, url_hint) = if is_url {
            (None, target, Some(target))
        } else {
            (Some(Path::new(target)), ".", None)
        };
        self.runner
            .run_text(&["diff", "-r", &range, target_arg], cwd, creds, url_hint)
            .await
    }

    pub async fn update(&self, wc_path: &Path, creds: Option<&Credentials>) -> Result<String> {
        self.runner.run_text(&["update"], Some(wc_path), creds, None).await
    }

    pub async fn update_streaming(
        &self,
        wc_path: &Path,
        creds: Option<&Credentials>,
        cancel: Option<CancelFlag>,
        on_output: Option<OutputCallback>,
    ) -> Result<String> {
        self.runner
            .run_text_streaming(&["update"], Some(wc_path), creds, None, cancel, on_output)
            .await
    }

    pub async fn commit(
        &self,
        wc_path: &Path,
        paths: &[String],
        message: &str,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        let mut args: Vec<&str> = vec!["commit", "-m", message];
        for p in paths {
            args.push(p.as_str());
        }
        self.runner.run_text(&args, Some(wc_path), creds, None).await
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
        let mut args: Vec<&str> = vec!["commit", "-m", message];
        for p in paths {
            args.push(p.as_str());
        }
        self.runner
            .run_text_streaming(&args, Some(wc_path), creds, None, cancel, on_output)
            .await
    }

    pub async fn revert(&self, wc_path: &Path, paths: &[String]) -> Result<String> {
        let mut args: Vec<&str> = vec!["revert", "-R"];
        for p in paths {
            args.push(p.as_str());
        }
        self.runner.run_text(&args, Some(wc_path), None, None).await
    }

    pub async fn add(&self, wc_path: &Path, paths: &[String]) -> Result<String> {
        let mut args: Vec<&str> = vec!["add", "--parents"];
        for p in paths {
            args.push(p.as_str());
        }
        self.runner.run_text(&args, Some(wc_path), None, None).await
    }

    pub async fn delete(&self, wc_path: &Path, paths: &[String], force: bool) -> Result<String> {
        let mut args: Vec<&str> = vec!["delete"];
        if force {
            args.push("--force");
        }
        for p in paths {
            args.push(p.as_str());
        }
        self.runner.run_text(&args, Some(wc_path), None, None).await
    }

    pub async fn cleanup(&self, wc_path: &Path) -> Result<String> {
        self.runner
            .run_text(&["cleanup"], Some(wc_path), None, None)
            .await
    }

    pub async fn resolve(
        &self,
        wc_path: &Path,
        paths: &[String],
        accept: &str,
    ) -> Result<String> {
        let mut args: Vec<&str> = vec!["resolve", "--accept", accept];
        for p in paths {
            args.push(p.as_str());
        }
        self.runner.run_text(&args, Some(wc_path), None, None).await
    }

    pub async fn lock(
        &self,
        wc_path: &Path,
        paths: &[String],
        message: Option<&str>,
        steal: bool,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        let mut args: Vec<&str> = vec!["lock"];
        if steal {
            args.push("--force");
        }
        if let Some(m) = message {
            args.push("-m");
            args.push(m);
        }
        for p in paths {
            args.push(p.as_str());
        }
        self.runner.run_text(&args, Some(wc_path), creds, None).await
    }

    pub async fn unlock(
        &self,
        wc_path: &Path,
        paths: &[String],
        force: bool,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        let mut args: Vec<&str> = vec!["unlock"];
        if force {
            args.push("--force");
        }
        for p in paths {
            args.push(p.as_str());
        }
        self.runner.run_text(&args, Some(wc_path), creds, None).await
    }

    pub async fn changelist_add(
        &self,
        wc_path: &Path,
        name: &str,
        paths: &[String],
    ) -> Result<String> {
        let mut args: Vec<&str> = vec!["changelist", name];
        for p in paths {
            args.push(p.as_str());
        }
        self.runner.run_text(&args, Some(wc_path), None, None).await
    }

    pub async fn changelist_remove(&self, wc_path: &Path, paths: &[String]) -> Result<String> {
        let mut args: Vec<&str> = vec!["changelist", "--remove"];
        for p in paths {
            args.push(p.as_str());
        }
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
        let combined_url;
        let (cwd, target_arg, url_hint) = if is_url {
            let arg = match file_path.filter(|p| !p.trim().is_empty()) {
                Some(p) => {
                    combined_url = format!(
                        "{}/{}",
                        target.trim_end_matches('/'),
                        p.trim_start_matches('/')
                    );
                    combined_url.as_str()
                }
                None => target,
            };
            (None, arg, Some(target))
        } else {
            (Some(Path::new(target)), file_path.unwrap_or("."), None)
        };
        let mut args = vec!["log", "-v", "--xml", "-r", &rev_range, "-l", &limit_str];
        if let Some(q) = search.filter(|s| !s.trim().is_empty()) {
            args.push("--search");
            args.push(q);
        }
        args.push(target_arg);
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
        let (cwd, target_arg, url_hint) = if is_url {
            (None, target, Some(target))
        } else {
            (Some(Path::new(target)), ".", None)
        };
        let xml = self
            .runner
            .run_text(&["log", "-v", "--xml", "-r", &range, target_arg], cwd, creds, url_hint)
            .await?;
        parse_log_xml(&xml)
    }

    pub async fn add_ignore(
        &self,
        wc_path: &Path,
        rel_path: &str,
        by_extension: bool,
    ) -> Result<String> {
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

        let existing = self
            .runner
            .run_text(&["propget", "svn:ignore", &parent], Some(wc_path), None, None)
            .await
            .unwrap_or_default();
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
                &["propset", "svn:ignore", &next_val, &parent],
                Some(wc_path),
                None,
                None,
            )
            .await
    }

    pub async fn list_props(&self, wc_path: &Path, rel_path: &str) -> Result<Vec<SvnProperty>> {
        let xml = self
            .runner
            .run_text(
                &["proplist", "-v", "--xml", rel_path],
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
        self.runner
            .run_text(&["propset", name, value, rel_path], Some(wc_path), None, None)
            .await
    }

    pub async fn del_prop(
        &self,
        wc_path: &Path,
        rel_path: &str,
        name: &str,
    ) -> Result<String> {
        self.runner
            .run_text(&["propdel", name, rel_path], Some(wc_path), None, None)
            .await
    }

    pub async fn create_patch(
        &self,
        wc_path: &Path,
        paths: &[String],
        creds: Option<&Credentials>,
    ) -> Result<String> {
        let mut args: Vec<&str> = vec!["diff"];
        for p in paths {
            args.push(p.as_str());
        }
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
        let dry_args = vec!["patch", "--dry-run", &patch_str];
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
        let xml = self
            .runner
            .run_text(&["list", "--xml", url], None, creds, Some(url))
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
        let dest_str = dest.to_string_lossy().to_string();
        self.runner
            .run_text_streaming(
                &["checkout", url, &dest_str],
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
        let peg_target = match revision {
            Some(r) => format!("{rel_path}@{r}"),
            None => rel_path.to_string(),
        };
        let mut args: Vec<&str> = vec!["blame", "--xml"];
        if ignore_whitespace {
            args.push("-x");
            args.push("-w");
        }
        args.push(&peg_target);
        let xml = self
            .runner
            .run_text(&args, Some(wc_path), creds, None)
            .await?;
        let content = if let Some(rev) = revision {
            let out = self
                .runner
                .run_text(
                    &["cat", "-r", &rev.to_string(), &format!("{rel_path}@{rev}")],
                    Some(wc_path),
                    creds,
                    None,
                )
                .await
                .unwrap_or_default();
            out
        } else {
            std::fs::read_to_string(wc_path.join(rel_path)).unwrap_or_default()
        };
        parse_blame_xml(&xml, &content)
    }

    pub async fn switch(
        &self,
        wc_path: &Path,
        target_url: &str,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        self.runner
            .run_text(&["switch", target_url], Some(wc_path), creds, Some(target_url))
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
        args.push(source_url);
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
        let rev_flag = format!("-{revision}");
        let target = match rel_path.filter(|p| !p.trim().is_empty()) {
            Some(p) => {
                // Resolve relative to this working copy's actual URL (handles subdir checkouts).
                let info = self.info(&wc_path.to_string_lossy(), creds).await?;
                format!(
                    "{}/{}",
                    info.url.trim_end_matches('/'),
                    p.trim_start_matches('/')
                )
            }
            None => ".".to_string(),
        };
        self.runner
            .run_text(&["merge", "-c", &rev_flag, &target], Some(wc_path), creds, None)
            .await
    }

    pub async fn copy_branch_or_tag(
        &self,
        src_url: &str,
        dst_url: &str,
        message: &str,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        self.runner
            .run_text(
                &["copy", src_url, dst_url, "-m", message, "--parents"],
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
        self.runner
            .run_text(
                &["mkdir", url, "-m", message, "--parents"],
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
        self.runner
            .run_text(&["delete", url, "-m", message], None, creds, Some(url))
            .await
    }

    pub async fn move_remote(
        &self,
        src_url: &str,
        dst_url: &str,
        message: &str,
        creds: Option<&Credentials>,
    ) -> Result<String> {
        self.runner
            .run_text(
                &["move", src_url, dst_url, "-m", message],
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
        self.runner
            .run_text(
                &["import", &local, dst_url, "-m", message, "--force"],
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
        let dest_str = dest.to_string_lossy().to_string();
        let rev_arg = revision.map(|r| r.to_string());
        let mut args: Vec<&str> = vec!["export", "--force"];
        if let Some(ref r) = rev_arg {
            args.push("-r");
            args.push(r.as_str());
        }
        args.push(target);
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
        self.runner
            .run_text(&["relocate", from_url, to_url], Some(wc_path), None, Some(to_url))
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
        let (cwd, target_arg, url_hint) = if is_url {
            (None, target, Some(target))
        } else {
            (Some(Path::new(target)), ".", None)
        };
        let xml = self
            .runner
            .run_text(&["log", "-v", "--xml", "-r", &rev_arg, target_arg], cwd, creds, url_hint)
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
        let binary = self.runner.binary();
        let svnversion_bin = Path::new(&binary)
            .parent()
            .map(|p| p.join("svnversion"))
            .filter(|p| p.exists())
            .unwrap_or_else(|| std::path::PathBuf::from("svnversion"));
        let svnversion = tokio::process::Command::new(svnversion_bin)
            .arg(wc_path)
            .output()
            .await
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string());
        let mixed_revisions = svnversion
            .as_deref()
            .map(|s| s.contains('M') || s.contains(':') || s.contains('S') || s.contains('P'))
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
        let repo_dir = tmp.path().join("repo");
        let wc_dir = tmp.path().join("wc");

        let status = StdCommand::new("svnadmin")
            .args(["create", repo_dir.to_str().unwrap()])
            .status()
            .unwrap();
        assert!(status.success());

        let repo_url = format!("file://{}", repo_dir.display());
        let runner = SvnRunner::default();
        let ops = SvnOps::new(&runner);

        // Checkout empty repo
        ops.checkout(&repo_url, &wc_dir, None).await.unwrap();

        // Info
        let info = ops.info(wc_dir.to_str().unwrap(), None).await.unwrap();
        assert_eq!(info.revision, 0);
        assert_eq!(info.url, repo_url);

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
}
