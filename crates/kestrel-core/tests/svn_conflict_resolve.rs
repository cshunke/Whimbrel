use kestrel_core::{SvnOps, SvnRunner};
use std::path::{Path, PathBuf};
use std::process::Command as StdCommand;
use tempfile::TempDir;

const BASE_CONTENT: &str = "l1\nl2\nmiddle\nl4\nl5\n";
const MINE_CONTENT: &str = "l1\nl2\nMINE\nl4\nl5\n";
const THEIRS_CONTENT: &str = "l1\nl2\nTHEIRS\nl4\nl5 theirs\n";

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

/// Create fresh text conflicts for each named file, with one conflicted block
/// (mine vs theirs) and one already-merged non-conflicting change (`l5 theirs`).
fn conflict_fixture(files: &[&str]) -> Option<(TempDir, PathBuf)> {
    if !svn_available() {
        return None;
    }
    let tmp = TempDir::new().unwrap();
    let repo_dir = tmp.path().join("repo");
    assert!(StdCommand::new("svnadmin")
        .args(["create", repo_dir.to_str().unwrap()])
        .status()
        .unwrap()
        .success());
    let repo_url = reqwest::Url::from_file_path(&repo_dir).unwrap().to_string();
    let wc1 = tmp.path().join("wc1");
    let wc2 = tmp.path().join("wc2");
    svn(
        &["co", "-q", "--", &repo_url, wc1.to_str().unwrap()],
        tmp.path(),
    );
    for file in files {
        std::fs::write(wc1.join(file), BASE_CONTENT).unwrap();
        svn(&["add", "-q", file], &wc1);
    }
    svn(&["commit", "-q", "-m", "base"], &wc1);

    svn(
        &["co", "-q", "--", &repo_url, wc2.to_str().unwrap()],
        tmp.path(),
    );
    for file in files {
        std::fs::write(wc2.join(file), THEIRS_CONTENT).unwrap();
    }
    svn(&["commit", "-q", "-m", "theirs"], &wc2);

    for file in files {
        std::fs::write(wc1.join(file), MINE_CONTENT).unwrap();
    }
    let update = StdCommand::new("svn")
        .args(["update"])
        .current_dir(&wc1)
        .output()
        .unwrap();
    assert!(
        update.status.success()
            || String::from_utf8_lossy(&update.stdout).contains("C")
            || String::from_utf8_lossy(&update.stderr).contains("conflict"),
        "svn update failed: {}",
        String::from_utf8_lossy(&update.stderr)
    );
    for file in files {
        assert!(wc1.join(format!("{file}.mine")).is_file());
    }
    Some((tmp, wc1))
}

async fn assert_clean(ops: &SvnOps<'_>, wc: &Path, file: &str, mode: &str) {
    let status = ops.status(wc, false, None).await.unwrap();
    assert!(
        !status.iter().any(|entry| entry.path == file
            && (entry.item_status == "conflicted"
                || entry.props_status == "conflicted"
                || entry.tree_conflicted)),
        "mode {mode} left {file} conflicted: {status:?}"
    );
}

#[tokio::test]
async fn resolve_supports_all_six_accept_modes_on_text_conflicts() {
    let cases = [
        ("mine-full", MINE_CONTENT),
        ("theirs-full", THEIRS_CONTENT),
        ("base", BASE_CONTENT),
        (
            "mine-conflict",
            "l1\nl2\nMINE\nl4\nl5 theirs\n",
        ),
        (
            "theirs-conflict",
            "l1\nl2\nTHEIRS\nl4\nl5 theirs\n",
        ),
    ];

    for (mode, expected) in cases {
        let Some((_tmp, wc)) = conflict_fixture(&["f.txt"]) else {
            return;
        };
        let runner = SvnRunner::default();
        let ops = SvnOps::new(&runner);
        ops.resolve(&wc, &["f.txt".to_string()], mode)
            .await
            .unwrap_or_else(|e| panic!("mode {mode} failed: {e}"));
        assert_eq!(
            std::fs::read_to_string(wc.join("f.txt")).unwrap(),
            expected,
            "mode {mode}"
        );
        assert_clean(&ops, &wc, "f.txt", mode).await;
    }

    // `working` keeps the marked-up working file and clears conflict state.
    let Some((_tmp, wc)) = conflict_fixture(&["f.txt"]) else {
        return;
    };
    let runner = SvnRunner::default();
    let ops = SvnOps::new(&runner);
    ops.resolve(&wc, &["f.txt".to_string()], "working")
        .await
        .unwrap();
    let content = std::fs::read_to_string(wc.join("f.txt")).unwrap();
    assert!(content.contains("<<<<<<<"), "{content}");
    assert!(content.contains("MINE"), "{content}");
    assert!(content.contains("THEIRS"), "{content}");
    assert_clean(&ops, &wc, "f.txt", "working").await;
}

#[tokio::test]
async fn resolve_targets_only_the_selected_path() {
    let Some((_tmp, wc)) = conflict_fixture(&["f.txt", "g.txt"]) else {
        return;
    };
    let runner = SvnRunner::default();
    let ops = SvnOps::new(&runner);

    ops.resolve(&wc, &["f.txt".to_string()], "mine-full")
        .await
        .unwrap();

    assert_eq!(
        std::fs::read_to_string(wc.join("f.txt")).unwrap(),
        MINE_CONTENT
    );
    let status = ops.status(&wc, false, None).await.unwrap();
    assert!(
        !status.iter().any(|entry| entry.path == "f.txt" && entry.item_status == "conflicted"),
        "f.txt should be resolved: {status:?}"
    );
    assert!(
        status
            .iter()
            .any(|entry| entry.path == "g.txt" && entry.item_status == "conflicted"),
        "g.txt must remain conflicted: {status:?}"
    );
    let g_content = std::fs::read_to_string(wc.join("g.txt")).unwrap();
    assert!(g_content.contains("<<<<<<<") && g_content.contains("THEIRS"));
}

#[tokio::test]
async fn resolve_rejects_unsupported_accept_mode_before_spawning_svn() {
    let runner = SvnRunner::new(Some("/nonexistent/kestrel-svn-binary".into()));
    let ops = SvnOps::new(&runner);

    let err = ops
        .resolve(Path::new("/tmp"), &["f.txt".to_string()], "auto")
        .await
        .unwrap_err();
    let message = err.to_string();
    assert!(
        message.to_lowercase().contains("accept"),
        "unexpected error: {message}"
    );
    assert!(message.contains("auto"), "unexpected error: {message}");
    assert!(
        runner.transcript().is_empty(),
        "svn must not be spawned for an invalid accept mode: {:?}",
        runner.transcript()
    );
}
