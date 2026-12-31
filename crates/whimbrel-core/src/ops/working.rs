use super::*;

impl<'a> SvnOps<'a> {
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

}
