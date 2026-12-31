use super::*;

impl<'a> SvnOps<'a> {
    pub async fn list(&self, url: &str, creds: Option<&Credentials>) -> Result<Vec<RepoListEntry>> {
        let escaped = escape_svn_target(url);
        let xml = self
            .runner
            .run_text(&["list", "--xml", "--", &escaped], None, creds, Some(url))
            .await?;
        parse_list_xml(&xml)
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
}
