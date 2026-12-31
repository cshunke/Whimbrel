use crate::runner::CancelFlag;
use crate::{redact::redact_url_credentials, Result, SvnError, TranscriptEntry};
use jiff::Timestamp;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::{Output, Stdio};
use std::sync::{Arc, OnceLock, RwLock};
use std::time::{Duration, Instant};
use tokio::io::AsyncReadExt;
use tokio::process::Command;
use uuid::Uuid;

pub mod auth;
mod action;
mod clone;
pub mod conflict;
mod diff;
pub mod extras;
pub mod hunk;
mod management;
mod query;
mod rebase;
pub mod oauth;
pub use diff::{commit_files, commit_patch, diff, staged_patch, working_patch, DiffSource};
pub use extras::{manage_remote, manage_tag, manage_worktree, remotes, worktrees, Remote, Worktree};
pub use management::{
    manage, refs, stash_diff, ManageAction, RebaseCommit, RebaseTodoItem, Refs, Stash,
};
pub use rebase::{interactive_rebase, rebase_plan};
pub use auth::run_askpass_if_requested;
pub use clone::{clone_repo, clone_repo_streaming};
pub use query::{blame, branches, history, history_for_ref, history_query, status};
pub use action::action;

fn output_message(out: &Output) -> String {
    [
        redact_url_credentials(&String::from_utf8_lossy(&out.stdout)),
        redact_url_credentials(&String::from_utf8_lossy(&out.stderr)),
    ]
    .iter()
    .map(|s| s.trim())
    .filter(|s| !s.is_empty())
    .collect::<Vec<_>>()
    .join("\n")
}

pub type TranscriptSink = Arc<dyn Fn(TranscriptEntry) + Send + Sync>;

#[derive(Debug, Clone)]
struct GitRuntimeConfig {
    binary: String,
    pull_mode: String,
    auto_prune: bool,
    sign_commits: bool,
    signing_format: String,
    signing_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitGlobalConfig {
    pub user_name: String,
    pub user_email: String,
}

fn detect_git_binary() -> String {
    crate::binary::resolve_binary("git")
}

fn runtime_config() -> &'static RwLock<GitRuntimeConfig> {
    static CONFIG: OnceLock<RwLock<GitRuntimeConfig>> = OnceLock::new();
    CONFIG.get_or_init(|| {
        RwLock::new(GitRuntimeConfig {
            binary: detect_git_binary(),
            pull_mode: "ff-only".into(),
            auto_prune: false,
            sign_commits: false,
            signing_format: "gpg".into(),
            signing_key: String::new(),
        })
    })
}

fn transcript_sink() -> &'static RwLock<Option<TranscriptSink>> {
    static SINK: OnceLock<RwLock<Option<TranscriptSink>>> = OnceLock::new();
    SINK.get_or_init(|| RwLock::new(None))
}

pub fn set_transcript_sink(sink: TranscriptSink) {
    if let Ok(mut guard) = transcript_sink().write() {
        *guard = Some(sink);
    }
}

pub fn configure(custom_binary: Option<String>, pull_mode: String, auto_prune: bool) {
    let binary = custom_binary
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(detect_git_binary);
    let mode = match pull_mode.as_str() {
        "merge" | "rebase" => pull_mode,
        _ => "ff-only".into(),
    };
    if let Ok(mut cfg) = runtime_config().write() {
        cfg.binary = binary;
        cfg.pull_mode = mode;
        cfg.auto_prune = auto_prune;
    }
}

pub fn configure_signing(enabled: bool, format: String, key: Option<String>) {
    if let Ok(mut cfg) = runtime_config().write() {
        cfg.sign_commits = enabled;
        cfg.signing_format = match format.as_str() {
            "ssh" => "ssh".into(),
            _ => "gpg".into(),
        };
        cfg.signing_key = key.unwrap_or_default().trim().to_string();
    }
}

pub fn binary() -> String {
    runtime_config()
        .read()
        .map(|c| c.binary.clone())
        .unwrap_or_else(|_| "git".into())
}

pub async fn version() -> Result<String> {
    let out = checked(command().args(["--version"]).output().await?)?;
    let text = String::from_utf8_lossy(&out.stdout);
    let trimmed = text.trim();
    Ok(trimmed
        .strip_prefix("git version ")
        .unwrap_or(trimmed)
        .to_string())
}

pub async fn read_global_config() -> Result<GitGlobalConfig> {
    let read_key = |key: &'static str| async move {
        let out = command()
            .args(["config", "--global", "--get", key])
            .output()
            .await?;
        if out.status.success() {
            Ok::<String, SvnError>(String::from_utf8_lossy(&out.stdout).trim().to_string())
        } else if out.status.code() == Some(1) {
            // Exit code 1 means the key is not set; other failures are real errors.
            Ok::<String, SvnError>(String::new())
        } else {
            checked(out)?;
            Ok(String::new())
        }
    };
    let (user_name, user_email) = tokio::try_join!(read_key("user.name"), read_key("user.email"))?;
    Ok(GitGlobalConfig {
        user_name,
        user_email,
    })
}

pub async fn write_global_config(user_name: &str, user_email: &str) -> Result<GitGlobalConfig> {
    for (key, val) in [("user.name", user_name.trim()), ("user.email", user_email.trim())] {
        let out = if val.is_empty() {
            command()
                .args(["config", "--global", "--unset-all", key])
                .output()
                .await?
        } else {
            command()
                .args(["config", "--global", key, val])
                .output()
                .await?
        };
        // Exit code 5 on --unset-all means the key didn't exist — treat as ok.
        if !out.status.success() && !(val.is_empty() && out.status.code() == Some(5)) {
            checked(out)?;
        }
    }
    read_global_config().await
}

fn clip_transcript(text: &str, max: usize) -> String {
    if text.len() <= max {
        return text.to_string();
    }
    let mut end = max;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}…\n[truncated]", &text[..end])
}

fn emit_transcript(args: &[&str], cwd: Option<&Path>, out: &Output, duration_ms: u64) {
    let sink = transcript_sink()
        .read()
        .ok()
        .and_then(|g| g.clone());
    let Some(sink) = sink else {
        return;
    };
    let cmd_str = format!(
        "git {}",
        args.iter()
            .map(|a| {
                if a.contains(' ') || a.contains('\n') || a.is_empty() {
                    format!("{a:?}")
                } else {
                    (*a).to_string()
                }
            })
            .collect::<Vec<_>>()
            .join(" ")
    );
    let cmd_str = redact_url_credentials(&cmd_str);
    let stdout = redact_url_credentials(&clip_transcript(
        String::from_utf8_lossy(&out.stdout).trim(),
        4000,
    ));
    let stderr = redact_url_credentials(&clip_transcript(
        String::from_utf8_lossy(&out.stderr).trim(),
        4000,
    ));
    sink(TranscriptEntry {
        id: Uuid::new_v4().to_string(),
        timestamp: Timestamp::now().to_string(),
        command: cmd_str,
        cwd: cwd.map(|p| p.display().to_string()),
        exit_code: out.status.code(),
        stdout,
        stderr,
        duration_ms,
        ok: out.status.success(),
    });
}

pub(crate) async fn default_remote(path: &Path) -> Result<Option<String>> {
    let out = run(path, &["remote"]).await?;
    let remotes: Vec<String> = utf8(&out.stdout)?
        .lines()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if remotes.iter().any(|r| r == "origin") {
        Ok(Some("origin".into()))
    } else {
        Ok(remotes.into_iter().next())
    }
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub branch: Option<String>,
    pub head: Option<String>,
    pub ahead: usize,
    pub behind: usize,
    pub upstream: Option<String>,
    pub files: Vec<FileStatus>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileStatus {
    pub path: String,
    pub previous_path: Option<String>,
    pub index: String,
    pub worktree: String,
    pub conflicted: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Commit {
    pub id: String,
    pub parents: Vec<String>,
    pub refs: String,
    pub subject: String,
    pub body: String,
    pub author: String,
    pub date: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlameLine {
    pub line: usize,
    pub commit: String,
    pub author: String,
    pub text: String,
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    Stage,
    Unstage,
    Discard,
    Commit,
    Amend,
    Fetch,
    Pull,
    Push,
    Switch,
    CreateBranch,
}

fn askpass_helper() -> &'static RwLock<Option<PathBuf>> {
    static HELPER: OnceLock<RwLock<Option<PathBuf>>> = OnceLock::new();
    HELPER.get_or_init(|| RwLock::new(None))
}

/// Configure Whimbrel itself as the non-interactive askpass program for git.
/// Called once by the Tauri shell with the current executable; library tests and
/// tools that do not call this keep `GIT_ASKPASS=false`.
pub fn set_askpass_helper(path: Option<PathBuf>) {
    if let Ok(mut guard) = askpass_helper().write() {
        *guard = path;
    }
}

fn command() -> Command {
    let mut cmd = Command::new(binary());
    crate::process::hide_console_tokio(&mut cmd);
    if let Ok(cfg) = runtime_config().read() {
        if cfg.sign_commits {
            cmd.arg("-c").arg("commit.gpgsign=true");
            if cfg.signing_format == "ssh" {
                cmd.arg("-c").arg("gpg.format=ssh");
            }
            if !cfg.signing_key.is_empty() {
                cmd.arg("-c")
                    .arg(format!("user.signingkey={}", cfg.signing_key));
            }
        }
    }
    cmd.arg("--literal-pathspecs")
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .env_remove("GIT_COMMON_DIR")
        .env("LC_ALL", "C")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_ASKPASS", "false")
        .env("SSH_ASKPASS", "false")
        .env("SSH_ASKPASS_REQUIRE", "force")
        .env("GCM_INTERACTIVE", "never")
        .env("GIT_EDITOR", "true")
        .env("GIT_MERGE_AUTOEDIT", "no")
        .stdin(Stdio::null())
        .kill_on_drop(true);
    if let Some(helper) = askpass_helper().read().ok().and_then(|guard| guard.clone()) {
        cmd.env("GIT_ASKPASS", helper)
            .env(auth::ASKPASS_ENV, "1");
    }
    cmd
}

fn checked(out: Output) -> Result<Output> {
    if out.status.success() {
        return Ok(out);
    }
    let stderr = String::from_utf8_lossy(&out.stderr);
    if let Some(err) = auth::classify_auth_failure(&stderr) {
        return Err(err);
    }
    let message = redact_url_credentials(&stderr);
    Err(SvnError::Git(if message.trim().is_empty() {
        format!("Command failed ({})", out.status)
    } else {
        message.trim().into()
    }))
}

async fn run(path: &Path, args: &[&str]) -> Result<Output> {
    let start = Instant::now();
    let out = command().current_dir(path).args(args).output().await?;
    if !out.status.success() {
        emit_transcript(args, Some(path), &out, start.elapsed().as_millis() as u64);
    }
    checked(out)
}

pub(crate) async fn run_logged(path: &Path, args: &[&str]) -> Result<Output> {
    let start = Instant::now();
    let out = command().current_dir(path).args(args).output().await?;
    emit_transcript(args, Some(path), &out, start.elapsed().as_millis() as u64);
    checked(out)
}

pub(crate) async fn run_logged_env(
    path: &Path,
    args: &[&str],
    envs: &[(&str, &str)],
) -> Result<Output> {
    let start = Instant::now();
    let mut cmd = command();
    cmd.current_dir(path).args(args);
    for (key, value) in envs {
        cmd.env(key, value);
    }
    let out = cmd.output().await?;
    emit_transcript(args, Some(path), &out, start.elapsed().as_millis() as u64);
    checked(out)
}

// Never use a lossy conversion for paths that can later be passed to a write action.
fn utf8(bytes: &[u8]) -> Result<&str> {
    std::str::from_utf8(bytes)
        .map_err(|_| SvnError::Git("Unsupported non-UTF-8 path or metadata".into()))
}

fn validate_file(file: &str) -> Result<()> {
    if file
        .split('/')
        .any(|part| matches!(part, "" | "." | "..") || part.eq_ignore_ascii_case(".git"))
        || file.contains('\0')
        || cfg!(windows) && (file.contains('\\') || file.contains(':'))
    {
        return Err(SvnError::Git(
            "Expected a repository-relative file path".into(),
        ));
    }
    Ok(())
}

// `git restore` can recursively delete a directory occupying a tracked file's
// path, or replace an untracked obstruction in a parent directory.
async fn working_file(path: &Path, file: &str) -> Result<Option<std::fs::Metadata>> {
    let mut target = path.to_path_buf();
    let mut parts = file.split('/').peekable();
    while let Some(part) = parts.next() {
        target.push(part);
        let meta = match tokio::fs::symlink_metadata(&target).await {
            Ok(meta) => meta,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(err) => return Err(err.into()),
        };
        if parts.peek().is_none() && (meta.is_file() || meta.is_symlink()) {
            return Ok(Some(meta));
        }
        if parts.peek().is_none() || !meta.is_dir() {
            return Err(SvnError::Git(format!("Path is obstructed: {file}")));
        }
    }
    Ok(None)
}

pub async fn root(path: &Path) -> Result<Option<PathBuf>> {
    let out = command()
        .current_dir(path)
        .args(["rev-parse", "--show-toplevel"])
        .output()
        .await?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        if err.contains("not a git repository") || err.contains("must be run in a work tree") {
            return Ok(None);
        }
    }
    let out = checked(out)?;
    let path = utf8(&out.stdout)?;
    Ok(Some(PathBuf::from(path.strip_suffix('\n').unwrap_or(path))))
}

fn malformed() -> SvnError {
    SvnError::Git("Unexpected Git output".into())
}

/// Check which repository-relative paths are ignored by `.gitignore` (sync API for the
/// file watcher). Uses the hardened Git environment except `--literal-pathspecs`, which
/// `git check-ignore` rejects with "pathspec magic not supported by this command".
pub fn check_ignored_blocking(root: &Path, rels: &[String]) -> Result<Vec<String>> {
    use std::io::Write;
    if rels.is_empty() {
        return Ok(Vec::new());
    }
    let mut cmd = std::process::Command::new(binary());
    crate::process::hide_console_std(&mut cmd);
    let mut child = cmd
        .current_dir(root)
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .env_remove("GIT_COMMON_DIR")
        .env("LC_ALL", "C")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .args(["check-ignore", "--stdin", "-z"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let rels_owned: Vec<String> = rels.to_vec();
    let stdin = child.stdin.take();
    let writer = std::thread::spawn(move || {
        if let Some(mut stdin) = stdin {
            for rel in &rels_owned {
                if stdin.write_all(rel.as_bytes()).is_err() || stdin.write_all(&[0]).is_err() {
                    break;
                }
            }
        }
    });
    let out = child.wait_with_output()?;
    let _ = writer.join();
    if !out.status.success() {
        return Ok(Vec::new());
    }
    Ok(out
        .stdout
        .split(|&b| b == 0)
        .filter(|s| !s.is_empty())
        .map(|s| String::from_utf8_lossy(s).into_owned())
        .collect())
}

