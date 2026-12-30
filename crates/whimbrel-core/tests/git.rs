use whimbrel_core::git::{self, Action, DiffSource};
use whimbrel_core::{SvnError, VcsKind, WorkingCopy};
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
    cli(dir.path(), &["config", "core.hooksPath", ".no-hooks"]);
    dir
}

async fn apply(path: &Path, action: Action, files: &[&str], value: Option<&str>) {
    let files = files.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    git::action(path, action, &files, value).await.unwrap();
}

fn initial_commit(path: &Path) {
    fs::write(path.join("file"), "first\nsecond\n").unwrap();
    cli(path, &["add", "file"]);
    cli(path, &["commit", "-qm", "initial"]);
}

#[tokio::test]
async fn graph_keeps_parent_order_and_can_include_unmerged_branches() {
    let dir = repo();
    let path = dir.path();
    initial_commit(path);
    cli(path, &["tag", "v1"]);
    cli(path, &["switch", "-c", "feature"]);
    cli(path, &["commit", "--allow-empty", "-m", "topic\n\ndetails line"]);
    cli(path, &["switch", "main"]);
    assert_eq!(git::history(path, false).await.unwrap().len(), 1);
    let all = git::history(path, true).await.unwrap();
    assert_eq!(all.len(), 2);
    assert!(all[0].refs.contains("feature"));
    assert_eq!(all[0].body, "details line");
    assert!(all[1].refs.contains("tag: v1"));
    cli(path, &["merge", "--no-ff", "-m", "merge", "feature"]);
    let log = git::history(path, false).await.unwrap();
    assert_eq!(log[0].parents, [log[2].id.clone(), log[1].id.clone()]);
    assert!(log[0].refs.contains("main"));
    assert!(log[2].parents.is_empty());
}

#[test]
fn old_working_copy_defaults_to_svn_and_commands_are_allowlisted() {
    let mut wc: WorkingCopy = serde_json::from_str(
        r#"{"id":"1","name":"old","path":"/src","url":"","repoRoot":"","revision":3}"#,
    )
    .unwrap();
    assert_eq!(wc.kind, VcsKind::Svn);
    assert_eq!(serde_json::to_value(&wc).unwrap()["kind"], "svn");
    wc.kind = VcsKind::Git;
    assert_eq!(serde_json::to_value(&wc).unwrap()["kind"], "git");
    assert!(serde_json::from_str::<Action>(r#""reset""#).is_err());
    assert!(matches!(
        serde_json::from_str::<Action>(r#""createBranch""#),
        Ok(Action::CreateBranch)
    ));
}

#[tokio::test]
async fn unborn_head_literal_pathspecs_and_staged_patch() {
    let dir = repo();
    let path = dir.path();
    let status = git::status(path).await.unwrap();
    assert_eq!(status.branch.as_deref(), Some("main"));
    assert!(status.head.is_none());
    assert!(git::history(path, false).await.unwrap().is_empty());
    // Windows forbids ':' and '*', but Git also expands bracket expressions.
    let pattern = if cfg!(windows) { "[u]nrelated" } else { ":(glob)*" };
    let spaced = if cfg!(windows) { " space and 雪" } else { " space\tand\nnewline " };
    for file in [pattern, "--force", "-", spaced, "unrelated"] {
        fs::write(path.join(file), "untracked\n").unwrap();
        let diff = git::diff(path, file, None, DiffSource::Working, None, false)
            .await
            .unwrap();
        assert!(diff.unified_diff.contains("+untracked"), "{file}: {diff:?}");
    }
    let selected = [pattern, spaced, "--force"];
    apply(path, Action::Stage, &selected, None).await;
    let status = git::status(path).await.unwrap();
    assert_eq!(status.files.iter().filter(|f| f.index == "A").count(), 3);
    assert!(status
        .files
        .iter()
        .any(|f| f.path == "unrelated" && f.index == "?"));
    fs::write(path.join(pattern), "edited again\n").unwrap();
    let patch = git::staged_patch(path).await.unwrap();
    assert!(patch.contains("+untracked"));
    assert!(!patch.contains("edited again"));
    apply(path, Action::Unstage, &[pattern], None).await;
    assert_eq!(
        fs::read_to_string(path.join(pattern)).unwrap(),
        "edited again\n"
    );
    assert_eq!(
        git::status(path)
            .await
            .unwrap()
            .files
            .iter()
            .filter(|f| f.index == "A")
            .count(),
        2
    );
    apply(path, Action::Commit, &[], Some("first\tcommit")).await;
    let history = git::history(path, false).await.unwrap();
    assert_eq!(history[0].subject, "first\tcommit");
    let id = &history[0].id;
    assert_eq!(git::commit_files(path, id).await.unwrap().len(), 2);
    let diff = git::diff(path, "--force", None, DiffSource::Commit, Some(id), false)
        .await
        .unwrap();
    assert!(diff.unified_diff.contains("+untracked"));
    assert!(git::commit_files(path, "--output=bad").await.is_err());
}

#[tokio::test]
async fn discard_keeps_index_and_rejects_untracked_obstructions() {
    let dir = repo();
    let path = dir.path();
    initial_commit(path);
    fs::write(path.join("file"), "staged\n").unwrap();
    apply(path, Action::Stage, &["file"], None).await;
    fs::write(path.join("file"), "staged  \n").unwrap();
    let diff = git::diff(path, "file", None, DiffSource::Working, None, true)
        .await
        .unwrap();
    assert!(diff.is_unchanged);
    assert_eq!(diff.plain_content.as_deref(), Some("staged  \n"));
    fs::write(path.join("other"), "untouched").unwrap();
    for files in [
        vec![],
        vec![".".into()],
        vec!["../file".into()],
        vec!["file".into(), "other".into()],
    ] {
        assert!(git::action(path, Action::Discard, &files, None)
            .await
            .is_err());
    }
    assert_eq!(fs::read_to_string(path.join("file")).unwrap(), "staged  \n");
    apply(path, Action::Discard, &["file"], None).await;
    assert_eq!(fs::read_to_string(path.join("file")).unwrap(), "staged\n");
    assert_eq!(cli(path, &["show", ":file"]), "staged");
    fs::remove_file(path.join("file")).unwrap();
    fs::create_dir(path.join("file")).unwrap();
    fs::write(path.join("file/untracked"), "keep").unwrap();
    assert!(git::action(path, Action::Discard, &["file".into()], None)
        .await
        .is_err());
    assert_eq!(
        fs::read_to_string(path.join("file/untracked")).unwrap(),
        "keep"
    );
}

#[tokio::test]
async fn rename_with_dirty_worktree_unstages_both_paths_and_preserves_blame() {
    let dir = repo();
    let path = dir.path();
    initial_commit(path);
    let new = "renamed file";
    cli(path, &["mv", "file", new]);
    fs::write(path.join(new), "first\n\tworking\n").unwrap();
    let status = git::status(path).await.unwrap();
    let file = &status.files[0];
    assert_eq!(file.path, new);
    assert_eq!(file.previous_path.as_deref(), Some("file"));
    assert_eq!((&*file.index, &*file.worktree), ("R", "M"));
    for (source, expected) in [
        (DiffSource::Staged, "rename from file"),
        (DiffSource::Working, "+\tworking"),
    ] {
        let diff = git::diff(
            path,
            new,
            file.previous_path.as_deref(),
            source,
            None,
            false,
        )
        .await
        .unwrap();
        assert!(diff.unified_diff.contains(expected), "{diff:?}");
    }
    apply(path, Action::Unstage, &[new], None).await;
    assert!(git::staged_patch(path).await.unwrap().is_empty());
    fs::write(path.join(new), "first\nsecond\n").unwrap();
    apply(path, Action::Stage, &["file", new], None).await;
    apply(path, Action::Commit, &[], Some("rename")).await;
    let history = git::history(path, false).await.unwrap();
    let id = &history[0].id;
    assert_eq!(git::commit_files(path, id).await.unwrap(), [new]);
    let diff = git::diff(path, new, None, DiffSource::Commit, Some(id), false)
        .await
        .unwrap();
    assert!(diff.unified_diff.contains("rename from file"));
    let lines = git::blame(path, new).await.unwrap();
    assert_eq!(lines[1].line, 2);
    assert_eq!(lines[1].author, "Test Author");
    assert_eq!(lines[1].commit, history[1].id);
    assert_eq!(lines[1].text, "second");
    apply(path, Action::Amend, &[], Some("renamed")).await;
    assert_eq!(
        git::history(path, false).await.unwrap()[0].subject,
        "renamed"
    );
}

#[tokio::test]
async fn images_compare_head_index_and_working_file_independently() {
    let dir = repo();
    let path = dir.path();
    let file = "asset.png";
    fs::write(path.join(file), b"a").unwrap();
    apply(path, Action::Stage, &[file], None).await;
    apply(path, Action::Commit, &[], Some("add image")).await;
    let history = git::history(path, false).await.unwrap();
    fs::write(path.join(file), b"b").unwrap();
    apply(path, Action::Stage, &[file], None).await;
    fs::write(path.join(file), b"c").unwrap();
    for (source, before, after) in [
        (DiffSource::Commit, None, "YQ=="),
        (DiffSource::Staged, Some("YQ=="), "Yg=="),
        (DiffSource::Working, Some("Yg=="), "Yw=="),
    ] {
        let diff = git::diff(path, file, None, source, Some(&history[0].id), false)
            .await
            .unwrap();
        assert!(diff.is_image && diff.is_binary);
        assert_eq!(
            diff.base_image_data_url,
            before.map(|data| format!("data:image/png;base64,{data}"))
        );
        assert_eq!(
            diff.working_image_data_url.unwrap(),
            format!("data:image/png;base64,{after}")
        );
    }
}

#[tokio::test]
async fn linked_worktree_detached_head_and_conflicts() {
    let dir = repo();
    let path = dir.path();
    initial_commit(path);
    let outside = TempDir::new().unwrap();
    assert_eq!(git::root(outside.path()).await.unwrap(), None);
    let linked = outside.path().join("linked");
    cli(
        path,
        &["worktree", "add", "--detach", linked.to_str().unwrap()],
    );
    fs::create_dir(linked.join("sub")).unwrap();
    let root = git::root(&linked.join("sub")).await.unwrap().unwrap();
    assert_eq!(root.canonicalize().unwrap(), linked.canonicalize().unwrap());
    let status = git::status(&linked).await.unwrap();
    assert!(status.branch.is_none() && status.head.is_some());
    apply(path, Action::CreateBranch, &[], Some("feature")).await;
    assert_eq!(git::branches(path).await.unwrap(), ["feature", "main"]);
    fs::write(path.join("file"), "feature\n").unwrap();
    cli(path, &["commit", "-qam", "feature"]);
    apply(path, Action::Switch, &[], Some("main")).await;
    fs::write(path.join("file"), "main\n").unwrap();
    assert!(git::action(path, Action::Switch, &[], Some("feature"))
        .await
        .is_err());
    assert_eq!(fs::read_to_string(path.join("file")).unwrap(), "main\n");
    cli(path, &["commit", "-qam", "main"]);
    let out = Command::new("git")
        .current_dir(path)
        .args(["merge", "feature"])
        .output()
        .unwrap();
    assert!(!out.status.success());
    let status = git::status(path).await.unwrap();
    assert!(status.files[0].conflicted);
    assert_eq!(status.files[0].path, "file");
    assert!(git::action(path, Action::Discard, &["file".into()], None)
        .await
        .is_err());
}

#[tokio::test]
async fn local_clone_first_push_fetch_and_fast_forward_pull() {
    let dir = repo();
    let path = dir.path();
    // The clone checks out files before we can configure it locally.
    fs::write(path.join(".gitattributes"), "file text eol=lf\n").unwrap();
    cli(path, &["add", ".gitattributes"]);
    initial_commit(path);
    let outside = TempDir::new().unwrap();
    let bare = outside.path().join("bare");
    let clone = outside.path().join("clone");
    let error = git::clone_repo("custom::unsupported", &clone)
        .await
        .unwrap_err();
    assert!(error.to_string().contains("not allowed"), "{error}");
    cli(
        path,
        &["init", "--bare", "-b", "main", bare.to_str().unwrap()],
    );
    cli(path, &["remote", "add", "origin", bare.to_str().unwrap()]);
    apply(path, Action::Push, &[], None).await;
    assert_eq!(
        git::status(path).await.unwrap().upstream.as_deref(),
        Some("origin/main")
    );
    git::clone_repo(bare.to_str().unwrap(), &clone)
        .await
        .unwrap();
    fs::write(path.join("file"), "updated\n").unwrap();
    cli(path, &["commit", "-qam", "update"]);
    assert_eq!(git::status(path).await.unwrap().ahead, 1);
    apply(path, Action::Push, &[], None).await;
    apply(&clone, Action::Fetch, &[], None).await;
    assert_eq!(git::status(&clone).await.unwrap().behind, 1);
    apply(&clone, Action::Pull, &[], None).await;
    assert_eq!(fs::read_to_string(clone.join("file")).unwrap(), "updated\n");
}


#[test]
fn check_ignored_blocking_handles_large_input_without_pipe_deadlock() {
    let dir = repo();
    let path = dir.path();
    fs::write(path.join(".gitignore"), "ignored-*\n").unwrap();
    let rels: Vec<String> = (0..12000)
        .map(|i| {
            if i % 2 == 0 {
                format!("ignored-file-{i}.txt")
            } else {
                format!("tracked-file-{i}.txt")
            }
        })
        .collect();
    let ignored = git::check_ignored_blocking(path, &rels).unwrap();
    assert_eq!(ignored.len(), 6000);
    assert!(ignored.iter().all(|p| p.starts_with("ignored-file-")));
}


#[test]
fn check_ignored_blocking_treats_wildcard_bracket_names_literally() {
    let dir = repo();
    let path = dir.path();
    fs::write(path.join(".gitignore"), "ignored.txt\nstar*.txt\nliteral1.txt\n").unwrap();
    for name in ["ignored.txt", "literal1.txt", "literal[1].txt"] {
        fs::write(path.join(name), "x").unwrap();
    }
    #[cfg(unix)]
    for name in ["star*.txt", "st*r.txt"] {
        fs::write(path.join(name), "x").unwrap();
    }
    let rels = vec![
        "ignored.txt".to_string(),
        "star*.txt".to_string(),
        "st*r.txt".to_string(),
        "literal[1].txt".to_string(),
    ];
    let ignored = git::check_ignored_blocking(path, &rels).unwrap();
    // `literal[1].txt` must be checked literally, not expanded as a `[1]` glob to literal1.txt.
    assert_eq!(ignored, vec!["ignored.txt".to_string(), "star*.txt".to_string()]);
}

struct UnauthorizedServer {
    addr: std::net::SocketAddr,
    stop: std::sync::Arc<std::sync::atomic::AtomicBool>,
    handle: Option<std::thread::JoinHandle<()>>,
}

impl UnauthorizedServer {
    fn start() -> Self {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let addr = listener.local_addr().unwrap();
        let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let stop_thread = stop.clone();
        let handle = std::thread::spawn(move || {
            use std::io::{Read, Write};
            while !stop_thread.load(std::sync::atomic::Ordering::Relaxed) {
                match listener.accept() {
                    Ok((mut stream, _)) => {
                        // Drain the request headers before replying; closing a
                        // socket with unread data sends RST on Windows, which
                        // libcurl reports as "Connection was aborted".
                        let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(2)));
                        let mut request = Vec::new();
                        let mut buf = [0u8; 2048];
                        while !request.windows(4).any(|w| w == b"\r\n\r\n")
                            && request.len() < 8192
                        {
                            match stream.read(&mut buf) {
                                Ok(0) | Err(_) => break,
                                Ok(n) => request.extend_from_slice(&buf[..n]),
                            }
                        }
                        let _ = stream.write_all(
                            b"HTTP/1.1 401 Unauthorized\r\nWWW-Authenticate: Basic realm=\"test\"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                        );
                        let _ = stream.flush();
                        let _ = stream.shutdown(std::net::Shutdown::Write);
                        let _ = stream.set_nonblocking(true);
                        let deadline = std::time::Instant::now() + std::time::Duration::from_millis(200);
                        let mut drain = [0u8; 256];
                        loop {
                            match stream.read(&mut drain) {
                                Ok(0) => break,
                                Ok(_) => {}
                                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                                    if std::time::Instant::now() >= deadline {
                                        break;
                                    }
                                    std::thread::sleep(std::time::Duration::from_millis(5));
                                }
                                Err(_) => break,
                            }
                        }
                    }
                    Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                        std::thread::sleep(std::time::Duration::from_millis(5));
                    }
                    Err(_) => break,
                }
            }
        });
        Self {
            addr,
            stop,
            handle: Some(handle),
        }
    }
}

impl Drop for UnauthorizedServer {
    fn drop(&mut self) {
        self.stop.store(true, std::sync::atomic::Ordering::Relaxed);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

#[tokio::test]
async fn https_auth_failures_are_classified_with_the_remote_host() {
    let server = UnauthorizedServer::start();
    let url = format!("http://{}/private.git", server.addr);
    let host_key = format!("http://{}", server.addr);

    let dir = repo();
    initial_commit(dir.path());
    cli(dir.path(), &["remote", "add", "origin", &url]);

    let fetch = git::action(dir.path(), Action::Fetch, &[], None)
        .await
        .unwrap_err();
    match fetch {
        SvnError::GitAuthRequired { url, message } => {
            assert_eq!(url, host_key);
            assert!(!message.is_empty());
        }
        other => panic!("expected GitAuthRequired, got {other:?}"),
    }

    let clone_dir = TempDir::new().unwrap();
    let clone = git::clone_repo(&url, &clone_dir.path().join("clone"))
        .await
        .unwrap_err();
    match clone {
        SvnError::GitAuthRequired { url, .. } => assert_eq!(url, host_key),
        other => panic!("expected GitAuthRequired, got {other:?}"),
    }
}
