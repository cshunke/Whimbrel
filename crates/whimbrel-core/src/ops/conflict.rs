use super::*;

impl<'a> SvnOps<'a> {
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
}
