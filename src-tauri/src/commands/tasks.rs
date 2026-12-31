use super::*;

#[tauri::command]
pub async fn svn_update_task(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
    wc_path: String,
    repo_key: Option<String>,
    username: Option<String>,
    revision: Option<i64>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    let task = register_task(&state, &task_id);
    let cb = progress_callback(&app, &task_id, "Update");
    let res = SvnOps::new(&state.runner)
        .update_streaming(
            Path::new(&wc_path),
            revision,
            creds.as_ref(),
            Some(task.token()),
            Some(cb),
        )
        .await;
    match res {
        Ok(out) => {
            emit_task_done(&app, &task_id, "Update", true, None);
            Ok(out)
        }
        Err(e) => {
            let se: SerializableError = e.into();
            emit_task_done(&app, &task_id, "Update", false, Some(se.message.clone()));
            Err(se)
        }
    }
}

#[tauri::command]
pub async fn svn_checkout_task(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
    url: String,
    dest: String,
    repo_key: Option<String>,
    username: Option<String>,
    group: Option<String>,
) -> CmdResult<WorkspaceConfig> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    let task = register_task(&state, &task_id);
    let cb = progress_callback(&app, &task_id, "Checkout");
    let ops = SvnOps::new(&state.runner);
    let res = ops
        .checkout_streaming(&url, Path::new(&dest), creds.as_ref(), Some(task.token()), Some(cb))
        .await;
    if let Err(e) = res {
        let se: SerializableError = e.into();
        emit_task_done(&app, &task_id, "Checkout", false, Some(se.message.clone()));
        return Err(se);
    }
    match ops.info(&dest, creds.as_ref()).await {
        Ok(info) => {
            let name = Path::new(&dest)
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| dest.clone());
            let clean_group = group
                .filter(|s| !s.trim().is_empty())
                .map(|s| s.trim().to_string());
            if let Some(ref g) = clean_group {
                let _ = state.store.add_group("wc", g);
            }
            if let (Some(ref c), Some(key), Some(ref user)) =
                (&creds, repo_key.as_deref(), &username)
            {
                if key != info.repo_root {
                    let creds_clone = c.clone();
                    let target_root = info.repo_root.clone();
                    let _ = tokio::task::spawn_blocking(move || {
                        keychain::save_credentials(&target_root, &creds_clone)
                    })
                    .await;
                }
                let _ = user;
            }
            let wc = WorkingCopy {
                kind: VcsKind::Svn,
                id: Uuid::new_v4().to_string(),
                name,
                path: dest,
                url: info.url,
                repo_root: info.repo_root,
                revision: info.revision,
                username,
                group: clean_group,
            };
            match state.store.upsert_working_copy(wc) {
                Ok(cfg) => {
                    emit_task_done(&app, &task_id, "Checkout", true, None);
                    Ok(cfg)
                }
                Err(e) => {
                    let se: SerializableError = e.into();
                    emit_task_done(&app, &task_id, "Checkout", false, Some(se.message.clone()));
                    Err(se)
                }
            }
        }
        Err(e) => {
            let se: SerializableError = e.into();
            emit_task_done(&app, &task_id, "Checkout", false, Some(se.message.clone()));
            Err(se)
        }
    }
}

#[tauri::command]
pub async fn svn_commit_task(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
    wc_path: String,
    paths: Vec<String>,
    message: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    let task = register_task(&state, &task_id);
    let cb = progress_callback(&app, &task_id, "Commit");
    let res = SvnOps::new(&state.runner)
        .commit_streaming(
            Path::new(&wc_path),
            &paths,
            &message,
            creds.as_ref(),
            Some(task.token()),
            Some(cb),
        )
        .await;
    match res {
        Ok(out) => {
            let _ = state.store.push_commit_message(&message);
            emit_task_done(&app, &task_id, "Commit", true, None);
            Ok(out)
        }
        Err(e) => {
            let se: SerializableError = e.into();
            emit_task_done(&app, &task_id, "Commit", false, Some(se.message.clone()));
            Err(se)
        }
    }
}

#[tauri::command]
pub async fn svn_merge_task(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
    wc_path: String,
    source_url: String,
    revision_range: Option<String>,
    dry_run: bool,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    let task = register_task(&state, &task_id);
    let cb = progress_callback(&app, &task_id, "Merge");
    let res = SvnOps::new(&state.runner)
        .merge_streaming(
            Path::new(&wc_path),
            &source_url,
            revision_range.as_deref(),
            dry_run,
            creds.as_ref(),
            Some(task.token()),
            Some(cb),
        )
        .await;
    match res {
        Ok(out) => {
            emit_task_done(&app, &task_id, "Merge", true, None);
            Ok(out)
        }
        Err(e) => {
            let se: SerializableError = e.into();
            emit_task_done(&app, &task_id, "Merge", false, Some(se.message.clone()));
            Err(se)
        }
    }
}

#[tauri::command]
pub fn cancel_task(state: State<'_, AppState>, task_id: String) -> bool {
    let map = lock_tasks(&state.tasks);
    if let Some(token) = map.get(&task_id) {
        token.store(true, Ordering::Relaxed);
        return true;
    }
    false
}
