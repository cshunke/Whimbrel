use whimbrel_core::{git, SvnRunner, VcsKind, WorkingCopy};
use std::{fs, path::Path, process::Command};
use tempfile::TempDir;

fn cli(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(dir)
        .args(args)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8(out.stdout).unwrap().trim_end().to_owned()
}

fn repo() -> TempDir {
    let dir = TempDir::new().unwrap();
    cli(dir.path(), &["init", "-q", "-b", "main"]);
    cli(dir.path(), &["config", "user.name", "Test Author"]);
    cli(dir.path(), &["config", "user.email", "test@example.com"]);
    cli(dir.path(), &["config", "core.autocrlf", "false"]);
    cli(dir.path(), &["config", "core.eol", "lf"]);
    cli(dir.path(), &["config", "commit.gpgSign", "false"]);
    cli(dir.path(), &["config", "core.hooksPath", "/dev/null"]);
    dir
}

#[tokio::test]
async fn history_pagination_and_single_file_filter() {
    let dir = repo();
    let path = dir.path();
    fs::write(path.join("a.txt"), "one\n").unwrap();
    cli(path, &["add", "a.txt"]);
    cli(path, &["commit", "-qm", "c1"]);

    fs::write(path.join("b.txt"), "two\n").unwrap();
    cli(path, &["add", "b.txt"]);
    cli(path, &["commit", "-qm", "c2"]);

    fs::write(path.join("a.txt"), "three\n").unwrap();
    cli(path, &["add", "a.txt"]);
    cli(path, &["commit", "-qm", "c3"]);

    let page1 = git::history_query(path, false, None, None, 2, 0, None, None).await.unwrap();
    assert_eq!(page1.len(), 2);
    assert_eq!(page1[0].subject, "c3");
    assert_eq!(page1[1].subject, "c2");

    let page2 = git::history_query(path, false, None, None, 2, 2, None, None).await.unwrap();
    assert_eq!(page2.len(), 1);
    assert_eq!(page2[0].subject, "c1");

    let only_a = git::history_query(path, false, None, Some("a.txt"), 10, 0, None, None)
        .await
        .unwrap();
    assert_eq!(only_a.len(), 2);
    assert_eq!(only_a[0].subject, "c3");
    assert_eq!(only_a[1].subject, "c1");

    let patch = git::commit_patch(path, &page1[0].id).await.unwrap();
    assert!(patch.contains("+three"));
}

#[tokio::test]
async fn remotes_tags_and_worktrees_end_to_end() {
    let bare = TempDir::new().unwrap();
    cli(bare.path(), &["init", "--bare", "-q"]);
    let bare_url = reqwest::Url::from_file_path(bare.path()).unwrap().to_string();

    let dir = repo();
    let path = dir.path();
    fs::write(path.join("file.txt"), "hello\n").unwrap();
    cli(path, &["add", "file.txt"]);
    cli(path, &["commit", "-qm", "init"]);

    // Remotes
    assert!(git::remotes(path).await.unwrap().is_empty());
    assert!(git::manage_remote(path, "add", "bad", Some("ext::sh -c id")).await.is_err());
    git::manage_remote(path, "add", "origin", Some(&bare_url)).await.unwrap();
    let list = git::remotes(path).await.unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].name, "origin");
    assert_eq!(list[0].fetch_url, bare_url);

    // Tags: create lightweight + annotated, push, delete
    git::manage_tag(path, "create", "v1.0.0", None, Some("release 1")).await.unwrap();
    git::manage_tag(path, "push", "v1.0.0", None, None).await.unwrap();
    assert!(cli(bare.path(), &["tag"]).contains("v1.0.0"));
    git::manage_tag(path, "delete", "v1.0.0", None, None).await.unwrap();
    assert!(!git::refs(path).await.unwrap().tags.contains(&"v1.0.0".to_string()));

    // Worktrees: add, list, reject removing main, remove linked
    let wt_parent = TempDir::new().unwrap();
    let wt_dir = wt_parent.path().join("feat-wt");
    let wt_str = wt_dir.to_string_lossy().to_string();
    git::manage_worktree(path, "add", &wt_str, Some("feat-wt"), true).await.unwrap();
    let wts = git::worktrees(path).await.unwrap();
    assert_eq!(wts.len(), 2);
    assert!(wts[0].is_main);
    assert!(!wts[1].is_main);
    assert_eq!(wts[1].branch.as_deref(), Some("feat-wt"));
    assert!(git::manage_worktree(path, "remove", &wts[0].path, None, false).await.is_err());
    git::manage_worktree(path, "remove", &wts[1].path, None, false).await.unwrap();
    assert_eq!(git::worktrees(path).await.unwrap().len(), 1);

    // Working patch
    fs::write(path.join("file.txt"), "hello world\n").unwrap();
    let wp = git::working_patch(path, &["file.txt".into()]).await.unwrap();
    assert!(wp.contains("+hello world"));

    // Remove remote
    git::manage_remote(path, "remove", "origin", None).await.unwrap();
    assert!(git::remotes(path).await.unwrap().is_empty());
}

#[tokio::test]
async fn history_search_supports_message_author_and_code_scopes() {
    let dir = repo();
    let path = dir.path();

    cli(path, &["config", "user.name", "Alice"]);
    fs::write(path.join("a.txt"), "one\n").unwrap();
    cli(path, &["add", "a.txt"]);
    cli(path, &["commit", "-qm", "fix parser"]);

    cli(path, &["config", "user.name", "Bob"]);
    fs::write(path.join("b.txt"), "two\n").unwrap();
    cli(path, &["add", "b.txt"]);
    cli(path, &["commit", "-qm", "docs update"]);

    cli(path, &["config", "user.name", "Alice"]);
    fs::write(path.join("a.txt"), "needle\n").unwrap();
    cli(path, &["add", "a.txt"]);
    cli(path, &["commit", "-qm", "rewrite a"]);

    let message = git::history_query(path, false, None, None, 10, 0, Some("PARSER"), Some("message"))
        .await
        .unwrap();
    assert_eq!(
        message.iter().map(|c| c.subject.as_str()).collect::<Vec<_>>(),
        vec!["fix parser"]
    );

    let author = git::history_query(path, false, None, None, 10, 0, Some("bob"), Some("author"))
        .await
        .unwrap();
    assert_eq!(
        author.iter().map(|c| c.subject.as_str()).collect::<Vec<_>>(),
        vec!["docs update"]
    );

    let code = git::history_query(path, false, None, None, 10, 0, Some("needle"), Some("code"))
        .await
        .unwrap();
    assert_eq!(
        code.iter().map(|c| c.subject.as_str()).collect::<Vec<_>>(),
        vec!["rewrite a"]
    );

    let paged = git::history_query(path, false, None, None, 1, 1, Some("a"), Some("message"))
        .await
        .unwrap();
    assert_eq!(paged.iter().map(|c| c.subject.as_str()).collect::<Vec<_>>(), vec!["docs update"]);

    let all = git::history_query(path, false, None, None, 10, 0, Some("  "), Some("bogus"))
        .await
        .unwrap();
    assert_eq!(all.len(), 3);
    assert!(git::history_query(path, false, None, None, 10, 0, Some("x"), Some("bogus"))
        .await
        .is_err());
}

#[tokio::test]
async fn clone_repo_streaming_reports_cancel() {
    let source = repo();
    fs::write(source.path().join("f.txt"), "hello\n").unwrap();
    cli(source.path(), &["add", "f.txt"]);
    cli(source.path(), &["commit", "-qm", "init"]);
    let url = reqwest::Url::from_file_path(source.path()).unwrap().to_string();
    let dest_root = TempDir::new().unwrap();
    let dest = dest_root.path().join("cancelled");
    let cancel: whimbrel_core::runner::CancelFlag =
        std::sync::Arc::new(std::sync::atomic::AtomicBool::new(true));
    let err = git::clone_repo_streaming(
        &url,
        &dest,
        std::sync::Arc::new(|_| {}),
        Some(cancel),
    )
    .await
    .unwrap_err();
    assert!(matches!(err, whimbrel_core::SvnError::Cancelled), "{err}");
}

#[tokio::test]
async fn clone_repo_opens_workspace_from_destination_with_spaces() {
    let source = repo();
    fs::write(source.path().join("f.txt"), "hello\n").unwrap();
    cli(source.path(), &["add", "f.txt"]);
    cli(source.path(), &["commit", "-qm", "init"]);
    let url = reqwest::Url::from_file_path(source.path()).unwrap().to_string();

    let dest_root = TempDir::new().unwrap();
    let dest = dest_root.path().join("my cloned repo");
    git::clone_repo(&url, &dest).await.unwrap();
    let wc = WorkingCopy::open(
        dest.to_string_lossy().into_owned(),
        &SvnRunner::new(None),
        None,
    )
    .await
    .unwrap();
    assert_eq!(wc.kind, VcsKind::Git);
    assert_eq!(
        Path::new(&wc.path).canonicalize().unwrap(),
        dest.canonicalize().unwrap()
    );
    assert_eq!(wc.name, "my cloned repo");
}
