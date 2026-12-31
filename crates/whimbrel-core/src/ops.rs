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
mod conflict;
mod diff;
mod history;
mod remote;
mod working;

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