use whimbrel_core::git::{self, ManageAction, ManageAction::*};
use std::{fs, path::Path, process::Command};
use tempfile::TempDir;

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

fn commit(path: &Path, content: &str) -> String {
    fs::write(path.join("file"), content).unwrap();
    cli(path, &["add", "file"]);
    cli(path, &["commit", "-qm", content]);
    head(path)
}

fn repo() -> TempDir {
    let dir = TempDir::new().unwrap();
    let path = dir.path();
    cli(path, &["init", "-q", "-b", "main"]);
    cli(path, &["config", "user.name", "Test Author"]);
    cli(path, &["config", "user.email", "test@example.com"]);
    cli(path, &["config", "core.autocrlf", "false"]);
    cli(path, &["config", "core.eol", "lf"]);
    cli(path, &["config", "commit.gpgSign", "false"]);
    cli(path, &["config", "commit.gpgSign", "false"]);
    cli(path, &["config", "core.hooksPath", ".no-hooks"]);
    commit(path, "initial");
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
async fn refs_and_history_for_ref_track_rename_and_safe_delete() {
    let dir = repo();
    let path = dir.path();
    let initial = head(path);
    cli(path, &["tag", "v1"]);
    cli(path, &["switch", "-c", "feature"]);
    let feature = commit(path, "feature");
    cli(path, &["remote", "add", "origin", "."]);
    cli(path, &["update-ref", "refs/remotes/origin/feature", "HEAD"]);
    cli(
        path,
        &[
            "symbolic-ref",
            "refs/remotes/origin/HEAD",
            "refs/remotes/origin/feature",
        ],
    );
    cli(path, &["switch", "main"]);
    let refs = git::refs(path).await.unwrap();
    assert_eq!(refs.local, ["feature", "main"]);
    assert_eq!(refs.remote, ["origin/feature"]);
    assert_eq!(refs.tags, ["v1"]);
    assert!(refs.stashes.is_empty() && refs.operation.is_none());
    for (name, id) in [
        ("refs/tags/v1", &initial),
        ("refs/heads/feature", &feature),
        ("refs/remotes/origin/feature", &feature),
    ] {
        assert_eq!(
            &git::history_for_ref(path, true, Some(name)).await.unwrap()[0].id,
            id
        );
    }
    for name in [
        "--all",
        "HEAD",
        "refs/heads/feature~1",
        "refs/stash",
        "refs/heads/missing",
    ] {
        assert!(git::history_for_ref(path, false, Some(name)).await.is_err());
    }
    assert!(git::manage(
        path,
        RenameBranch,
        Some("feature"),
        Some("stale"),
        Some(&feature)
    )
    .await
    .is_err());
    for bad in ["--force", "@{-1}", "../invalid", "main"] {
        assert!(manage(path, RenameBranch, "feature", Some(bad))
            .await
            .is_err());
    }
    manage(path, RenameBranch, "feature", Some("renamed"))
        .await
        .unwrap();
    assert!(manage(path, DeleteBranch, "renamed", None).await.is_err());
    assert!(manage(path, TrackBranch, "origin/HEAD", Some("bad"))
        .await
        .is_err());
    fs::write(path.join("file"), "keep").unwrap();
    assert!(manage(path, TrackBranch, "origin/feature", Some("local"))
        .await
        .is_err());
    assert_eq!(fs::read_to_string(path.join("file")).unwrap(), "keep");
    cli(path, &["restore", "file"]);
    manage(path, TrackBranch, "origin/feature", Some("local"))
        .await
        .unwrap();
    let status = git::status(path).await.unwrap();
    assert_eq!(status.branch.as_deref(), Some("local"));
    assert_eq!(status.upstream.as_deref(), Some("origin/feature"));
    manage(path, DeleteBranch, "renamed", None).await.unwrap();
    assert_eq!(git::branches(path).await.unwrap(), ["local", "main"]);
}

#[tokio::test]
async fn stash_diff_apply_pop_and_drop_check_the_entry_even_after_renumbering() {
    let dir = repo();
    let path = dir.path();
    fs::write(path.join("file"), "first").unwrap();
    fs::write(path.join("extra"), "untracked").unwrap();
    manage(path, StashSave, "tracked", None).await.unwrap();
    let first = git::refs(path).await.unwrap().stashes.remove(0);
    assert_eq!(first.selector, "stash@{0}");
    assert!(path.join("extra").exists());
    fs::write(path.join("file"), "second").unwrap();
    manage(path, StashSave, "all", Some("-m sample"))
        .await
        .unwrap();
    assert!(!path.join("extra").exists());
    let entries = git::refs(path).await.unwrap().stashes;
    assert_eq!(entries.len(), 2);
    let latest = &entries[0];
    assert_eq!(latest.id, cli(path, &["rev-parse", "refs/stash"]));
    assert!(latest.subject.contains("-m sample") && !latest.date.is_empty());
    assert_eq!(entries[1].selector, "stash@{1}");
    let patch = git::stash_diff(path, &latest.id).await.unwrap();
    assert!(patch.unified_diff.contains("+second") && patch.unified_diff.contains("+untracked"));
    assert!(git::stash_diff(path, &head(path)).await.is_err());
    for action in [StashDrop, StashPop, StashApply] {
        assert!(manage(path, action, &first.id, Some(&first.selector))
            .await
            .is_err());
    }
    assert!(git::status(path).await.unwrap().files.is_empty());
    manage(path, StashApply, &first.id, Some(&entries[1].selector))
        .await
        .unwrap();
    assert_eq!(fs::read_to_string(path.join("file")).unwrap(), "first");
    assert_eq!(git::refs(path).await.unwrap().stashes.len(), 2);
    cli(path, &["restore", "file"]);
    manage(path, StashDrop, &first.id, Some(&entries[1].selector))
        .await
        .unwrap();
    manage(path, StashPop, &latest.id, Some(&latest.selector))
        .await
        .unwrap();
    assert_eq!(fs::read_to_string(path.join("extra")).unwrap(), "untracked");
    assert_eq!(fs::read_to_string(path.join("file")).unwrap(), "second");
    assert!(git::refs(path).await.unwrap().stashes.is_empty());
}

#[tokio::test]
async fn stash_pop_conflict_keeps_stash() {
    let dir = repo();
    let path = dir.path();
    fs::write(path.join("file"), "stashed").unwrap();
    manage(path, StashSave, "tracked", None).await.unwrap();
    let stash = git::refs(path).await.unwrap().stashes.remove(0);
    commit(path, "diverged");
    assert!(manage(path, StashPop, &stash.id, Some(&stash.selector))
        .await
        .is_err());
    assert_eq!(git::refs(path).await.unwrap().stashes[0].id, stash.id);
    assert!(git::status(path).await.unwrap().files[0].conflicted);
}

#[tokio::test]
async fn history_actions_guard_head_changes_dirty_files_and_merges() {
    let dir = repo();
    let path = dir.path();
    let initial = head(path);
    cli(path, &["switch", "-c", "topic"]);
    commit(path, "topic");
    cli(path, &["switch", "main"]);
    cli(path, &["merge", "--no-ff", "-m", "merge", "topic"]);
    let merge = head(path);
    for action in [CherryPick, Revert] {
        assert!(manage(path, action, &merge, None)
            .await
            .unwrap_err()
            .to_string()
            .contains("merge commit"));
    }
    assert!(serde_json::from_str::<ManageAction>(r#""resetHard""#).is_err());
    for invalid in ["HEAD", "--hard", &initial[..12]] {
        assert!(manage(path, ResetMixed, invalid, None).await.is_err());
    }
    let actions = [CheckoutCommit, CherryPick, Revert, ResetSoft, ResetMixed];
    for action in actions {
        assert!(git::manage(path, action, Some(&initial), None, None)
            .await
            .is_err());
        assert!(
            git::manage(path, action, Some(&initial), None, Some(&initial))
                .await
                .is_err()
        );
    }
    fs::write(path.join("file"), "unsaved").unwrap();
    for action in actions {
        assert!(manage(path, action, &initial, None).await.is_err());
    }
    assert_eq!(head(path), merge);
    assert_eq!(fs::read_to_string(path.join("file")).unwrap(), "unsaved");
    cli(path, &["add", "file"]);
    assert!(manage(path, ResetMixed, &initial, None).await.is_err());
    cli(path, &["restore", "--staged", "--worktree", "file"]);
    fs::write(path.join("extra"), "keep").unwrap();
    manage(path, CheckoutCommit, &initial, None).await.unwrap();
    assert_eq!(head(path), initial);
    assert!(git::status(path).await.unwrap().branch.is_none());
    assert_eq!(fs::read_to_string(path.join("extra")).unwrap(), "keep");
}

#[tokio::test]
async fn reset_soft_preserves_index_and_reset_mixed_preserves_worktree() {
    for (action, expected) in [(ResetSoft, "M  file"), (ResetMixed, " M file")] {
        let dir = repo();
        let path = dir.path();
        let initial = head(path);
        commit(path, "later");
        manage(path, action, &initial, None).await.unwrap();
        assert_eq!(head(path), initial);
        assert_eq!(cli(path, &["status", "--porcelain"]), expected);
        assert_eq!(fs::read_to_string(path.join("file")).unwrap(), "later");
    }
}

#[tokio::test]
async fn cherry_pick_and_revert_conflicts_support_matching_abort_and_continue() {
    for (action, name, wrong) in [
        (CherryPick, "cherry-pick", "revert"),
        (Revert, "revert", "cherry-pick"),
    ] {
        let dir = repo();
        let path = dir.path();
        cli(path, &["switch", "-c", "topic"]);
        let target = commit(path, "topic");
        cli(path, &["switch", "main"]);
        let before = commit(path, "main");
        for recovery in [AbortOperation, ContinueOperation] {
            assert!(manage(path, action, &target, None).await.is_err());
            assert_eq!(
                git::refs(path).await.unwrap().operation.as_deref(),
                Some(name)
            );
            assert!(manage(path, recovery, wrong, None).await.is_err());
            assert!(git::manage(path, recovery, Some(name), None, Some(&target))
                .await
                .is_err());
            if recovery == ContinueOperation {
                fs::write(path.join("file"), "resolved").unwrap();
                cli(path, &["add", "file"]);
            }
            manage(path, recovery, name, None).await.unwrap();
            assert!(git::refs(path).await.unwrap().operation.is_none());
            assert!(git::status(path).await.unwrap().files.is_empty());
            if recovery == AbortOperation {
                assert_eq!(head(path), before);
                assert_eq!(fs::read_to_string(path.join("file")).unwrap(), "main");
            } else {
                assert_ne!(head(path), before);
                assert_eq!(cli(path, &["show", "HEAD:file"]), "resolved");
            }
        }
    }
}


#[tokio::test]
async fn stash_diff_keeps_non_ascii_paths_unquoted() {
    let dir = repo();
    let path = dir.path();
    fs::write(path.join("图 标.txt"), "one\n").unwrap();
    cli(path, &["add", "图 标.txt"]);
    manage(path, StashSave, "tracked", Some("-m unicode")).await.unwrap();
    let stash = git::refs(path).await.unwrap().stashes.remove(0);
    let patch = git::stash_diff(path, &stash.id).await.unwrap();
    assert!(patch.unified_diff.contains("图 标.txt"), "{}", patch.unified_diff);
    assert!(!patch.unified_diff.contains("\\345"), "{}", patch.unified_diff);
}
