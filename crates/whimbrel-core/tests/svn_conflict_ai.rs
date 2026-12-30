use whimbrel_core::models::AiSettings;
use whimbrel_core::{ai, SvnOps, SvnRunner};
use std::collections::VecDeque;
use std::io::{Read, Write};
use std::path::Path;
use std::process::Command as StdCommand;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tempfile::TempDir;

struct FakeAiServer {
    addr: std::net::SocketAddr,
    requests: Arc<Mutex<Vec<String>>>,
    replies: Arc<Mutex<VecDeque<String>>>,
    stop: Arc<AtomicBool>,
    handle: Option<std::thread::JoinHandle<()>>,
}

impl FakeAiServer {
    fn start() -> Self {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let addr = listener.local_addr().unwrap();
        let requests = Arc::new(Mutex::new(Vec::new()));
        let requests_thread = requests.clone();
        let replies = Arc::new(Mutex::new(VecDeque::new()));
        let replies_thread = replies.clone();
        let stop = Arc::new(AtomicBool::new(false));
        let stop_thread = stop.clone();
        let handle = std::thread::spawn(move || {
            while !stop_thread.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((mut stream, _)) => {
                        let _ = stream.set_nonblocking(false);
                        let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(2)));
                        let mut buf = Vec::new();
                        let mut tmp = [0u8; 4096];
                        let header_end = loop {
                            match stream.read(&mut tmp) {
                                Ok(0) | Err(_) => break None,
                                Ok(n) => {
                                    buf.extend_from_slice(&tmp[..n]);
                                    if let Some(pos) =
                                        buf.windows(4).position(|w| w == b"\r\n\r\n")
                                    {
                                        break Some(pos + 4);
                                    }
                                }
                            }
                        };
                        if let Some(pos) = header_end {
                            let headers = String::from_utf8_lossy(&buf[..pos]).to_string();
                            let content_length = headers
                                .lines()
                                .find_map(|line| {
                                    let lower = line.to_lowercase();
                                    lower
                                        .strip_prefix("content-length:")
                                        .and_then(|v| v.trim().parse::<usize>().ok())
                                })
                                .unwrap_or(0);
                            while buf.len() < pos + content_length {
                                match stream.read(&mut tmp) {
                                    Ok(0) | Err(_) => break,
                                    Ok(n) => buf.extend_from_slice(&tmp[..n]),
                                }
                            }
                            let body = String::from_utf8_lossy(&buf[pos..pos + content_length])
                                .to_string();
                            requests_thread.lock().unwrap().push(body);
                            let reply = replies_thread
                                .lock()
                                .unwrap()
                                .pop_front()
                                .unwrap_or_else(|| "ok".into());
                            let content = serde_json::to_string(&reply).unwrap();
                            let body = format!(
                                "{{\"choices\":[{{\"message\":{{\"content\":{content}}}}}]}}"
                            );
                            let response = format!(
                                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                                body.len(),
                                body
                            );
                            let _ = stream.write_all(response.as_bytes());
                            let _ = stream.flush();
                            let _ = stream.shutdown(std::net::Shutdown::Write);
                            // Drain until the client closes so Windows does not emit RST for unread data.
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
            requests,
            replies,
            stop,
            handle: Some(handle),
        }
    }

    fn push_reply(&self, reply: &str) {
        self.replies.lock().unwrap().push_back(reply.to_string());
    }

    fn settings(&self) -> AiSettings {
        AiSettings {
            endpoint: format!("http://{}/v1", self.addr),
            model: "test-model".into(),
            ..Default::default()
        }
    }

    fn request_bodies(&self) -> Vec<String> {
        self.requests.lock().unwrap().clone()
    }
}

impl Drop for FakeAiServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

fn svn(args: &[&str], cwd: &Path) -> String {
    let out = StdCommand::new("svn")
        .arg("--non-interactive")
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

fn conflict_fixture() -> Option<(TempDir, std::path::PathBuf)> {
    if StdCommand::new("svnadmin").arg("--version").output().is_err()
        || StdCommand::new("svn")
        .arg("--non-interactive").arg("--version").output().is_err()
    {
        return None;
    }
    let tmp = TempDir::new().unwrap();
    let repo_dir = tmp.path().join("repo");
    let wc1 = tmp.path().join("wc1");
    let wc2 = tmp.path().join("wc2");
    assert!(StdCommand::new("svnadmin")
        .args(["create", repo_dir.to_str().unwrap()])
        .status()
        .unwrap()
        .success());
    let repo_url = reqwest::Url::from_file_path(&repo_dir).unwrap().to_string();

    svn(&["checkout", "-q", "--", &repo_url, wc1.to_str().unwrap()], tmp.path());
    std::fs::write(wc1.join("f.txt"), "line 1\nshared\nline 3\n").unwrap();
    svn(&["add", "-q", "f.txt"], &wc1);
    svn(&["commit", "-q", "-m", "base"], &wc1);

    svn(&["checkout", "-q", "--", &repo_url, wc2.to_str().unwrap()], tmp.path());
    std::fs::write(wc2.join("f.txt"), "line 1\nTHEIRS\nline 3\n").unwrap();
    svn(&["commit", "-q", "-m", "theirs"], &wc2);

    std::fs::write(wc1.join("f.txt"), "line 1\nMINE\nline 3\n").unwrap();
    let update = StdCommand::new("svn")
        .arg("--non-interactive")
        .args(["update"])
        .current_dir(&wc1)
        .output()
        .unwrap();
    assert!(
        String::from_utf8_lossy(&update.stdout).contains("C")
            || String::from_utf8_lossy(&update.stderr).contains("conflict")
            || wc1.join("f.txt.mine").is_file(),
        "svn update should create a conflict: {} {}",
        String::from_utf8_lossy(&update.stdout),
        String::from_utf8_lossy(&update.stderr)
    );
    assert!(wc1.join("f.txt.mine").is_file());
    assert!(wc1.join("f.txt.r1").is_file());
    assert!(wc1.join("f.txt.r2").is_file());
    Some((tmp, wc1))
}

#[tokio::test]
async fn svn_conflict_ai_merge_end_to_end_with_artifacts_and_apply() {
    let Some((_tmp, wc)) = conflict_fixture() else {
        return;
    };
    let server = FakeAiServer::start();
    server.push_reply("```text\nline 1\nMERGED\nline 3\n```");
    let settings = server.settings();

    let merged = ai::merge_svn_conflict(&settings, None, None, &wc, "f.txt", "en-US")
        .await
        .unwrap();
    assert_eq!(merged, "line 1\nMERGED\nline 3\n");

    let bodies = server.request_bodies();
    assert_eq!(bodies.len(), 1);
    let body: serde_json::Value = serde_json::from_str(&bodies[0]).unwrap();
    let system = body["messages"][0]["content"].as_str().unwrap();
    let user = body["messages"][1]["content"].as_str().unwrap();
    assert!(system.contains("Return ONLY the complete, cleanly merged file content"));
    assert!(system.contains("ZERO conflict markers"));
    assert!(system.contains("<<<<<<<"));
    assert!(
        !system.to_lowercase().contains("conclusion first"),
        "format-only merge prompt must not carry the prose output contract: {system}"
    );
    assert!(user.contains("f.txt"));
    assert!(user.contains("=== MINE"));
    assert!(user.contains("MINE"));
    assert!(user.contains("=== BASE"));
    assert!(user.contains("shared"));
    assert!(user.contains("=== THEIRS"));
    assert!(user.contains("THEIRS"));
    assert!(user.contains("=== WORKING"));
    assert!(user.contains("<<<<<<< .mine"));

    let runner = SvnRunner::default();
    let ops = SvnOps::new(&runner);
    let status = ops.status(&wc, false, None).await.unwrap();
    assert!(status
        .iter()
        .any(|entry| entry.path == "f.txt" && entry.item_status == "conflicted"));

    ops.apply_conflict_merge(&wc, "f.txt", &merged).await.unwrap();
    assert_eq!(
        std::fs::read_to_string(wc.join("f.txt")).unwrap(),
        "line 1\nMERGED\nline 3\n"
    );
    assert_eq!(
        ops.read_working_file_text(&wc, "f.txt").await.unwrap(),
        "line 1\nMERGED\nline 3\n"
    );
    let status = ops.status(&wc, false, None).await.unwrap();
    assert!(
        !status.iter().any(|entry| entry.item_status == "conflicted"),
        "status still shows a conflict: {:?}",
        status
    );
}

#[tokio::test]
async fn svn_conflict_ai_merge_rejects_markers_empty_oversized_and_missing() {
    let Some((_tmp, wc)) = conflict_fixture() else {
        return;
    };
    let server = FakeAiServer::start();
    let settings = server.settings();
    let original = std::fs::read(wc.join("f.txt")).unwrap();

    server.push_reply("line 1\n<<<<<<< .mine\nMINE\n=======\nTHEIRS\n>>>>>>> .r2\nline 3\n");
    let err = ai::merge_svn_conflict(&settings, None, None, &wc, "f.txt", "en-US")
        .await
        .unwrap_err();
    assert!(
        err.to_string().to_lowercase().contains("conflict marker"),
        "unexpected error: {err}"
    );
    assert_eq!(std::fs::read(wc.join("f.txt")).unwrap(), original);

    server.push_reply("   ");
    let err = ai::merge_svn_conflict(&settings, None, None, &wc, "f.txt", "en-US")
        .await
        .unwrap_err();
    assert!(
        err.to_string().to_lowercase().contains("empty"),
        "unexpected error: {err}"
    );
    assert_eq!(std::fs::read(wc.join("f.txt")).unwrap(), original);

    let runner = SvnRunner::default();
    let ops = SvnOps::new(&runner);
    assert!(ops
        .apply_conflict_merge(&wc, "f.txt", "<<<<<<< .mine\nbroken\n>>>>>>> .r2")
        .await
        .is_err());
    assert!(ops.apply_conflict_merge(&wc, "f.txt", "   ").await.is_err());
    assert_eq!(std::fs::read(wc.join("f.txt")).unwrap(), original);

    let missing = ai::merge_svn_conflict(&settings, None, None, &wc, "missing.txt", "en-US")
        .await
        .unwrap_err();
    assert!(
        missing.to_string().to_lowercase().contains("missing"),
        "unexpected error: {missing}"
    );

    let huge = format!("{}\n{}", String::from_utf8(original.clone()).unwrap(), "x".repeat(40_000));
    std::fs::write(wc.join("f.txt"), &huge).unwrap();
    let requests_before = server.request_bodies().len();
    let err = ai::merge_svn_conflict(&settings, None, None, &wc, "f.txt", "en-US")
        .await
        .unwrap_err();
    assert!(
        err.to_string().to_lowercase().contains("too large"),
        "unexpected error: {err}"
    );
    assert_eq!(server.request_bodies().len(), requests_before);
    assert_eq!(
        std::fs::read_to_string(wc.join("f.txt")).unwrap(),
        huge,
        "oversized conflict must not be written"
    );
}

#[tokio::test]
async fn svn_conflict_ai_apply_preserves_crlf_line_endings() {
    let Some((_tmp, wc)) = conflict_fixture() else {
        return;
    };
    let working = std::fs::read_to_string(wc.join("f.txt")).unwrap();
    std::fs::write(wc.join("f.txt"), working.replace('\n', "\r\n")).unwrap();

    let runner = SvnRunner::default();
    let ops = SvnOps::new(&runner);
    ops.apply_conflict_merge(&wc, "f.txt", "line 1\nMERGED\nline 3\n")
        .await
        .unwrap();
    let bytes = std::fs::read(wc.join("f.txt")).unwrap();
    assert_eq!(
        String::from_utf8(bytes).unwrap(),
        "line 1\r\nMERGED\r\nline 3\r\n"
    );
    let status = ops.status(&wc, false, None).await.unwrap();
    assert!(!status.iter().any(|entry| entry.item_status == "conflicted"));
}
