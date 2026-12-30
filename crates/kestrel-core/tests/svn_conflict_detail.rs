use kestrel_core::{ConflictDetail, SvnOps, SvnRunner};
use std::path::{Path, PathBuf};
use std::process::Command as StdCommand;
use tempfile::TempDir;

fn svn(args: &[&str], cwd: &Path) -> String {
    let out = StdCommand::new("svn")
        .args(args)
        .current_dir(cwd)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "svn {:?} failed: {}",
        args,
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).to_string()
}

fn svn_available() -> bool {
    StdCommand::new("svnadmin").arg("--version").output().is_ok()
        && StdCommand::new("svn").arg("--version").output().is_ok()
}

fn init_repo(tmp: &Path) -> String {
    let repo_dir = tmp.join("repo");
    assert!(StdCommand::new("svnadmin")
        .args(["create", repo_dir.to_str().unwrap()])
        .status()
        .unwrap()
        .success());
    reqwest::Url::from_file_path(&repo_dir).unwrap().to_string()
}

fn checkout(repo_url: &str, dest: &Path, cwd: &Path) {
    svn(
        &["checkout", "-q", "--", repo_url, dest.to_str().unwrap()],
        cwd,
    );
}

fn update_allow_conflict(wc: &Path) {
    let out = StdCommand::new("svn")
        .args(["update"])
        .current_dir(wc)
        .output()
        .unwrap();
    assert!(
        out.status.success()
            || String::from_utf8_lossy(&out.stdout).contains("C")
            || String::from_utf8_lossy(&out.stderr).contains("conflict"),
        "svn update failed: {}",
        String::from_utf8_lossy(&out.stderr)
    );
}

/// Text content conflict with `.mine`, `.r1` (base), `.r2` (theirs), and a marked-up working file.
fn text_conflict_fixture() -> Option<(TempDir, PathBuf)> {
    if !svn_available() {
        return None;
    }
    let tmp = TempDir::new().unwrap();
    let repo_url = init_repo(tmp.path());
    let wc1 = tmp.path().join("wc1");
    let wc2 = tmp.path().join("wc2");
    checkout(&repo_url, &wc1, tmp.path());
    std::fs::write(wc1.join("f.txt"), "line 1\nshared\nline 3\n").unwrap();
    svn(&["add", "-q", "f.txt"], &wc1);
    svn(&["commit", "-q", "-m", "base"], &wc1);

    checkout(&repo_url, &wc2, tmp.path());
    std::fs::write(wc2.join("f.txt"), "line 1\nTHEIRS\nline 3\n").unwrap();
    svn(&["commit", "-q", "-m", "theirs"], &wc2);

    std::fs::write(wc1.join("f.txt"), "line 1\nMINE\nline 3\n").unwrap();
    update_allow_conflict(&wc1);
    assert!(wc1.join("f.txt.mine").is_file());
    assert!(wc1.join("f.txt.r1").is_file());
    assert!(wc1.join("f.txt.r2").is_file());
    Some((tmp, wc1))
}

/// One path with both a text content conflict and a property conflict.
fn dual_conflict_fixture() -> Option<(TempDir, PathBuf)> {
    if !svn_available() {
        return None;
    }
    let tmp = TempDir::new().unwrap();
    let repo_url = init_repo(tmp.path());
    let wc1 = tmp.path().join("wc1");
    let wc2 = tmp.path().join("wc2");
    checkout(&repo_url, &wc1, tmp.path());
    std::fs::write(wc1.join("f.txt"), "line 1\nshared\nline 3\n").unwrap();
    svn(&["add", "-q", "f.txt"], &wc1);
    svn(&["propset", "-q", "testprop", "base", "f.txt"], &wc1);
    svn(&["commit", "-q", "-m", "base"], &wc1);

    checkout(&repo_url, &wc2, tmp.path());
    std::fs::write(wc2.join("f.txt"), "line 1\nTHEIRS\nline 3\n").unwrap();
    svn(&["propset", "-q", "testprop", "theirs", "f.txt"], &wc2);
    svn(&["commit", "-q", "-m", "theirs"], &wc2);

    std::fs::write(wc1.join("f.txt"), "line 1\nMINE\nline 3\n").unwrap();
    svn(&["propset", "-q", "testprop", "mine", "f.txt"], &wc1);
    update_allow_conflict(&wc1);
    Some((tmp, wc1))
}

fn assert_side(side: &kestrel_core::ConflictSide, expected: &str) {
    assert!(side.available, "side unavailable: {:?}", side.reason);
    assert_eq!(side.content.as_deref(), Some(expected));
}

#[tokio::test]
async fn conflict_detail_returns_text_conflict_sides() {
    let Some((_tmp, wc)) = text_conflict_fixture() else {
        return;
    };
    let runner = SvnRunner::default();
    let ops = SvnOps::new(&runner);
    let detail: ConflictDetail = ops.conflict_detail(&wc, "f.txt", None).await.unwrap();

    assert_eq!(detail.path, "f.txt");
    assert!(detail.is_text_conflict);
    assert!(!detail.is_binary_conflict);
    assert!(!detail.is_property_conflict);
    assert!(!detail.is_tree_conflict);
    assert_side(&detail.mine, "line 1\nMINE\nline 3\n");
    assert_side(&detail.base, "line 1\nshared\nline 3\n");
    assert_side(&detail.theirs, "line 1\nTHEIRS\nline 3\n");
    assert!(detail.working.available);
    let working = detail.working.content.as_deref().unwrap();
    assert!(working.contains("<<<<<<<"));
    assert!(working.contains("MINE"));
    assert!(working.contains("THEIRS"));
    assert!(detail.mine.reason.is_none());
}

#[tokio::test]
async fn conflict_detail_reports_missing_binary_and_oversized_sides() {
    let Some((_tmp, wc)) = text_conflict_fixture() else {
        return;
    };
    let runner = SvnRunner::default();
    let ops = SvnOps::new(&runner);

    // Missing side: remove the theirs artifact (`.r2`).
    std::fs::remove_file(wc.join("f.txt.r2")).unwrap();
    // Binary side: NUL byte in the mine artifact.
    std::fs::write(wc.join("f.txt.mine"), b"\x00\x01binary mine").unwrap();
    // Oversized side: over the 1 MiB read cap in the base artifact (`.r1`).
    let oversized = "x".repeat(1024 * 1024 + 1);
    std::fs::write(wc.join("f.txt.r1"), oversized).unwrap();

    let detail = ops.conflict_detail(&wc, "f.txt", None).await.unwrap();
    assert!(detail.is_text_conflict);
    assert!(detail.working.available);

    assert!(!detail.theirs.available);
    assert_eq!(detail.theirs.reason_code.as_deref(), Some("missing"));
    assert!(detail.theirs.reason.as_deref().unwrap().to_lowercase().contains("missing"));

    assert!(!detail.mine.available);
    assert_eq!(detail.mine.reason_code.as_deref(), Some("binary"));
    assert!(detail.mine.reason.as_deref().unwrap().to_lowercase().contains("binary"));

    assert!(!detail.base.available);
    assert_eq!(detail.base.reason_code.as_deref(), Some("tooLarge"));
    let reason = detail.base.reason.as_deref().unwrap().to_lowercase();
    assert!(reason.contains("large") || reason.contains("limit"), "{reason}");
}

#[tokio::test]
async fn conflict_detail_rejects_path_traversal() {
    let Some((_tmp, wc)) = text_conflict_fixture() else {
        return;
    };
    let runner = SvnRunner::default();
    let ops = SvnOps::new(&runner);

    let err = ops
        .conflict_detail(&wc, "../outside.txt", None)
        .await
        .unwrap_err();
    assert!(err.to_string().to_lowercase().contains("traversal"), "{err}");

    let err = ops
        .conflict_detail(&wc, "/etc/passwd", None)
        .await
        .unwrap_err();
    assert!(err.to_string().to_lowercase().contains("absolute"), "{err}");
}

#[tokio::test]
async fn conflict_detail_handles_text_and_property_conflict_together() {
    let Some((_tmp, wc)) = dual_conflict_fixture() else {
        return;
    };
    let runner = SvnRunner::default();
    let ops = SvnOps::new(&runner);
    let detail = ops.conflict_detail(&wc, "f.txt", None).await.unwrap();

    assert!(detail.is_text_conflict);
    assert!(detail.is_property_conflict);
    assert!(!detail.is_binary_conflict);
    assert!(!detail.is_tree_conflict);
    assert_side(&detail.mine, "line 1\nMINE\nline 3\n");
    assert_side(&detail.theirs, "line 1\nTHEIRS\nline 3\n");
}
