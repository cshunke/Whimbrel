use whimbrel_core::git::{self, ManageAction, ManageAction::*};
use std::{fs, path::Path, process::Command};
use tempfile::TempDir;

const TOPIC: &str = "refs/heads/topic";
const REMOTE: &str = "refs/remotes/origin/topic";

fn cli(path: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(path)
        .args(args)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8(out.stdout).unwrap().trim_end().into()
}

fn head(path: &Path) -> String {
    cli(path, &["rev-parse", "HEAD"])
}

fn commit(path: &Path, file: &str, contents: &str) -> String {
    fs::write(path.join(file), contents).unwrap();
    cli(path, &["add", file]);
    cli(path, &["commit", "-qm", contents]);
    head(path)
}

fn repo(topic_file: &str) -> TempDir {
    let dir = TempDir::new().unwrap();
    let path = dir.path();
    cli(path, &["init", "-q", "-b", "main"]);
    for (key, value) in [
        ("user.name", "Test Author"),
        ("user.email", "test@example.com"),
        ("core.autocrlf", "false"),
        ("core.eol", "lf"),
        ("commit.gpgSign", "false"),
        ("commit.gpgSign", "false"),
        ("core.hooksPath", ".no-hooks"),
        ("merge.autoStash", "true"),
        ("rebase.autoStash", "true"),
        ("merge.ff", "true"),
    ] {
        cli(path, &["config", key, value]);
    }
    commit(path, "file", "initial");
    cli(path, &["switch", "-c", "topic"]);
    commit(path, topic_file, "theirs");
    cli(path, &["update-ref", REMOTE, "HEAD"]);
    cli(path, &["switch", "main"]);
    dir
}

async fn manage(
    path: &Path,
    action: ManageAction,
    target: &str,
    value: Option<&str>,
) -> whimbrel_core::Result<String> {
    git::manage(path, action, Some(target), value, Some(&head(path))).await
}

#[tokio::test]
async fn merge_fast_forwards_by_default_and_no_ff_creates_two_parents() {
    for (target, option) in [(TOPIC, None), (REMOTE, Some("no-ff"))] {
        let dir = repo("incoming");
        let path = dir.path();
        let before = head(path);
        let topic = cli(path, &["rev-parse", TOPIC]);
        manage(path, Merge, target, option).await.unwrap();
        if option.is_some() {
            assert_eq!(
                cli(path, &["show", "-s", "--format=%P"]),
                format!("{before} {topic}")
            );
        } else {
            assert_eq!(head(path), topic);
        }
        assert_eq!(cli(path, &["branch", "--show-current"]), "main");
        assert!(git::refs(path).await.unwrap().operation.is_none());
    }
}

#[tokio::test]
async fn rebase_replays_current_branch_only_and_keeps_unrelated_untracked_files() {
    let dir = repo("incoming");
    let path = dir.path();
    let old = commit(path, "file", "ours");
    cli(path, &["branch", "backup"]);
    cli(path, &["config", "rebase.updateRefs", "true"]);
    fs::write(path.join("extra"), "keep").unwrap();
    manage(path, Rebase, REMOTE, None).await.unwrap();
    assert_eq!(cli(path, &["branch", "--show-current"]), "main");
    assert_eq!(cli(path, &["rev-parse", "backup"]), old);
    assert_eq!(
        cli(path, &["rev-parse", "HEAD^"]),
        cli(path, &["rev-parse", TOPIC])
    );
    assert_eq!(cli(path, &["show", "HEAD:file"]), "ours");
    assert_eq!(fs::read_to_string(path.join("extra")).unwrap(), "keep");
    assert!(git::refs(path).await.unwrap().operation.is_none());
}

#[tokio::test]
async fn merge_and_rebase_require_current_head_and_another_direct_branch() {
    let dir = repo("incoming");
    let path = dir.path();
    let before = head(path);
    let topic = cli(path, &["rev-parse", TOPIC]);
    cli(path, &["tag", "v1", TOPIC]);
    cli(path, &["symbolic-ref", "refs/remotes/origin/alias", REMOTE]);
    cli(path, &["symbolic-ref", "refs/heads/alias", TOPIC]);
    for action in [Merge, Rebase] {
        for expected in [None, Some(topic.as_str())] {
            assert!(git::manage(path, action, Some(TOPIC), None, expected)
                .await
                .is_err());
        }
        for invalid in [
            "topic",
            "--abort",
            "refs/heads/main",
            "refs/heads/alias",
            "refs/remotes/origin/alias",
            "refs/remotes/origin",
            "refs/heads/missing",
            "refs/heads/topic~1",
            "refs/tags/v1",
            &topic,
        ] {
            assert!(
                manage(path, action, invalid, None).await.is_err(),
                "{action:?} {invalid}"
            );
        }
        assert!(manage(path, action, TOPIC, Some("--force")).await.is_err());
    }
    assert!(manage(path, Rebase, TOPIC, Some("no-ff")).await.is_err());
    cli(path, &["switch", "--detach"]);
    for action in [Merge, Rebase] {
        assert!(manage(path, action, TOPIC, None).await.is_err());
    }
    assert_eq!(head(path), before);
}

#[tokio::test]
async fn merge_and_rebase_reject_dirty_index_and_worktree_without_autostash() {
    let dir = repo("incoming");
    let path = dir.path();
    let before = head(path);
    fs::write(path.join("file"), "unsaved").unwrap();
    for staged in [false, true] {
        if staged {
            cli(path, &["add", "file"]);
        }
        for action in [Merge, Rebase] {
            assert!(manage(path, action, TOPIC, None).await.is_err());
            assert_eq!(head(path), before);
            assert_eq!(fs::read_to_string(path.join("file")).unwrap(), "unsaved");
            assert!(git::refs(path).await.unwrap().stashes.is_empty());
        }
    }
}

#[tokio::test]
async fn merge_and_rebase_preserve_untracked_and_ignored_obstructions() {
    let dir = repo("incoming");
    let path = dir.path();
    let before = commit(path, "file", "ours");
    fs::write(path.join("incoming"), "keep").unwrap();
    for ignored in [false, true] {
        if ignored {
            fs::write(path.join(".git/info/exclude"), "incoming\n").unwrap();
        }
        for action in [Merge, Rebase] {
            assert!(manage(path, action, TOPIC, None).await.is_err());
            assert_eq!(head(path), before);
            assert_eq!(fs::read_to_string(path.join("incoming")).unwrap(), "keep");
            assert!(git::refs(path).await.unwrap().operation.is_none());
        }
    }
}

#[tokio::test]
async fn merge_and_rebase_conflicts_require_matching_abort_or_continue_and_current_head() {
    for (action, name, wrong) in [(Merge, "merge", "rebase"), (Rebase, "rebase", "merge")] {
        let dir = repo("file");
        let path = dir.path();
        let before = commit(path, "file", "ours");
        let topic = cli(path, &["rev-parse", TOPIC]);
        for recovery in [AbortOperation, ContinueOperation] {
            assert!(manage(path, recovery, name, None).await.is_err());
            assert!(manage(path, action, TOPIC, None).await.is_err());
            assert_eq!(
                git::refs(path).await.unwrap().operation.as_deref(),
                Some(name)
            );
            assert!(git::status(path).await.unwrap().files[0].conflicted);
            assert!(manage(path, recovery, wrong, None).await.is_err());
            assert!(manage(path, recovery, "cherry-pick", None).await.is_err());
            let stale = if action == Merge { &topic } else { &before };
            assert!(git::manage(path, recovery, Some(name), None, Some(stale))
                .await
                .is_err());
            assert!(git::manage(path, recovery, Some(name), None, None)
                .await
                .is_err());
            if recovery == ContinueOperation {
                assert!(manage(path, recovery, name, None).await.is_err());
                fs::write(path.join("file"), "resolved").unwrap();
                cli(path, &["add", "file"]);
            }
            manage(path, recovery, name, None).await.unwrap();
            assert!(git::refs(path).await.unwrap().operation.is_none());
            let status = git::status(path).await.unwrap();
            assert_eq!(status.branch.as_deref(), Some("main"));
            assert!(status.files.is_empty());
            if recovery == AbortOperation {
                assert_eq!(head(path), before);
                assert_eq!(fs::read_to_string(path.join("file")).unwrap(), "ours");
            } else {
                assert_eq!(cli(path, &["show", "HEAD:file"]), "resolved");
                let parents = if action == Merge {
                    format!("{before} {topic}")
                } else {
                    topic.clone()
                };
                assert_eq!(cli(path, &["show", "-s", "--format=%P"]), parents);
            }
        }
    }
}
