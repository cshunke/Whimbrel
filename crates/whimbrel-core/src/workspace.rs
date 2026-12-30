use crate::{git, Result, SvnError, SvnOps, SvnRunner, VcsKind, WorkingCopy};
use std::path::Path;
use uuid::Uuid;

// Use the nearest marker so a checkout inside another project keeps its own engine.
// Linked worktrees and submodules use a .git file instead of a directory.
fn detect(path: &Path) -> VcsKind {
    for dir in path.ancestors() {
        if dir.join(".git").exists() {
            return VcsKind::Git;
        }
        if dir.join(".svn").is_dir() {
            return VcsKind::Svn;
        }
    }
    // Let svn info diagnose invalid working copies and support older SVN layouts.
    VcsKind::Svn
}

impl WorkingCopy {
    pub async fn open(path: String, runner: &SvnRunner, username: Option<String>) -> Result<Self> {
        let folder = dunce::canonicalize(Path::new(&path))?;
        let kind = detect(&folder);
        let mut wc = Self {
            kind,
            id: Uuid::new_v4().to_string(),
            path,
            name: String::new(),
            url: String::new(),
            repo_root: String::new(),
            revision: 0,
            username: None,
            group: None,
        };
        match kind {
            VcsKind::Git => {
                let root = git::root(&folder)
                    .await?
                    .ok_or_else(|| SvnError::Git("Select a Git working tree".into()))?;
                wc.path = root.to_string_lossy().into_owned();
            }
            VcsKind::Svn => {
                let info = SvnOps::new(runner).info(&wc.path, None).await?;
                wc.url = info.url;
                wc.repo_root = info.repo_root;
                wc.revision = info.revision;
                wc.username = username;
            }
        }
        wc.name = Path::new(&wc.path)
            .file_name()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| wc.path.clone());
        Ok(wc)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ConfigStore;
    use std::{fs, process::Command};

    #[tokio::test]
    async fn open_git_subfolder_alongside_legacy_svn() {
        let temp = tempfile::tempdir().unwrap();
        let store = ConfigStore::with_path(temp.path().join("workspace.json"));
        fs::write(store.path(), r#"{"workingCopies":[{"id":"old","name":"art","path":"/art","url":"svn://example/art","repoRoot":"svn://example","revision":42}]}"#).unwrap();
        let root = temp.path().join("client");
        assert!(Command::new("git")
            .arg("init")
            .arg(&root)
            .output()
            .unwrap()
            .status
            .success());
        let sub = root.join("src");
        fs::create_dir(&sub).unwrap();
        let wc = WorkingCopy::open(
            sub.to_string_lossy().into(),
            &SvnRunner::new(None),
            Some("svn-user".into()),
        )
        .await
        .unwrap();
        assert_eq!(
            Path::new(&wc.path).canonicalize().unwrap(),
            root.canonicalize().unwrap()
        );
        assert_eq!(wc.name, "client");
        assert!(wc.username.is_none());
        store.upsert_working_copy(wc).unwrap();
        let copies = store.load().unwrap().working_copies;
        assert_eq!(copies[0].kind, VcsKind::Svn);
        assert_eq!(copies[0].revision, 42);
        assert_eq!(copies[1].kind, VcsKind::Git);
        fs::create_dir(sub.join(".svn")).unwrap();
        assert_eq!(detect(&sub), VcsKind::Svn);
        let linked = sub.join("linked");
        fs::create_dir(&linked).unwrap();
        fs::write(linked.join(".git"), "gitdir: elsewhere").unwrap();
        assert_eq!(detect(&linked), VcsKind::Git);
    }
}
