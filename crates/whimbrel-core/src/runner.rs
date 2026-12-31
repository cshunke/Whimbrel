use crate::error::{Result, SvnError};
use crate::models::{Credentials, TranscriptEntry};
use crate::redact::redact_url_credentials;
use jiff::Timestamp;
use std::collections::VecDeque;
use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use uuid::Uuid;

const MAX_TRANSCRIPT_ENTRIES: usize = 200;

pub type CancelFlag = Arc<AtomicBool>;
pub type OutputCallback = Arc<dyn Fn(String) + Send + Sync>;

#[derive(Clone)]
pub struct SvnRunner {
    binary: Arc<RwLock<String>>,
    trust_server_cert: Arc<RwLock<bool>>,
    password_from_stdin: Arc<RwLock<bool>>,
    global_ignores: Arc<RwLock<Vec<String>>>,
    transcript: Arc<Mutex<VecDeque<TranscriptEntry>>>,
}

impl Default for SvnRunner {
    fn default() -> Self {
        Self::new(None)
    }
}

impl SvnRunner {
    pub fn new(custom_binary: Option<String>) -> Self {
        let binary = custom_binary
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(detect_svn_binary);
        Self {
            binary: Arc::new(RwLock::new(binary)),
            trust_server_cert: Arc::new(RwLock::new(false)),
            // Seeded by configure(); avoids probing svn twice at startup.
            password_from_stdin: Arc::new(RwLock::new(true)),
            global_ignores: Arc::new(RwLock::new(Vec::new())),
            transcript: Arc::new(Mutex::new(VecDeque::with_capacity(MAX_TRANSCRIPT_ENTRIES))),
        }
    }

    pub fn configure(
        &self,
        custom_binary: Option<String>,
        trust_server_cert: bool,
        global_ignores: Vec<String>,
    ) {
        let next = custom_binary
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(detect_svn_binary);
        let supports_stdin = svn_supports_password_stdin(&next);
        if let Ok(mut b) = self.binary.write() {
            *b = next;
        }
        if let Ok(mut p) = self.password_from_stdin.write() {
            *p = supports_stdin;
        }
        if let Ok(mut t) = self.trust_server_cert.write() {
            *t = trust_server_cert;
        }
        if let Ok(mut g) = self.global_ignores.write() {
            *g = global_ignores
                .into_iter()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect();
        }
    }

    pub fn binary(&self) -> String {
        self.binary
            .read()
            .map(|b| b.clone())
            .unwrap_or_else(|_| "svn".into())
    }

    pub fn transcript(&self) -> Vec<TranscriptEntry> {
        self.transcript
            .lock()
            .map(|q| q.iter().cloned().collect())
            .unwrap_or_default()
    }

    pub fn clear_transcript(&self) {
        if let Ok(mut q) = self.transcript.lock() {
            q.clear();
        }
    }

    pub fn record_transcript(&self, entry: TranscriptEntry) {
        self.push_transcript(entry);
    }

    fn push_transcript(&self, entry: TranscriptEntry) {
        if let Ok(mut q) = self.transcript.lock() {
            if q.len() >= MAX_TRANSCRIPT_ENTRIES {
                q.pop_front();
            }
            q.push_back(entry);
        }
    }

    fn prepare_command(
        &self,
        args: &[&str],
        cwd: Option<&Path>,
        creds: Option<&Credentials>,
    ) -> (Command, Vec<String>) {
        let binary = self.binary();
        let trust_cert = self.trust_server_cert.read().map(|v| *v).unwrap_or(false);
        let mut cmd = Command::new(&binary);
        crate::process::hide_console_tokio(&mut cmd);
        cmd.env("LC_ALL", "C.UTF-8");
        cmd.env("LANG", "C.UTF-8");

        if let Some(dir) = cwd {
            cmd.current_dir(dir);
        }

        let is_version_cmd = args.first().copied() == Some("--version");
        let mut global_args: Vec<String> = Vec::new();
        if !is_version_cmd {
            global_args.push("--non-interactive".into());
            if trust_cert {
                global_args.push(
                    "--trust-server-cert-failures=unknown-ca,cn-mismatch,expired,not-yet-valid,other"
                        .into(),
                );
            }
            if let Ok(ignores) = self.global_ignores.read() {
                if !ignores.is_empty() && args.first().copied() == Some("status") {
                    global_args.push("--config-option".into());
                    global_args.push(format!(
                        "config:miscellany:global-ignores={}",
                        ignores.join(" ")
                    ));
                }
            }
        }

        if let Some(c) = creds {
            global_args.push("--no-auth-cache".into());
            global_args.push("--username".into());
            global_args.push(c.username.clone());
            // Keep secrets out of argv/ps; SVN 1.10+ reads the password from stdin.
            if self.supports_password_stdin() {
                global_args.push("--password-from-stdin".into());
            }
        }

        // SVN global options must precede `--`; otherwise everything after `--` is a target path.
        let split_at = args
            .iter()
            .position(|arg| *arg == "--")
            .unwrap_or(args.len());
        let mut full_args: Vec<String> = Vec::with_capacity(args.len() + global_args.len());
        full_args.extend(args[..split_at].iter().map(|s| s.to_string()));
        full_args.extend(global_args);
        full_args.extend(args[split_at..].iter().map(|s| s.to_string()));

        let display_args = full_args.clone();

        cmd.args(&full_args);
        cmd.stdin(Stdio::null()).kill_on_drop(true);
        (cmd, display_args)
    }

    fn supports_password_stdin(&self) -> bool {
        self.password_from_stdin.read().map(|v| *v).unwrap_or(true)
    }

    fn ensure_credentials_supported(&self, creds: Option<&Credentials>) -> Result<()> {
        if creds.is_some() && !self.supports_password_stdin() {
            return Err(SvnError::SvnTooOld);
        }
        Ok(())
    }

    fn spawn_error(err: std::io::Error) -> SvnError {
        if err.kind() == std::io::ErrorKind::NotFound {
            SvnError::BinaryNotFound
        } else {
            SvnError::Io(err)
        }
    }

    pub async fn run_bytes(
        &self,
        args: &[&str],
        cwd: Option<&Path>,
        creds: Option<&Credentials>,
        url_hint: Option<&str>,
    ) -> Result<Vec<u8>> {
        self.ensure_credentials_supported(creds)?;
        let started = Instant::now();
        let (mut cmd, display_args) = self.prepare_command(args, cwd, creds);
        let output = if let Some(c) = creds {
            cmd.stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
            let mut child = cmd.spawn().map_err(Self::spawn_error)?;
            if let Some(mut stdin) = child.stdin.take() {
                let mut secret = c.password.as_bytes().to_vec();
                secret.push(b'\n');
                let _ = stdin.write_all(&secret).await;
                drop(stdin);
            }
            child.wait_with_output().await.map_err(Self::spawn_error)?
        } else {
            cmd.output().await.map_err(Self::spawn_error)?
        };

        let duration_ms = started.elapsed().as_millis() as u64;
        let exit_code = output.status.code();
        let ok = output.status.success();
        let stderr = redact_url_credentials(&String::from_utf8_lossy(&output.stderr));
        let stdout_preview = if output.stdout.len() > 8192 {
            format!(
                "{}...\n[truncated {} bytes]",
                redact_url_credentials(&String::from_utf8_lossy(&output.stdout[..8192])),
                output.stdout.len()
            )
        } else {
            redact_url_credentials(&String::from_utf8_lossy(&output.stdout))
        };

        self.push_transcript(TranscriptEntry {
            id: Uuid::new_v4().to_string(),
            timestamp: Timestamp::now().to_string(),
            command: format!("svn {}", redact_url_credentials(&display_args.join(" "))),
            cwd: cwd.map(|p| p.display().to_string()),
            exit_code,
            duration_ms,
            stdout: stdout_preview,
            stderr: stderr.clone(),
            ok,
        });

        if !ok {
            return Err(classify_stderr(exit_code, stderr, cwd, url_hint));
        }

        Ok(output.stdout)
    }

    pub async fn run_text(
        &self,
        args: &[&str],
        cwd: Option<&Path>,
        creds: Option<&Credentials>,
        url_hint: Option<&str>,
    ) -> Result<String> {
        let bytes = self.run_bytes(args, cwd, creds, url_hint).await?;
        Ok(String::from_utf8_lossy(&bytes).to_string())
    }

    /// Runs `svnversion` next to the configured `svn` binary for working copy health,
    /// recording it in the transcript like any other VCS invocation.
    pub async fn run_svnversion(&self, wc_path: &Path) -> Option<String> {
        let started = Instant::now();
        let exe = format!("svnversion{}", std::env::consts::EXE_SUFFIX);
        let sibling = Path::new(&self.binary()).with_file_name(&exe);
        let binary = if sibling.exists() {
            sibling
        } else {
            std::path::PathBuf::from(&exe)
        };
        let mut cmd = Command::new(&binary);
        crate::process::hide_console_tokio(&mut cmd);
        let output = cmd
            .arg(wc_path)
            .env("LC_ALL", "C")
            .env("LANG", "C")
            .stdin(Stdio::null())
            .kill_on_drop(true)
            .output()
            .await;
        let duration_ms = started.elapsed().as_millis() as u64;
        let (exit_code, ok, stdout, stderr) = match &output {
            Ok(o) => (
                o.status.code(),
                o.status.success(),
                String::from_utf8_lossy(&o.stdout).to_string(),
                String::from_utf8_lossy(&o.stderr).to_string(),
            ),
            Err(e) => (None, false, String::new(), e.to_string()),
        };
        self.push_transcript(TranscriptEntry {
            id: Uuid::new_v4().to_string(),
            timestamp: Timestamp::now().to_string(),
            command: redact_url_credentials(&format!("{} {}", binary.display(), wc_path.display())),
            cwd: None,
            exit_code,
            duration_ms,
            stdout: redact_url_credentials(&stdout),
            stderr: redact_url_credentials(&stderr),
            ok,
        });
        ok.then(|| stdout.trim().to_string())
    }

    /// Runs a command while streaming stdout lines to `on_output` and honoring `cancel`.
    pub async fn run_text_streaming(
        &self,
        args: &[&str],
        cwd: Option<&Path>,
        creds: Option<&Credentials>,
        url_hint: Option<&str>,
        cancel: Option<CancelFlag>,
        on_output: Option<OutputCallback>,
    ) -> Result<String> {
        if cancel.is_none() && on_output.is_none() {
            return self.run_text(args, cwd, creds, url_hint).await;
        }
        self.ensure_credentials_supported(creds)?;
        let started = Instant::now();
        let (mut cmd, display_args) = self.prepare_command(args, cwd, creds);
        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
        if creds.is_some() {
            cmd.stdin(Stdio::piped());
        }
        let mut child = cmd.spawn().map_err(Self::spawn_error)?;
        if let Some(c) = creds {
            if let Some(mut stdin) = child.stdin.take() {
                let mut secret = c.password.as_bytes().to_vec();
                secret.push(b'\n');
                let _ = stdin.write_all(&secret).await;
                drop(stdin);
            }
        }
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| SvnError::Io(std::io::Error::other("missing stdout")))?;
        let mut stderr_pipe = child
            .stderr
            .take()
            .ok_or_else(|| SvnError::Io(std::io::Error::other("missing stderr")))?;

        let stderr_task = tokio::spawn(async move {
            let mut buf = String::new();
            let _ = stderr_pipe.read_to_string(&mut buf).await;
            buf
        });

        let mut reader = BufReader::new(stdout).lines();
        let mut lines: Vec<String> = Vec::new();
        let cancelled;
        loop {
            if cancel
                .as_ref()
                .map(|c| c.load(Ordering::Relaxed))
                .unwrap_or(false)
            {
                cancelled = true;
                break;
            }
            let next = tokio::time::timeout(Duration::from_millis(120), reader.next_line()).await;
            match next {
                Ok(Ok(Some(line))) => {
                    if let Some(cb) = &on_output {
                        cb(line.clone());
                    }
                    lines.push(line);
                }
                Ok(Ok(None)) => {
                    cancelled = false;
                    break;
                }
                Ok(Err(e)) => {
                    let _ = child.kill().await;
                    return Err(SvnError::Io(e));
                }
                Err(_) => continue,
            }
        }

        let status = if cancelled {
            let _ = child.kill().await;
            let _ = tokio::time::timeout(Duration::from_millis(800), child.wait()).await;
            None
        } else {
            Some(child.wait().await.map_err(Self::spawn_error)?)
        };
        // If a killed child left grandchildren holding stderr, don't hang forever.
        let mut stderr_task = stderr_task;
        let stderr = match tokio::time::timeout(Duration::from_millis(1200), &mut stderr_task).await {
            Ok(Ok(buf)) => buf,
            _ => {
                stderr_task.abort();
                String::new()
            }
        };
        let duration_ms = started.elapsed().as_millis() as u64;
        let stdout_text = lines.join("\n");
        let exit_code = status.and_then(|s| s.code());
        let ok = !cancelled && status.map(|s| s.success()).unwrap_or(false);

        let stdout_preview = if stdout_text.len() > 8192 {
            let mut cut = 8192;
            while cut > 0 && !stdout_text.is_char_boundary(cut) {
                cut -= 1;
            }
            format!(
                "{}...\n[truncated {} bytes]",
                redact_url_credentials(&stdout_text[..cut]),
                stdout_text.len()
            )
        } else {
            redact_url_credentials(&stdout_text)
        };

        self.push_transcript(TranscriptEntry {
            id: Uuid::new_v4().to_string(),
            timestamp: Timestamp::now().to_string(),
            command: format!("svn {}", redact_url_credentials(&display_args.join(" "))),
            cwd: cwd.map(|p| p.display().to_string()),
            exit_code,
            duration_ms,
            stdout: stdout_preview,
            stderr: redact_url_credentials(&stderr),
            ok,
        });

        if cancelled {
            return Err(SvnError::Cancelled);
        }
        if !ok {
            return Err(classify_stderr(exit_code, stderr, cwd, url_hint));
        }
        Ok(stdout_text)
    }
}

fn classify_stderr(
    code: Option<i32>,
    stderr: String,
    cwd: Option<&Path>,
    url_hint: Option<&str>,
) -> SvnError {
    let stderr = redact_url_credentials(&stderr);
    let lower = stderr.to_lowercase();
    if lower.contains("e170001")
        || lower.contains("e215004")
        || lower.contains("authentication failed")
        || lower.contains("no more credentials")
    {
        return SvnError::AuthRequired {
            // Keep the raw URL so UI credential matching and keychain lookup use the same key;
            // the human-readable message below stays redacted.
            url: url_hint.unwrap_or_default().to_string(),
            message: stderr.trim().to_string(),
        };
    }
    if lower.contains("e155007") || lower.contains("is not a working copy") {
        return SvnError::NotWorkingCopy {
            path: cwd.map(|p| p.display().to_string()).unwrap_or_default(),
        };
    }
    if lower.contains("e155004") || lower.contains("run 'svn cleanup'") {
        return SvnError::WorkingCopyLocked {
            message: stderr.trim().to_string(),
        };
    }
    SvnError::CommandFailed {
        code,
        stderr: stderr.trim().to_string(),
    }
}

fn detect_svn_binary() -> String {
    crate::binary::resolve_binary("svn")
}

/// `--password-from-stdin` was added in SVN 1.10. Probe once per binary/config update.
fn svn_supports_password_stdin(binary: &str) -> bool {
    let mut cmd = std::process::Command::new(binary);
    crate::process::hide_console_std(&mut cmd);
    let out = cmd
        .args(["--version", "--quiet"])
        .stdin(Stdio::null())
        .output();
    let Ok(out) = out else { return true };
    if !out.status.success() {
        return true;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let first = text.lines().next().unwrap_or("").trim();
    let mut parts = first
        .split(|c: char| !c.is_ascii_digit())
        .filter(|s| !s.is_empty());
    let Some(major) = parts.next().and_then(|s| s.parse::<u32>().ok()) else {
        return true;
    };
    let minor = parts.next().and_then(|s| s.parse::<u32>().ok()).unwrap_or(0);
    major > 1 || (major == 1 && minor >= 10)
}


#[cfg(all(test, unix))]
mod tests {
    use super::*;

    #[test]
    fn auth_required_keeps_url_but_redacts_message() {
        let raw = "https://alice:pass123@svn.example/repo";
        let err = classify_stderr(
            Some(1),
            "svn: E170001: Authentication failed for https://alice:pass123@svn.example/repo".into(),
            None,
            Some(raw),
        );
        match err {
            SvnError::AuthRequired { url, message } => {
                assert_eq!(url, raw);
                assert!(!message.contains("pass123"));
                assert!(message.contains("***@svn.example"));
            }
            other => panic!("unexpected error: {other}"),
        }
    }

    #[test]
    fn detects_password_from_stdin_support_from_svn_version() {
        let dir = tempfile::tempdir().unwrap();
        for (version, expected) in [("1.9.7", false), ("1.10.0", true), ("1.14.5", true)] {
            let script = dir.path().join(format!("svn-{version}"));
            std::fs::write(&script, format!("#!/bin/sh\necho {version}\n")).unwrap();
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
            let runner = SvnRunner::new(None);
            runner.configure(Some(script.to_string_lossy().into_owned()), false, Vec::new());
            assert_eq!(runner.supports_password_stdin(), expected, "svn {version}");
            if !expected {
                let creds = Credentials {
                    username: "alice".into(),
                    password: "pw".into(),
                };
                assert!(matches!(
                    runner.ensure_credentials_supported(Some(&creds)),
                    Err(SvnError::SvnTooOld)
                ));
            }
        }
    }
}
