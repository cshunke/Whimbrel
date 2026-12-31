use super::*;

impl<'a> SvnOps<'a> {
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
}
