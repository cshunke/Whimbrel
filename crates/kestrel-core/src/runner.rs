use crate::error::{Result, SvnError};
use crate::models::{Credentials, TranscriptEntry};
use chrono::Utc;
use std::collections::VecDeque;
use std::path::Path;
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};
use tokio::process::Command;
use uuid::Uuid;

const MAX_TRANSCRIPT_ENTRIES: usize = 200;

pub type CancelFlag = Arc<AtomicBool>;
pub type OutputCallback = Arc<dyn Fn(String) + Send + Sync>;

#[derive(Clone)]
pub struct SvnRunner {
    binary: Arc<RwLock<String>>,
    trust_server_cert: Arc<RwLock<bool>>,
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
            trust_server_cert: Arc::new(RwLock::new(true)),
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
        if let Ok(mut b) = self.binary.write() {
            *b = next;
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
        let trust_cert = self.trust_server_cert.read().map(|v| *v).unwrap_or(true);
        let mut cmd = Command::new(&binary);
        cmd.env("LC_ALL", "C.UTF-8");
        cmd.env("LANG", "C.UTF-8");

        if let Some(dir) = cwd {
            cmd.current_dir(dir);
        }

        let mut full_args: Vec<String> = args.iter().map(|s| s.to_string()).collect();
        let is_version_cmd = args.first().copied() == Some("--version");
        if !is_version_cmd {
            full_args.push("--non-interactive".into());
            if trust_cert {
                full_args.push(
                    "--trust-server-cert-failures=unknown-ca,cn-mismatch,expired,not-yet-valid,other"
                        .into(),
                );
            }
            if let Ok(ignores) = self.global_ignores.read() {
                if !ignores.is_empty() && args.first().copied() == Some("status") {
                    full_args.push("--config-option".into());
                    full_args.push(format!(
                        "config:miscellany:global-ignores={}",
                        ignores.join(" ")
                    ));
                }
            }
        }

        // Redacted version for the Transcript console
        let mut display_args = full_args.clone();

        if let Some(c) = creds {
            full_args.push("--no-auth-cache".into());
            full_args.push("--username".into());
            full_args.push(c.username.clone());
            full_args.push("--password".into());
            full_args.push(c.password.clone());

            display_args.push("--no-auth-cache".into());
            display_args.push("--username".into());
            display_args.push(c.username.clone());
            display_args.push("--password".into());
            display_args.push("********".into());
        }

        cmd.args(&full_args);
        (cmd, display_args)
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
        let started = Instant::now();
        let (mut cmd, display_args) = self.prepare_command(args, cwd, creds);
        let output = cmd.output().await.map_err(Self::spawn_error)?;

        let duration_ms = started.elapsed().as_millis() as u64;
        let exit_code = output.status.code();
        let ok = output.status.success();
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        let stdout_preview = if output.stdout.len() > 8192 {
            format!(
                "{}...\n[truncated {} bytes]",
                String::from_utf8_lossy(&output.stdout[..8192]),
                output.stdout.len()
            )
        } else {
            String::from_utf8_lossy(&output.stdout).to_string()
        };

        self.push_transcript(TranscriptEntry {
            id: Uuid::new_v4().to_string(),
            timestamp: Utc::now().to_rfc3339(),
            command: format!("svn {}", display_args.join(" ")),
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
        let started = Instant::now();
        let (mut cmd, display_args) = self.prepare_command(args, cwd, creds);
        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
        let mut child = cmd.spawn().map_err(Self::spawn_error)?;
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
            child.wait().await.ok()
        } else {
            Some(child.wait().await.map_err(Self::spawn_error)?)
        };
        let stderr = stderr_task.await.unwrap_or_default();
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
                &stdout_text[..cut],
                stdout_text.len()
            )
        } else {
            stdout_text.clone()
        };

        self.push_transcript(TranscriptEntry {
            id: Uuid::new_v4().to_string(),
            timestamp: Utc::now().to_rfc3339(),
            command: format!("svn {}", display_args.join(" ")),
            cwd: cwd.map(|p| p.display().to_string()),
            exit_code,
            duration_ms,
            stdout: stdout_preview,
            stderr: stderr.clone(),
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
    let lower = stderr.to_lowercase();
    if lower.contains("e170001")
        || lower.contains("e215004")
        || lower.contains("authentication failed")
        || lower.contains("no more credentials")
    {
        return SvnError::AuthRequired {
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
    for candidate in ["/opt/homebrew/bin/svn", "/usr/local/bin/svn", "/usr/bin/svn"] {
        if Path::new(candidate).exists() {
            return candidate.to_string();
        }
    }
    "svn".to_string()
}
