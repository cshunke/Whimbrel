use whimbrel_core::git::{self, Action};
use std::path::Path;
use std::process::Command as StdCommand;
use tempfile::TempDir;

fn git(args: &[&str], cwd: &Path) -> String {
    let out = StdCommand::new("git")
        .args(args)
        .current_dir(cwd)
        .env("LC_ALL", "C")
        .env("GIT_TERMINAL_PROMPT", "0")
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {:?} failed: {}",
        args,
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).to_string()
}

#[tokio::test]
async fn commit_signing_uses_configured_ssh_key() {
    if StdCommand::new("git").arg("--version").output().is_err()
        || StdCommand::new("ssh-keygen").arg("-?").output().is_err()
    {
        return;
    }
    let tmp = TempDir::new().unwrap();
    let key = tmp.path().join("id_ed25519");
    let status = StdCommand::new("ssh-keygen")
        .args(["-q", "-t", "ed25519", "-N", "", "-f"])
        .arg(&key)
        .status()
        .unwrap();
    if !status.success() {
        return;
    }
    let repo = tmp.path().join("repo");
    std::fs::create_dir_all(&repo).unwrap();
    git(&["init", "-q"], &repo);
    git(&["config", "user.name", "Test"], &repo);
    git(&["config", "user.email", "test@example.com"], &repo);
    git(&["config", "core.autocrlf", "false"], &repo);
    git(&["config", "core.eol", "lf"], &repo);
    git(&["config", "commit.gpgsign", "false"], &repo);

    git::configure(None, "ff-only".into(), false);
    git::configure_signing(
        true,
        "ssh".into(),
        Some(key.to_string_lossy().into_owned()),
    );
    std::fs::write(repo.join("f.txt"), "hello\n").unwrap();
    git::action(&repo, Action::Stage, &["f.txt".into()], None)
        .await
        .unwrap();
    git::action(&repo, Action::Commit, &[], Some("signed commit"))
        .await
        .unwrap();
    let raw = git(&["cat-file", "-p", "HEAD"], &repo);
    assert!(raw.contains("gpgsig"), "missing signature: {raw}");
    assert!(raw.contains("SSH SIGNATURE"), "missing SSH signature: {raw}");
}
