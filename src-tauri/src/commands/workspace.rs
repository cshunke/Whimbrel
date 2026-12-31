use super::*;

#[tauri::command]
pub async fn svn_version(state: State<'_, AppState>) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .version()
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub fn load_workspace(state: State<'_, AppState>) -> CmdResult<WorkspaceConfig> {
    state.store.load().map_err(Into::into)
}

#[tauri::command]
pub fn get_svn_binary_path(state: State<'_, AppState>) -> String {
    state.runner.binary()
}

const APP_ICON_LIGHT: &[u8] = include_bytes!("../../icons/icon-light.png");

const APP_ICON_DARK: &[u8] = include_bytes!("../../icons/icon.png");

fn icon_error(message: impl Into<String>) -> SerializableError {
    SerializableError {
        code: "ICON".into(),
        message: message.into(),
        url: None,
    }
}

#[tauri::command]
pub fn set_app_icon(app: AppHandle, variant: String) -> CmdResult<()> {
    let bytes: &'static [u8] = if variant == "light" {
        APP_ICON_LIGHT
    } else {
        APP_ICON_DARK
    };

    #[cfg(target_os = "macos")]
    {
        use objc2::{AllocAnyThread, MainThreadMarker};
        use objc2_app_kit::{NSApplication, NSImage};
        use objc2_foundation::NSData;

        app.run_on_main_thread(move || {
            let Some(mtm) = MainThreadMarker::new() else {
                return;
            };
            let data = NSData::with_bytes(bytes);
            if let Some(image) = NSImage::initWithData(NSImage::alloc(), &data) {
                let ns_app = NSApplication::sharedApplication(mtm);
                unsafe { ns_app.setApplicationIconImage(Some(&image)) };
            }
        })
        .map_err(|e| icon_error(e.to_string()))?;
    }

    #[cfg(not(target_os = "macos"))]
    {
        use tauri::image::Image;
        use tauri::Manager;

        if let Some(window) = app.get_webview_window("main") {
            let image = Image::from_bytes(bytes).map_err(|e| icon_error(e.to_string()))?;
            window
                .set_icon(image)
                .map_err(|e| icon_error(e.to_string()))?;
        }
    }

    Ok(())
}

#[tauri::command]
pub fn update_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> CmdResult<WorkspaceConfig> {
    let updated = state.store.update_settings(settings.clone())?;
    state.runner.configure(
        settings.svn_binary.clone(),
        settings.trust_server_cert,
        settings.global_ignores.clone(),
    );
    git::configure(
        settings.git_binary.clone(),
        settings.git_pull_mode.clone(),
        settings.git_auto_prune,
    );
    git::configure_signing(
        settings.git_sign_commits,
        settings.git_signing_format.clone(),
        settings.git_signing_key.clone(),
    );
    if !settings.auto_watch {
        state.watcher.stop();
    }
    Ok(updated)
}

#[derive(Clone, serde::Serialize)]
struct CloneProgressEvent {
    line: String,
}

#[tauri::command]
pub async fn add_working_copy(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
    username: Option<String>,
    group: Option<String>,
    clone_url: Option<String>,
    task_id: Option<String>,
) -> CmdResult<(WorkspaceConfig, String)> {
    if let Some(url) = clone_url {
        let dest = Path::new(&path);
        let dest_existed = dest.exists();
        let task = task_id.as_deref().map(|id| register_task(&state, id));
        let cancel = task.as_ref().map(|task| task.token());
        let app_handle = app.clone();
        let on_line: std::sync::Arc<dyn Fn(String) + Send + Sync> =
            std::sync::Arc::new(move |line| {
                let _ = app_handle.emit("git-clone-progress", CloneProgressEvent { line });
            });
        if let Err(err) = git::clone_repo_streaming(&url, dest, on_line, cancel).await {
            if matches!(err, SvnError::Cancelled) && !dest_existed {
                let _ = std::fs::remove_dir_all(dest);
            }
            return Err(err.into());
        }
    }
    let mut wc = WorkingCopy::open(path, &state.runner, username).await?;
    if let Some(existing) = state.store.load()?.working_copies.into_iter()
        .find(|entry| entry.path == wc.path && entry.kind == wc.kind)
    {
        wc.id = existing.id;
        wc.group = existing.group;
        wc.username = wc.username.or(existing.username);
    }
    if let Some(group) = group.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        state.store.add_group("wc", &group)?;
        wc.group = Some(group);
    }
    let id = wc.id.clone();
    Ok((state.store.upsert_working_copy(wc)?, id))
}

#[tauri::command]
pub fn remove_working_copy(
    state: State<'_, AppState>,
    id: String,
) -> CmdResult<WorkspaceConfig> {
    state.store.remove_working_copy(&id).map_err(Into::into)
}

#[tauri::command]
pub fn add_repository(
    state: State<'_, AppState>,
    name: String,
    url: String,
    username: Option<String>,
    group: Option<String>,
) -> CmdResult<WorkspaceConfig> {
    let clean_group = group.filter(|s| !s.trim().is_empty()).map(|s| s.trim().to_string());
    if let Some(ref g) = clean_group {
        let _ = state.store.add_group("repo", g);
    }
    let repo = RepoBookmark {
        id: Uuid::new_v4().to_string(),
        name,
        url,
        username,
        group: clean_group,
    };
    state.store.upsert_repository(repo).map_err(Into::into)
}

#[tauri::command]
pub fn remove_repository(state: State<'_, AppState>, id: String) -> CmdResult<WorkspaceConfig> {
    state.store.remove_repository(&id).map_err(Into::into)
}

#[tauri::command]
pub fn add_group(
    state: State<'_, AppState>,
    kind: String,
    name: String,
) -> CmdResult<WorkspaceConfig> {
    state.store.add_group(&kind, &name).map_err(Into::into)
}

#[tauri::command]
pub fn rename_group(
    state: State<'_, AppState>,
    kind: String,
    old_name: String,
    new_name: String,
) -> CmdResult<WorkspaceConfig> {
    state
        .store
        .rename_group(&kind, &old_name, &new_name)
        .map_err(Into::into)
}

#[tauri::command]
pub fn delete_group(
    state: State<'_, AppState>,
    kind: String,
    name: String,
) -> CmdResult<WorkspaceConfig> {
    state.store.delete_group(&kind, &name).map_err(Into::into)
}

#[tauri::command]
pub fn set_working_copy_group(
    state: State<'_, AppState>,
    id: String,
    group: Option<String>,
) -> CmdResult<WorkspaceConfig> {
    state.store.set_working_copy_group(&id, group).map_err(Into::into)
}

#[tauri::command]
pub fn set_repository_group(
    state: State<'_, AppState>,
    id: String,
    group: Option<String>,
) -> CmdResult<WorkspaceConfig> {
    state.store.set_repository_group(&id, group).map_err(Into::into)
}

#[tauri::command]
pub fn reorder_working_copy(
    state: State<'_, AppState>,
    id: String,
    group: Option<String>,
    before_id: Option<String>,
) -> CmdResult<WorkspaceConfig> {
    state
        .store
        .reorder_working_copy(&id, group, before_id)
        .map_err(Into::into)
}

#[tauri::command]
pub fn reorder_repository(
    state: State<'_, AppState>,
    id: String,
    group: Option<String>,
    before_id: Option<String>,
) -> CmdResult<WorkspaceConfig> {
    state
        .store
        .reorder_repository(&id, group, before_id)
        .map_err(Into::into)
}

#[tauri::command]
pub fn reorder_group(
    state: State<'_, AppState>,
    kind: String,
    name: String,
    before_name: Option<String>,
) -> CmdResult<WorkspaceConfig> {
    state
        .store
        .reorder_group(&kind, &name, before_name)
        .map_err(Into::into)
}

#[tauri::command]
pub fn save_credentials(
    state: State<'_, AppState>,
    repo_key: String,
    username: String,
    password: String,
    working_copy_id: Option<String>,
    repo_id: Option<String>,
) -> CmdResult<WorkspaceConfig> {
    keychain::save_credentials(
        &repo_key,
        &Credentials {
            username: username.clone(),
            password,
        },
    )?;
    let cfg = state.store.mutate(|cfg| {
        if let Some(wc_id) = working_copy_id.as_deref() {
            if let Some(wc) = cfg.working_copies.iter_mut().find(|w| w.id == wc_id) {
                wc.username = Some(username.clone());
            }
        }
        if let Some(r_id) = repo_id.as_deref() {
            if let Some(r) = cfg.repositories.iter_mut().find(|r| r.id == r_id) {
                r.username = Some(username.clone());
            }
        }
    })?;
    Ok(cfg)
}

#[tauri::command]
pub fn delete_credentials(
    state: State<'_, AppState>,
    repo_key: String,
    username: String,
    working_copy_id: Option<String>,
    repo_id: Option<String>,
) -> CmdResult<WorkspaceConfig> {
    keychain::delete_credentials(&repo_key, &username)?;
    let cfg = state.store.mutate(|cfg| {
        if let Some(wc_id) = working_copy_id.as_deref() {
            if let Some(wc) = cfg.working_copies.iter_mut().find(|w| w.id == wc_id) {
                wc.username = None;
            }
        }
        if let Some(r_id) = repo_id.as_deref() {
            if let Some(r) = cfg.repositories.iter_mut().find(|r| r.id == r_id) {
                r.username = None;
            }
        }
    })?;
    Ok(cfg)
}

#[tauri::command]
pub async fn watch_working_copy(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> CmdResult<()> {
    let watcher = state.watcher.clone();
    let path = PathBuf::from(path);
    // Watching touches the filesystem; keep it off the async runtime worker threads.
    tokio::task::spawn_blocking(move || watcher.watch(app, path))
        .await
        .map_err(|e| SerializableError {
            code: "WATCHER".into(),
            message: format!("Watcher task failed: {e}"),
            url: None,
        })?
        .map_err(|msg| SerializableError {
            code: "WATCHER".into(),
            message: msg,
            url: None,
        })
}

#[tauri::command]
pub fn get_config_path(state: State<'_, AppState>) -> String {
    state.store.path().display().to_string()
}

#[tauri::command]
pub fn export_workspace_config(state: State<'_, AppState>, dest_file: String) -> CmdResult<()> {
    let cfg = state.store.load()?;
    let json = serde_json::to_string_pretty(&cfg).map_err(|e| SerializableError {
        code: "STORAGE".into(),
        message: e.to_string(),
        url: None,
    })?;
    std::fs::write(&dest_file, json).map_err(|e| SerializableError {
        code: "IO".into(),
        message: e.to_string(),
        url: None,
    })?;
    Ok(())
}

#[tauri::command]
pub fn import_workspace_config(
    state: State<'_, AppState>,
    src_file: String,
) -> CmdResult<WorkspaceConfig> {
    let raw = std::fs::read_to_string(&src_file).map_err(|e| SerializableError {
        code: "IO".into(),
        message: e.to_string(),
        url: None,
    })?;
    let mut imported: WorkspaceConfig = serde_json::from_str(&raw).map_err(|e| SerializableError {
        code: "STORAGE".into(),
        message: format!("Invalid Whimbrel config JSON: {e}"),
        url: None,
    })?;
    let cfg = state.store.mutate(|current| {
        merge_imported_settings(&current.settings, &mut imported.settings);
        *current = imported;
    })?;
    state.runner.configure(
        cfg.settings.svn_binary.clone(),
        cfg.settings.trust_server_cert,
        cfg.settings.global_ignores.clone(),
    );
    git::configure(
        cfg.settings.git_binary.clone(),
        cfg.settings.git_pull_mode.clone(),
        cfg.settings.git_auto_prune,
    );
    git::configure_signing(
        cfg.settings.git_sign_commits,
        cfg.settings.git_signing_format.clone(),
        cfg.settings.git_signing_key.clone(),
    );
    if !cfg.settings.auto_watch {
        state.watcher.stop();
    }
    Ok(cfg)
}

#[tauri::command]
pub fn get_transcript(state: State<'_, AppState>) -> Vec<TranscriptEntry> {
    state.runner.transcript()
}

#[tauri::command]
pub fn clear_transcript(state: State<'_, AppState>) {
    state.runner.clear_transcript();
}

#[tauri::command]
pub fn list_shelves(state: State<'_, AppState>, wc_path: Option<String>) -> CmdResult<Vec<Shelf>> {
    Ok(state.store.list_shelves(wc_path.as_deref()))
}

#[tauri::command]
pub async fn save_shelf(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
    name: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<Vec<Shelf>> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    let ops = SvnOps::new(&state.runner);
    let patch = ops
        .create_patch(Path::new(&wc_path), &paths, creds.as_ref())
        .await?;
    if patch.trim().is_empty() {
        return Err(SvnError::Storage("No changes to shelve".into()).into());
    }
    state
        .store
        .create_shelf(&wc_path, &name, paths.clone(), &patch)?;
    ops.revert(Path::new(&wc_path), &paths).await?;
    Ok(state.store.list_shelves(Some(&wc_path)))
}

#[tauri::command]
pub async fn restore_shelf(
    state: State<'_, AppState>,
    wc_path: String,
    shelf_id: String,
) -> CmdResult<String> {
    let shelves = state.store.list_shelves(Some(&wc_path));
    if !shelves.iter().any(|s| s.id == shelf_id) {
        return Err(SvnError::Storage("Shelf not found".into()).into());
    }
    if shelf_id.is_empty()
        || !shelf_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(SvnError::Storage("Invalid shelf id".into()).into());
    }
    let patch_path = state.store.shelves_dir().join(format!("{shelf_id}.patch"));
    if !patch_path.exists() {
        return Err(SvnError::Storage("Shelf patch file missing".into()).into());
    }
    let out = SvnOps::new(&state.runner)
        .apply_patch(Path::new(&wc_path), &patch_path, false)
        .await?;
    state.store.delete_shelf(&shelf_id)?;
    Ok(out)
}

#[tauri::command]
pub fn delete_shelf(state: State<'_, AppState>, shelf_id: String) -> CmdResult<()> {
    state.store.delete_shelf(&shelf_id)?;
    Ok(())
}
