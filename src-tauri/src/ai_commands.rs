use crate::commands::{register_task, resolve_creds, AppState, CmdResult};
use whimbrel_core::{ai, git, keychain, SerializableError, SvnError, SvnOps, VcsKind};
use std::path::Path;
use tauri::{AppHandle, Emitter, State};

async fn load_ai_key() -> Result<Option<String>, SvnError> {
    tokio::task::spawn_blocking(keychain::load_ai_api_key)
        .await
        .map_err(|e| SvnError::Storage(format!("Keychain task failed: {e}")))?
}

#[tauri::command]
pub fn save_ai_api_key(api_key: String) -> CmdResult<()> {
    keychain::save_ai_api_key(&api_key).map_err(Into::into)
}

#[tauri::command]
pub fn has_ai_api_key() -> CmdResult<bool> {
    Ok(keychain::load_ai_api_key()?.is_some())
}

#[tauri::command]
pub async fn test_ai_connection(state: State<'_, AppState>) -> CmdResult<String> {
    let cfg = state.store.load()?;
    let api_key = load_ai_key().await?;
    ai::test_connection(
        &cfg.settings.ai,
        api_key.as_deref(),
        cfg.settings.http_proxy.as_deref(),
    )
    .await
    .map_err(Into::into)
}

#[tauri::command]
pub async fn list_ai_models(state: State<'_, AppState>) -> CmdResult<Vec<String>> {
    let cfg = state.store.load()?;
    let api_key = load_ai_key().await?;
    ai::list_models(
        &cfg.settings.ai,
        api_key.as_deref(),
        cfg.settings.http_proxy.as_deref(),
    )
    .await
    .map_err(Into::into)
}

#[tauri::command]
pub async fn generate_commit_message(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
    locale: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let cfg = state.store.load()?;
    let api_key = load_ai_key().await?;
    if cfg.working_copies.iter().any(|wc| wc.path == wc_path && wc.kind == VcsKind::Git) {
        let patch = git::staged_patch(Path::new(&wc_path)).await?;
        if patch.trim().is_empty() {
            return Err(SvnError::Git("No staged changes".into()).into());
        }
        let history = git::history_query(Path::new(&wc_path), false, None, None, 12, 0, None, None)
            .await
            .unwrap_or_default()
            .into_iter()
            .filter(|c| !c.subject.trim().is_empty())
            .map(|c| format!("- {}", c.subject.trim()))
            .collect::<Vec<_>>()
            .join("\n");
        let history_opt = if history.trim().is_empty() {
            None
        } else {
            Some(history.as_str())
        };
        return ai::generate_commit_message(
            &cfg.settings.ai,
            api_key.as_deref(),
            cfg.settings.http_proxy.as_deref(),
            &patch,
            history_opt,
            &locale,
        )
        .await
        .map_err(Into::into);
    }
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    let ops = SvnOps::new(&state.runner);
    let diff = ops
        .create_patch(Path::new(&wc_path), &paths, creds.as_ref())
        .await?;
    let payload = if diff.trim().is_empty() {
        format!("Changed files:\n{}", paths.join("\n"))
    } else {
        diff
    };

    // Pull recent repository commit messages to match the team's style
    let history = ops
        .log(&wc_path, 12, None, None, None, creds.as_ref())
        .await
        .unwrap_or_default()
        .into_iter()
        .filter(|e| !e.message.trim().is_empty())
        .map(|e| format!("- {}", e.message.trim().lines().next().unwrap_or("")))
        .collect::<Vec<_>>()
        .join("\n");
    let history_opt = if history.trim().is_empty() {
        None
    } else {
        Some(history.as_str())
    };

    ai::generate_commit_message(
        &cfg.settings.ai,
        api_key.as_deref(),
        cfg.settings.http_proxy.as_deref(),
        &payload,
        history_opt,
        &locale,
    )
    .await
    .map_err(Into::into)
}

#[tauri::command]
pub async fn review_ai_diff(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
    locale: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let cfg = state.store.load()?;
    let api_key = load_ai_key().await?;
    if cfg.working_copies.iter().any(|wc| wc.path == wc_path && wc.kind == VcsKind::Git) {
        let repo = Path::new(&wc_path);
        let mut diff = if paths.is_empty() {
            git::staged_patch(repo).await?
        } else {
            git::working_patch(repo, &paths).await?
        };
        if diff.trim().is_empty() {
            diff = git::working_patch(repo, &[]).await?;
        }
        if diff.trim().is_empty() {
            return Err(SvnError::Git("No diff available to review".into()).into());
        }
        return ai::review_diff(
            &cfg.settings.ai,
            api_key.as_deref(),
            cfg.settings.http_proxy.as_deref(),
            &diff,
            &locale,
        )
        .await
        .map_err(Into::into);
    }
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    let diff = SvnOps::new(&state.runner)
        .create_patch(Path::new(&wc_path), &paths, creds.as_ref())
        .await?;
    let payload = if diff.trim().is_empty() {
        format!("Changed files:\n{}", paths.join("\n"))
    } else {
        diff
    };
    ai::review_diff(
        &cfg.settings.ai,
        api_key.as_deref(),
        cfg.settings.http_proxy.as_deref(),
        &payload,
        &locale,
    )
    .await
    .map_err(Into::into)
}

#[tauri::command]
pub async fn summarize_ai_git_commit(
    state: State<'_, AppState>,
    wc_path: String,
    commit: String,
    locale: String,
    perspective: Option<String>,
) -> CmdResult<String> {
    let cfg = state.store.load()?;
    let api_key = load_ai_key().await?;
    let repo = Path::new(&wc_path);
    let patch = git::commit_patch(repo, &commit).await?;
    let files = git::commit_files(repo, &commit).await?;
    let context = format!("Git commit {}", commit.get(..8).unwrap_or(&commit));
    let payload = if patch.trim().is_empty() {
        format!("Changed files:\n{}", files.join("\n"))
    } else {
        format!("Changed files ({}):\n{}\n\n{}", files.len(), files.join("\n"), patch)
    };
    ai::summarize_changes(
        &cfg.settings.ai,
        api_key.as_deref(),
        cfg.settings.http_proxy.as_deref(),
        &context,
        &payload,
        &locale,
        perspective.as_deref(),
    )
    .await
    .map_err(Into::into)
}

#[tauri::command]
pub async fn summarize_ai_revision(
    state: State<'_, AppState>,
    target: String,
    from_rev: i64,
    to_rev: i64,
    locale: String,
    perspective: Option<String>,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let cfg = state.store.load()?;
    let api_key = load_ai_key().await?;
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    let ops = SvnOps::new(&state.runner);

    let diff = if from_rev == to_rev {
        ops.diff_revision(&target, to_rev, None, creds.as_ref())
            .await
            .map(|d| d.unified_diff)?
    } else {
        ops.diff_range(&target, from_rev, to_rev, creds.as_ref())
            .await?
    };

    let (lo, hi) = if from_rev <= to_rev {
        (from_rev, to_rev)
    } else {
        (to_rev, from_rev)
    };
    let logs = ops
        .log_range(&target, lo, hi, creds.as_ref())
        .await?;

    let mut meta_lines: Vec<String> = Vec::new();
    let mut file_lines: Vec<String> = Vec::new();
    for e in &logs {
        meta_lines.push(format!(
            "r{} | {} | {} | {}",
            e.revision,
            e.author,
            e.date.get(..19).unwrap_or(&e.date),
            e.message.trim().replace('\n', " / ")
        ));
        for p in &e.paths {
            let mut line = format!("{} {}", p.action, p.path);
            if let Some(cf) = &p.copyfrom_path {
                line.push_str(&format!(
                    " (copy from r{} {})",
                    p.copyfrom_rev.unwrap_or(0),
                    cf
                ));
            }
            if !file_lines.iter().any(|x| x == &line) {
                file_lines.push(line);
            }
        }
    }

    // Diff statistics (approximate, based on unified diff markers)
    let mut additions = 0usize;
    let mut deletions = 0usize;
    for line in diff.lines() {
        if line.starts_with("+++") || line.starts_with("---") {
            continue;
        }
        if line.starts_with('+') {
            additions += 1;
        } else if line.starts_with('-') {
            deletions += 1;
        }
    }

    let context = if from_rev == to_rev {
        format!("SVN revision r{to_rev}")
    } else {
        format!("SVN revisions r{lo} through r{hi}")
    };
    let diff_note = if diff.trim().is_empty() {
        "(no textual diff available — only metadata/changed paths)"
    } else {
        diff.as_str()
    };
    let payload = format!(
        "Revisions: {context}\n\
         Commits (count={}):\n{}\n\n\
         Changed paths ({}):\n{}\n\n\
         Diff stats: +{additions} -{deletions}\n\n\
         Unified diff:\n{diff_note}",
        logs.len(),
        if meta_lines.is_empty() {
            "(no log entries)".to_string()
        } else {
            meta_lines.join("\n")
        },
        file_lines.len(),
        if file_lines.is_empty() {
            "(none reported)".to_string()
        } else {
            file_lines.join("\n")
        }
    );

    ai::summarize_changes(
        &cfg.settings.ai,
        api_key.as_deref(),
        cfg.settings.http_proxy.as_deref(),
        &context,
        &payload,
        &locale,
        perspective.as_deref(),
    )
    .await
    .map_err(Into::into)
}

#[tauri::command]
pub async fn suggest_ai_conflict(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    locale: String,
) -> CmdResult<String> {
    let cfg = state.store.load()?;
    let api_key = load_ai_key().await?;
    let full = whimbrel_core::path_safety::safe_wc_join(Path::new(&wc_path), &rel_path)
        .map_err(|e| SerializableError {
            code: "INVALID_PATH".into(),
            message: e.to_string(),
            url: None,
        })?;
    let content = tokio::fs::read_to_string(&full).await.unwrap_or_default();
    let payload = if content.trim().is_empty() {
        format!("File {rel_path} is marked conflicted by SVN (binary or missing markers).")
    } else {
        content
    };
    ai::suggest_conflict_resolution(
        &cfg.settings.ai,
        api_key.as_deref(),
        cfg.settings.http_proxy.as_deref(),
        &rel_path,
        &payload,
        &locale,
    )
    .await
    .map_err(Into::into)
}


#[tauri::command]
pub async fn guide_ask(
    state: State<'_, AppState>,
    system_prompt: String,
    user_prompt: String,
) -> CmdResult<String> {
    let cfg = state.store.load()?;
    let api_key = load_ai_key().await?;
    ai::ask_guide(
        &cfg.settings.ai,
        api_key.as_deref(),
        cfg.settings.http_proxy.as_deref(),
        &system_prompt,
        &user_prompt,
    )
    .await
    .map_err(Into::into)
}

#[tauri::command]
pub async fn ai_merge_svn_conflict(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    locale: String,
) -> CmdResult<String> {
    let cfg = state.store.load()?;
    let api_key = load_ai_key().await?;
    ai::merge_svn_conflict(
        &cfg.settings.ai,
        api_key.as_deref(),
        cfg.settings.http_proxy.as_deref(),
        Path::new(&wc_path),
        &rel_path,
        &locale,
    )
    .await
    .map_err(Into::into)
}

#[tauri::command]
pub async fn ai_chat_with_tools(
    state: State<'_, AppState>,
    messages: Vec<serde_json::Value>,
    tools: Vec<serde_json::Value>,
) -> CmdResult<ai::AssistantTurn> {
    let cfg = state.store.load()?;
    let api_key = load_ai_key().await?;
    ai::chat_with_tools(
        &cfg.settings.ai,
        api_key.as_deref(),
        cfg.settings.http_proxy.as_deref(),
        messages,
        tools,
    )
    .await
    .map_err(Into::into)
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AiStreamDeltaEvent {
    request_id: String,
    delta: String,
}

#[tauri::command]
pub async fn ai_chat_with_tools_stream(
    app: AppHandle,
    state: State<'_, AppState>,
    request_id: String,
    messages: Vec<serde_json::Value>,
    tools: Vec<serde_json::Value>,
) -> CmdResult<ai::AssistantTurn> {
    let cfg = state.store.load()?;
    let api_key = load_ai_key().await?;
    let task = register_task(&state, &request_id);
    let rid = request_id.clone();
    ai::chat_with_tools_streaming(
        &cfg.settings.ai,
        api_key.as_deref(),
        cfg.settings.http_proxy.as_deref(),
        messages,
        tools,
        Some(task.token()),
        move |delta| {
            let _ = app.emit(
                "ai-chat-delta",
                AiStreamDeltaEvent {
                    request_id: rid.clone(),
                    delta: delta.to_string(),
                },
            );
        },
    )
    .await
    .map_err(Into::into)
}

#[tauri::command]
pub async fn ai_merge_git_conflict(
    state: State<'_, AppState>,
    file_path: String,
    base: Option<String>,
    ours: Option<String>,
    theirs: Option<String>,
    working: Option<String>,
    locale: String,
) -> CmdResult<String> {
    let cfg = state.store.load()?;
    let api_key = load_ai_key().await?;
    ai::merge_conflict_code(
        &cfg.settings.ai,
        api_key.as_deref(),
        cfg.settings.http_proxy.as_deref(),
        &file_path,
        base.as_deref(),
        ours.as_deref(),
        theirs.as_deref(),
        working.as_deref(),
        &locale,
    )
    .await
    .map_err(Into::into)
}

#[tauri::command]
pub async fn ai_plan_git_split(
    state: State<'_, AppState>,
    wc_path: String,
    locale: String,
) -> CmdResult<Vec<ai::CommitSplitGroup>> {
    let cfg = state.store.load()?;
    let api_key = load_ai_key().await?;
    let root = Path::new(&wc_path);
    let status = git::status(root).await?;
    let files: Vec<String> = status
        .files
        .into_iter()
        .filter(|f| !f.conflicted)
        .map(|f| f.path)
        .collect();
    if files.is_empty() {
        return Err(SvnError::Git("No changed files to split".into()).into());
    }
    let staged = git::staged_patch(root).await.unwrap_or_default();
    let working = git::working_patch(root, &files).await.unwrap_or_default();
    let combined = format!("{staged}\n{working}");
    ai::plan_commit_split(
        &cfg.settings.ai,
        api_key.as_deref(),
        cfg.settings.http_proxy.as_deref(),
        &files,
        &combined,
        &locale,
    )
    .await
    .map_err(Into::into)
}

#[tauri::command]
pub fn read_repo_file(
    wc_path: String,
    rel_path: String,
    start_line: Option<usize>,
    end_line: Option<usize>,
) -> CmdResult<String> {
    ai::read_repo_file(
        Path::new(&wc_path),
        &rel_path,
        start_line.unwrap_or(1),
        end_line.unwrap_or(120),
    )
    .map_err(Into::into)
}

#[tauri::command]
pub fn search_in_repo(
    wc_path: String,
    query: String,
    max_results: Option<usize>,
) -> CmdResult<String> {
    ai::search_in_repo(Path::new(&wc_path), &query, max_results.unwrap_or(40))
        .map_err(Into::into)
}
