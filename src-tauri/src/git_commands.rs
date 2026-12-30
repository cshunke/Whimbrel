use crate::commands::{AppState, CmdResult};
use whimbrel_core::{git, keychain, Credentials, DiffResult, SerializableError, SvnError};
use std::path::Path;
use tauri::State;


#[tauri::command]
pub async fn git_save_credentials(
    host_key: String,
    username: String,
    password: String,
) -> CmdResult<()> {
    let result = tokio::task::spawn_blocking(move || {
        keychain::save_git_credentials(
            &host_key,
            &Credentials {
                username,
                password,
            },
        )
    })
    .await
    .map_err(|e| SvnError::Storage(format!("Credential task failed: {e}")))?;
    result.map_err(Into::into)
}

#[tauri::command]
pub async fn git_delete_credentials(host_key: String) -> CmdResult<()> {
    let result = tokio::task::spawn_blocking(move || keychain::delete_git_credentials(&host_key))
        .await
        .map_err(|e| SvnError::Storage(format!("Credential task failed: {e}")))?;
    result.map_err(Into::into)
}

#[tauri::command]
pub fn git_auth_provider(host_key: String) -> CmdResult<git::oauth::GitAuthProviderInfo> {
    Ok(git::oauth::provider_info(&host_key))
}

#[tauri::command]
pub async fn git_oauth_start(host_key: String) -> CmdResult<git::oauth::GitOAuthStart> {
    git::oauth::start(&host_key).await.map_err(Into::into)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitOAuthPoll {
    pub status: String,
    pub username: Option<String>,
}

#[tauri::command]
pub async fn git_oauth_poll(host_key: String) -> CmdResult<GitOAuthPoll> {
    let poll = match git::oauth::poll(&host_key).await? {
        git::oauth::OAuthPollOutcome::Pending => GitOAuthPoll {
            status: "pending".into(),
            username: None,
        },
        git::oauth::OAuthPollOutcome::SlowDown => GitOAuthPoll {
            status: "slow_down".into(),
            username: None,
        },
        git::oauth::OAuthPollOutcome::Expired => GitOAuthPoll {
            status: "expired".into(),
            username: None,
        },
        git::oauth::OAuthPollOutcome::Denied => GitOAuthPoll {
            status: "denied".into(),
            username: None,
        },
        git::oauth::OAuthPollOutcome::Authorized { username, token } => {
            let host = host_key.clone();
            let user = username.clone();
            tokio::task::spawn_blocking(move || {
                keychain::save_git_credentials(
                    &host,
                    &Credentials {
                        username: user,
                        password: token,
                    },
                )
            })
            .await
            .map_err(|e| SvnError::Storage(format!("Credential task failed: {e}")))?
            .map_err(SerializableError::from)?;
            GitOAuthPoll {
                status: "authorized".into(),
                username: Some(username),
            }
        }
    };
    Ok(poll)
}

#[tauri::command]
pub fn git_oauth_cancel(host_key: String) -> CmdResult<()> {
    git::oauth::cancel(&host_key);
    Ok(())
}

#[tauri::command]
pub async fn git_version() -> CmdResult<String> {
    git::version().await.map_err(Into::into)
}

#[tauri::command]
pub fn get_git_binary_path() -> String {
    git::binary()
}

#[tauri::command]
pub async fn git_global_config() -> CmdResult<git::GitGlobalConfig> {
    git::read_global_config().await.map_err(Into::into)
}

#[tauri::command]
pub async fn set_git_global_config(
    user_name: String,
    user_email: String,
) -> CmdResult<git::GitGlobalConfig> {
    git::write_global_config(&user_name, &user_email)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn git_status(path: String) -> CmdResult<git::Status> {
    git::status(Path::new(&path)).await.map_err(Into::into)
}

#[tauri::command]
pub async fn git_diff(
    path: String,
    file: String,
    previous_path: Option<String>,
    source: git::DiffSource,
    commit: Option<String>,
    ignore_whitespace: Option<bool>,
) -> CmdResult<DiffResult> {
    git::diff(
        Path::new(&path),
        &file,
        previous_path.as_deref(),
        source,
        commit.as_deref(),
        ignore_whitespace.unwrap_or_default(),
    )
    .await
    .map_err(Into::into)
}

#[tauri::command]
pub async fn git_apply_hunk(
    path: String,
    file: String,
    staged: bool,
    patch: String,
    hunk: usize,
) -> CmdResult<()> {
    git::hunk::apply(Path::new(&path), &file, staged, &patch, hunk)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn git_conflict(path: String, file: String) -> CmdResult<git::conflict::Conflict> {
    git::conflict::read(Path::new(&path), &file)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn git_resolve_conflict(
    path: String,
    file: String,
    token: String,
    choice: String,
    content: Option<String>,
) -> CmdResult<()> {
    git::conflict::resolve(Path::new(&path), &file, &token, &choice, content.as_deref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn git_history(
    path: String,
    all_branches: bool,
    ref_name: Option<String>,
    file_path: Option<String>,
    limit: Option<usize>,
    skip: Option<usize>,
    search: Option<String>,
    search_mode: Option<String>,
) -> CmdResult<Vec<git::Commit>> {
    git::history_query(
        Path::new(&path),
        all_branches,
        ref_name.as_deref(),
        file_path.as_deref(),
        limit.unwrap_or(100),
        skip.unwrap_or(0),
        search.as_deref(),
        search_mode.as_deref(),
    )
    .await
    .map_err(Into::into)
}

#[tauri::command]
pub async fn git_commit_files(path: String, commit: String) -> CmdResult<Vec<String>> {
    git::commit_files(Path::new(&path), &commit)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn git_blame(path: String, file: String) -> CmdResult<Vec<git::BlameLine>> {
    git::blame(Path::new(&path), &file)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn git_refs(path: String) -> CmdResult<git::Refs> {
    git::refs(Path::new(&path)).await.map_err(Into::into)
}

#[tauri::command]
pub async fn git_stash_diff(path: String, id: String) -> CmdResult<DiffResult> {
    git::stash_diff(Path::new(&path), &id)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn git_manage(
    path: String,
    action: git::ManageAction,
    target: Option<String>,
    value: Option<String>,
    expected_head: Option<String>,
) -> CmdResult<String> {
    git::manage(
        Path::new(&path),
        action,
        target.as_deref(),
        value.as_deref(),
        expected_head.as_deref(),
    )
    .await
    .map_err(Into::into)
}

#[tauri::command]
pub async fn git_rebase_plan(
    path: String,
    base: String,
    expected_head: String,
) -> CmdResult<Vec<git::RebaseCommit>> {
    git::rebase_plan(Path::new(&path), &base, &expected_head)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn git_interactive_rebase(
    path: String,
    base: String,
    expected_head: String,
    plan: Vec<git::RebaseTodoItem>,
) -> CmdResult<String> {
    git::interactive_rebase(Path::new(&path), &base, &expected_head, &plan)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn git_remotes(path: String) -> CmdResult<Vec<git::Remote>> {
    git::remotes(Path::new(&path)).await.map_err(Into::into)
}

#[tauri::command]
pub async fn git_remote_manage(
    path: String,
    op: String,
    name: String,
    url: Option<String>,
) -> CmdResult<String> {
    git::manage_remote(Path::new(&path), &op, &name, url.as_deref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn git_tag_manage(
    path: String,
    op: String,
    name: String,
    commit: Option<String>,
    message: Option<String>,
) -> CmdResult<String> {
    git::manage_tag(
        Path::new(&path),
        &op,
        &name,
        commit.as_deref(),
        message.as_deref(),
    )
    .await
    .map_err(Into::into)
}

#[tauri::command]
pub async fn git_worktrees(path: String) -> CmdResult<Vec<git::Worktree>> {
    git::worktrees(Path::new(&path)).await.map_err(Into::into)
}

#[tauri::command]
pub async fn git_worktree_manage(
    path: String,
    op: String,
    worktree_path: String,
    branch: Option<String>,
    create_branch: Option<bool>,
) -> CmdResult<String> {
    git::manage_worktree(
        Path::new(&path),
        &op,
        &worktree_path,
        branch.as_deref(),
        create_branch.unwrap_or(false),
    )
    .await
    .map_err(Into::into)
}

#[tauri::command]
pub async fn git_action(
    state: State<'_, AppState>,
    path: String,
    action: git::Action,
    files: Option<Vec<String>>,
    value: Option<String>,
) -> CmdResult<String> {
    let out = git::action(
        Path::new(&path),
        action,
        files.as_deref().unwrap_or_default(),
        value.as_deref(),
    )
    .await
    .map_err(SerializableError::from)?;
    if matches!(action, git::Action::Commit | git::Action::Amend) {
        if let Some(msg) = value.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let _ = state.store.push_commit_message(msg);
        }
    }
    Ok(out)
}
