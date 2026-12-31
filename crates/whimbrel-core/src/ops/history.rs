use super::*;

impl<'a> SvnOps<'a> {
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
}
