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
pub mod conflict;
mod diff;
pub mod extras;
pub mod hunk;
mod management;
pub mod oauth;
pub use diff::{commit_files, commit_patch, diff, staged_patch, working_patch, DiffSource};
pub use extras::{manage_remote, manage_tag, manage_worktree, remotes, worktrees, Remote, Worktree};
pub use management::{
    interactive_rebase, manage, rebase_plan, refs, stash_diff, ManageAction, RebaseCommit,
    RebaseTodoItem, Refs, Stash,
};
pub use auth::run_askpass_if_requested;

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

pub async fn clone_repo(url: &str, destination: &Path) -> Result<()> {
    clone_repo_streaming(url, destination, Arc::new(|_| {}), None).await
}

/// Clone while streaming stderr progress lines (carriage-return or newline separated).
pub async fn clone_repo_streaming(
    url: &str,
    destination: &Path,
    on_line: Arc<dyn Fn(String) + Send + Sync>,
    cancel: Option<CancelFlag>,
) -> Result<()> {
    let start = Instant::now();
    let dest_str = destination.to_string_lossy().to_string();
    let mut cmd = command();
    cmd.env("GIT_ALLOW_PROTOCOL", "https:http:ssh:git:file")
        .args(["clone", "--progress", "--", url])
        .arg(destination)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = cmd.spawn()?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let mut stdout_bytes = Vec::new();
    let mut stderr_bytes = Vec::new();
    let stdout_fut = async {
        if let Some(mut out) = stdout {
            let _ = out.read_to_end(&mut stdout_bytes).await;
        }
    };
    let mut cancelled = false;
    let stderr_fut = async {
        if let Some(mut err) = stderr {
            let mut chunk = [0u8; 2048];
            let mut pending: Vec<u8> = Vec::new();
            loop {
                if cancel.as_ref().is_some_and(|flag| flag.load(std::sync::atomic::Ordering::Relaxed)) {
                    cancelled = true;
                    let _ = child.kill().await;
                    break;
                }
                let read = match tokio::time::timeout(
                    Duration::from_millis(150),
                    err.read(&mut chunk),
                )
                .await
                {
                    Ok(Ok(0)) => break,
                    Ok(Ok(n)) => n,
                    Ok(Err(_)) => break,
                    Err(_) => continue,
                };
                stderr_bytes.extend_from_slice(&chunk[..read]);
                pending.extend_from_slice(&chunk[..read]);
                while let Some(pos) = pending
                    .iter()
                    .position(|&b| b == b'\r' || b == b'\n')
                {
                    let line_bytes: Vec<u8> = pending.drain(..=pos).collect();
                    let line = String::from_utf8_lossy(&line_bytes);
                    let trimmed = line.trim();
                    if !trimmed.is_empty() {
                        on_line(trimmed.to_string());
                    }
                }
            }
            if !pending.is_empty() {
                let line = String::from_utf8_lossy(&pending);
                let trimmed = line.trim();
                if !trimmed.is_empty() {
                    on_line(trimmed.to_string());
                }
            }
        }
    };
    tokio::join!(stdout_fut, stderr_fut);
    let status = child.wait().await?;
    let out = Output {
        status,
        stdout: stdout_bytes,
        stderr: stderr_bytes,
    };
    emit_transcript(
        &["clone", "--progress", "--", url, &dest_str],
        Some(destination),
        &out,
        start.elapsed().as_millis() as u64,
    );
    if cancelled {
        return Err(SvnError::Cancelled);
    }
    checked(out)?;
    Ok(())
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

pub async fn status(path: &Path) -> Result<Status> {
    let out = run(
        path,
        &[
            "--no-optional-locks",
            "status",
            "--porcelain=v2",
            "--branch",
            "--ahead-behind",
            "--renames",
            "--untracked-files=all",
            "-z",
        ],
    )
    .await?;
    let mut result = Status::default();
    let mut records = utf8(&out.stdout)?.split_terminator('\0');
    while let Some(record) = records.next() {
        if let Some(header) = record.strip_prefix("# ") {
            match header.split_once(' ') {
                Some(("branch.oid", oid)) if oid != "(initial)" => result.head = Some(oid.into()),
                Some(("branch.head", name)) if name != "(detached)" => {
                    result.branch = Some(name.into())
                }
                Some(("branch.upstream", upstream)) => result.upstream = Some(upstream.into()),
                Some(("branch.ab", ab)) => {
                    let (ahead, behind) = ab.split_once(" -").ok_or_else(malformed)?;
                    result.ahead = ahead.parse().map_err(|_| malformed())?;
                    result.behind = behind.parse().map_err(|_| malformed())?;
                }
                _ => {}
            }
            continue;
        }
        // Porcelain v2 has a fixed field count per record type. The last field
        // is a raw path, possibly containing spaces, tabs and newlines.
        let (kind, rest) = record.split_once(' ').ok_or_else(malformed)?;
        let (xy, file) = match kind {
            "?" => ("??", rest),
            "1" | "2" | "u" => {
                let count = match kind {
                    "1" => 8,
                    "2" => 9,
                    _ => 10,
                };
                let mut fields = rest.splitn(count, ' ');
                (
                    fields.next().ok_or_else(malformed)?,
                    fields.last().ok_or_else(malformed)?,
                )
            }
            _ => return Err(malformed()),
        };
        if xy.len() != 2 || !xy.is_ascii() {
            return Err(malformed());
        }
        let previous_path = if kind == "2" {
            Some(records.next().ok_or_else(malformed)?.into())
        } else {
            None
        };
        result.files.push(FileStatus {
            path: file.into(),
            previous_path,
            index: xy[..1].into(),
            worktree: xy[1..].into(),
            conflicted: kind == "u",
        });
    }
    Ok(result)
}

pub async fn history(path: &Path, all_branches: bool) -> Result<Vec<Commit>> {
    history_query(path, all_branches, None, None, 100, 0, None, None).await
}

pub async fn history_for_ref(
    path: &Path,
    all_branches: bool,
    ref_name: Option<&str>,
) -> Result<Vec<Commit>> {
    history_query(path, all_branches, ref_name, None, 100, 0, None, None).await
}

pub async fn history_query(
    path: &Path,
    all_branches: bool,
    ref_name: Option<&str>,
    file_path: Option<&str>,
    limit: usize,
    skip: usize,
    search: Option<&str>,
    search_mode: Option<&str>,
) -> Result<Vec<Commit>> {
    let limit = limit.clamp(1, 500);
    let limit_arg = format!("-{limit}");
    let skip_arg = format!("--skip={skip}");
    let mut args = vec![
        "log",
        limit_arg.as_str(),
        skip_arg.as_str(),
        "--date-order",
        "--no-color",
        "--decorate=short",
        "--no-show-signature",
        "-z",
        "--format=%H%x00%P%x00%D%x00%s%x00%b%x00%an%x00%aI",
    ];
    let query = search.map(str::trim).filter(|s| !s.is_empty());
    if let Some(query) = query {
        match search_mode.unwrap_or("message") {
            "message" => {
                args.extend([
                    "--regexp-ignore-case",
                    "--fixed-strings",
                    "--grep",
                    query,
                ]);
            }
            "author" => {
                args.extend([
                    "--regexp-ignore-case",
                    "--fixed-strings",
                    "--author",
                    query,
                ]);
            }
            "code" => {
                args.extend(["-S", query]);
            }
            _ => return Err(SvnError::Git("Invalid history search mode".into())),
        }
    }
    let file_clean = file_path.filter(|s| !s.is_empty());
    if let Some(f) = file_clean {
        validate_file(f)?;
        if !all_branches {
            args.push("--follow");
        }
    }
    if let Some(name) = ref_name {
        if !["refs/heads/", "refs/remotes/", "refs/tags/"]
            .iter()
            .any(|prefix| name.starts_with(prefix))
        {
            return Err(SvnError::Git("Expected a full branch or tag ref".into()));
        }
        run(path, &["show-ref", "--verify", "--quiet", "--", name]).await?;
        args.push(name);
    } else {
        let head = command()
            .current_dir(path)
            .args(["rev-parse", "--verify", "--quiet", "HEAD"])
            .output()
            .await?;
        if head.status.success() {
            args.push("HEAD");
        } else if head.status.code() != Some(1) {
            checked(head)?;
        } else if !all_branches {
            return Ok(Vec::new());
        }
        if all_branches {
            args.extend(["--branches", "--remotes", "--tags"]);
        }
    }
    args.push("--");
    if let Some(f) = file_clean {
        args.push(f);
    }
    let out = run(path, &args).await?;
    let text = String::from_utf8_lossy(&out.stdout);
    let mut fields = text.split_terminator('\0');
    let mut commits = Vec::new();
    while let Some(id) = fields.next() {
        commits.push(Commit {
            id: id.into(),
            parents: fields
                .next()
                .ok_or_else(malformed)?
                .split_whitespace()
                .map(str::to_owned)
                .collect(),
            refs: fields.next().ok_or_else(malformed)?.into(),
            subject: fields.next().ok_or_else(malformed)?.into(),
            body: fields.next().ok_or_else(malformed)?.trim().into(),
            author: fields.next().ok_or_else(malformed)?.into(),
            date: fields.next().ok_or_else(malformed)?.into(),
        });
    }
    Ok(commits)
}

pub async fn branches(path: &Path) -> Result<Vec<String>> {
    let out = run(
        path,
        &["for-each-ref", "--format=%(refname:strip=2)", "refs/heads/"],
    )
    .await?;
    Ok(utf8(&out.stdout)?.lines().map(str::to_owned).collect())
}

pub async fn blame(path: &Path, file: &str) -> Result<Vec<BlameLine>> {
    validate_file(file)?;
    let out = run(
        path,
        &["blame", "--line-porcelain", "--no-textconv", "--", file],
    )
    .await?;
    let mut lines = Vec::new();
    let text = String::from_utf8_lossy(&out.stdout);
    let mut records = text.lines();
    while let Some(header) = records.next() {
        let mut fields = header.split_whitespace();
        let commit = fields.next().ok_or_else(malformed)?;
        let line = fields
            .nth(1)
            .ok_or_else(malformed)?
            .parse()
            .map_err(|_| malformed())?;
        let mut author = None;
        loop {
            let field = records.next().ok_or_else(malformed)?;
            if let Some(text) = field.strip_prefix('\t') {
                lines.push(BlameLine {
                    line,
                    commit: commit.into(),
                    author: author.ok_or_else(malformed)?,
                    text: text.into(),
                });
                break;
            }
            if let Some(name) = field.strip_prefix("author ") {
                author = Some(name.to_owned());
            }
        }
    }
    Ok(lines)
}

async fn file_action(path: &Path, action: Action, files: &[String]) -> Result<Output> {
    if files.is_empty() {
        return Err(SvnError::Git("Select at least one file".into()));
    }
    let mut args = match action {
        Action::Stage => vec!["add", "-A", "--"],
        // With no explicit tree, path-limited reset also handles an unborn HEAD.
        Action::Unstage => vec!["reset", "-q", "--"],
        Action::Discard => vec!["restore", "--worktree", "--"],
        _ => unreachable!(),
    };
    // Status paths are always relative to the worktree root, even in a subdirectory.
    let root = root(path)
        .await?
        .ok_or_else(|| SvnError::Git("Select a Git working tree".into()))?;
    let current = status(&root).await?;
    for file in files {
        validate_file(file)?;
        let item = current
            .files
            .iter()
            .find(|item| &item.path == file)
            .ok_or_else(|| SvnError::Git(format!("File is no longer changed: {file}")))?;
        if matches!(action, Action::Discard)
            && (item.conflicted || matches!(item.worktree.as_str(), "?" | "." | "R" | "C"))
        {
            return Err(SvnError::Git(format!(
                "Cannot restore {file} from the index"
            )));
        }
        if matches!(action, Action::Discard) {
            working_file(&root, file).await?;
        }
        if matches!(action, Action::Unstage) && item.index == "R"
            || matches!(action, Action::Stage) && item.worktree == "R"
        {
            args.push(item.previous_path.as_deref().ok_or_else(malformed)?);
        }
        args.push(file);
    }
    run_logged(&root, &args).await
}

pub async fn action(
    path: &Path,
    action: Action,
    files: &[String],
    value: Option<&str>,
) -> Result<String> {
    let value = value.unwrap_or_default();
    let (pull_mode, auto_prune) = runtime_config()
        .read()
        .map(|c| (c.pull_mode.clone(), c.auto_prune))
        .unwrap_or_else(|_| ("ff-only".into(), false));
    let out = match action {
        Action::Stage | Action::Unstage | Action::Discard => {
            file_action(path, action, files).await?
        }
        Action::Commit if value.trim().is_empty() => {
            return Err(SvnError::Git("Enter a commit message".into()))
        }
        Action::Commit => run_logged(path, &["commit", "-m", value]).await?,
        Action::Amend if value.trim().is_empty() => {
            run_logged(path, &["commit", "--amend", "--no-edit"]).await?
        }
        Action::Amend => run_logged(path, &["commit", "--amend", "-m", value]).await?,
        Action::Fetch => {
            if auto_prune {
                run_logged(path, &["fetch", "--prune"]).await?
            } else {
                run_logged(path, &["fetch"]).await?
            }
        }
        Action::Pull => match pull_mode.as_str() {
            "rebase" => run_logged(path, &["pull", "--rebase"]).await?,
            "merge" => run_logged(path, &["pull", "--no-rebase"]).await?,
            _ => run_logged(path, &["pull", "--ff-only"]).await?,
        },
        Action::Push => {
            let current = status(path).await?;
            let remote = default_remote(path).await?;
            if current.upstream.is_some() {
                run_logged(path, &["push"]).await?
            } else {
                let branch = current
                    .branch
                    .ok_or_else(|| SvnError::Git("Switch to a branch before pushing".into()))?;
                let remote = remote.as_deref().unwrap_or("origin");
                run_logged(
                    path,
                    &[
                        "push",
                        "--set-upstream",
                        remote,
                        &format!("refs/heads/{branch}"),
                    ],
                )
                .await?
            }
        }
        Action::Switch | Action::CreateBranch => {
            if value.starts_with('-') || value.is_empty() || value == "HEAD" || value == "@" {
                return Err(SvnError::Git("Invalid branch name".into()));
            }
            run(path, &["check-ref-format", &format!("refs/heads/{value}")]).await?;
            if matches!(action, Action::Switch) {
                run_logged(path, &["switch", "--no-guess", "--", value]).await?
            } else {
                run_logged(path, &["switch", "-c", value]).await?
            }
        }
    };
    Ok(output_message(&out))
}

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
