use crate::platform;
use crate::watcher::WcWatcher;
use kestrel_core::runner::{CancelFlag, OutputCallback};
use kestrel_core::{
    ai, checks, git, keychain, AppSettings, BlameLine, ConfigStore, Credentials, DiffResult,
    HygieneIssue, LogEntry, RepoBookmark, RepoListEntry, SerializableError, Shelf, StatusEntry,
    SvnError, SvnInfo, SvnOps, SvnProperty, SvnRunner, TranscriptEntry, WcHealth, WorkingCopy,
    VcsKind, WorkspaceConfig,
};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
#[cfg(target_os = "macos")]
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, State};
use uuid::Uuid;

pub struct AppState {
    pub runner: SvnRunner,
    pub store: ConfigStore,
    pub watcher: WcWatcher,
    pub tasks: Mutex<HashMap<String, CancelFlag>>,
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct TaskEvent {
    task_id: String,
    label: String,
    line: Option<String>,
    done: bool,
    ok: bool,
    message: Option<String>,
}

fn register_task(state: &AppState, task_id: &str) -> CancelFlag {
    let token = Arc::new(AtomicBool::new(false));
    if let Ok(mut map) = state.tasks.lock() {
        map.insert(task_id.to_string(), token.clone());
    }
    token
}

fn unregister_task(state: &AppState, task_id: &str) {
    if let Ok(mut map) = state.tasks.lock() {
        map.remove(task_id);
    }
}

fn progress_callback(app: &AppHandle, task_id: &str, label: &str) -> OutputCallback {
    let app = app.clone();
    let task_id = task_id.to_string();
    let label = label.to_string();
    Arc::new(move |line: String| {
        let _ = app.emit(
            "task-progress",
            TaskEvent {
                task_id: task_id.clone(),
                label: label.clone(),
                line: Some(line),
                done: false,
                ok: true,
                message: None,
            },
        );
    })
}

fn emit_task_done(app: &AppHandle, task_id: &str, label: &str, ok: bool, message: Option<String>) {
    let _ = app.emit(
        "task-progress",
        TaskEvent {
            task_id: task_id.to_string(),
            label: label.to_string(),
            line: None,
            done: true,
            ok,
            message,
        },
    );
}

type CmdResult<T> = std::result::Result<T, SerializableError>;

fn resolve_creds(repo_key: Option<&str>, username: Option<&str>) -> Option<Credentials> {
    let key = repo_key?;
    let user = username?;
    keychain::load_credentials(key, user).ok().flatten()
}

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

const APP_ICON_LIGHT: &[u8] = include_bytes!("../icons/icon-light.png");
const APP_ICON_DARK: &[u8] = include_bytes!("../icons/icon.png");

fn icon_error(message: impl Into<String>) -> SerializableError {
    SerializableError {
        code: "ICON".into(),
        message: message.into(),
        url: None,
    }
}

/// Switch the native app icon (Dock on macOS, taskbar/window on Windows and Linux).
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
    if !settings.auto_watch {
        state.watcher.stop();
    }
    state.store.update_settings(settings).map_err(Into::into)
}

#[tauri::command]
pub async fn add_working_copy(
    state: State<'_, AppState>,
    path: String,
    username: Option<String>,
    group: Option<String>,
    clone_url: Option<String>,
) -> CmdResult<(WorkspaceConfig, String)> {
    if let Some(url) = clone_url {
        git::clone_repo(&url, Path::new(&path)).await?;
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
    let mut cfg = state.store.load()?;
    if let Some(wc_id) = working_copy_id {
        if let Some(wc) = cfg.working_copies.iter_mut().find(|w| w.id == wc_id) {
            wc.username = Some(username.clone());
        }
    }
    if let Some(r_id) = repo_id {
        if let Some(r) = cfg.repositories.iter_mut().find(|r| r.id == r_id) {
            r.username = Some(username);
        }
    }
    state.store.save(&cfg)?;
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
    let mut cfg = state.store.load()?;
    if let Some(wc_id) = working_copy_id {
        if let Some(wc) = cfg.working_copies.iter_mut().find(|w| w.id == wc_id) {
            wc.username = None;
        }
    }
    if let Some(r_id) = repo_id {
        if let Some(r) = cfg.repositories.iter_mut().find(|r| r.id == r_id) {
            r.username = None;
        }
    }
    state.store.save(&cfg)?;
    Ok(cfg)
}

#[tauri::command]
pub fn watch_working_copy(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> CmdResult<()> {
    state
        .watcher
        .watch(app, PathBuf::from(path))
        .map_err(|msg| SerializableError {
            code: "WATCHER".into(),
            message: msg,
            url: None,
        })
}

#[tauri::command]
pub async fn svn_info(
    state: State<'_, AppState>,
    target: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<SvnInfo> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .info(&target, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_status(
    state: State<'_, AppState>,
    wc_path: String,
    show_all: bool,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<Vec<StatusEntry>> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .status(Path::new(&wc_path), show_all, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_diff_file(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    item_status: Option<String>,
    ignore_whitespace: Option<bool>,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<DiffResult> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    let ignore_ws = ignore_whitespace.unwrap_or_else(|| {
        state
            .store
            .load()
            .map(|c| c.settings.diff_ignore_whitespace)
            .unwrap_or(false)
    });
    SvnOps::new(&state.runner)
        .diff_working_file(
            Path::new(&wc_path),
            &rel_path,
            item_status.as_deref(),
            ignore_ws,
            creds.as_ref(),
        )
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn open_external_diff(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<()> {
    let tool = state
        .store
        .load()?
        .settings
        .external_diff_tool
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| SerializableError {
            code: "NO_DIFF_TOOL".into(),
            message: "No external diff tool configured. Set one in Settings → Diff & Tools.".into(),
            url: None,
        })?;

    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    let base_bytes = SvnOps::new(&state.runner)
        .cat_base(Path::new(&wc_path), &rel_path, creds.as_ref())
        .await
        .unwrap_or_default();

    let file_name = Path::new(&rel_path)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".into());
    let tmp_dir = std::env::temp_dir().join("kestrel-diff");
    let _ = std::fs::create_dir_all(&tmp_dir);
    let base_tmp = tmp_dir.join(format!("BASE-{}-{}", Uuid::new_v4(), file_name));
    std::fs::write(&base_tmp, base_bytes).map_err(|e| SerializableError {
        code: "IO".into(),
        message: e.to_string(),
        url: None,
    })?;

    let working_full = Path::new(&wc_path).join(&rel_path);
    let mut parts = tool.split_whitespace();
    let program = parts.next().unwrap_or("opendiff");
    let mut cmd = platform::command(program);
    for arg in parts {
        cmd.arg(arg);
    }
    cmd.arg(&base_tmp).arg(&working_full);
    cmd.spawn().map_err(|e| SerializableError {
        code: "DIFF_TOOL_FAILED".into(),
        message: format!("Failed to launch `{tool}`: {e}"),
        url: None,
    })?;
    Ok(())
}

#[tauri::command]
pub async fn svn_diff_revision(
    state: State<'_, AppState>,
    target: String,
    revision: i64,
    path_filter: Option<String>,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<DiffResult> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .diff_revision(&target, revision, path_filter.as_deref(), creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_update(
    state: State<'_, AppState>,
    wc_path: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .update(Path::new(&wc_path), creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_commit(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
    message: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    let out = SvnOps::new(&state.runner)
        .commit(Path::new(&wc_path), &paths, &message, creds.as_ref())
        .await?;
    let _ = state.store.push_commit_message(&message);
    Ok(out)
}

#[tauri::command]
pub async fn svn_revert(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .revert(Path::new(&wc_path), &paths)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_add(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .add(Path::new(&wc_path), &paths)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_delete(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
    force: bool,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .delete(Path::new(&wc_path), &paths, force)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_cleanup(state: State<'_, AppState>, wc_path: String) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .cleanup(Path::new(&wc_path))
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_resolve(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
    accept: String,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .resolve(Path::new(&wc_path), &paths, &accept)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_lock(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
    message: Option<String>,
    steal: bool,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .lock(
            Path::new(&wc_path),
            &paths,
            message.as_deref(),
            steal,
            creds.as_ref(),
        )
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_unlock(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
    force: bool,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .unlock(Path::new(&wc_path), &paths, force, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_changelist_add(
    state: State<'_, AppState>,
    wc_path: String,
    name: String,
    paths: Vec<String>,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .changelist_add(Path::new(&wc_path), &name, &paths)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_changelist_remove(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .changelist_remove(Path::new(&wc_path), &paths)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_log(
    state: State<'_, AppState>,
    target: String,
    limit: u32,
    search: Option<String>,
    start_rev: Option<i64>,
    file_path: Option<String>,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<Vec<LogEntry>> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .log(
            &target,
            limit,
            search.as_deref(),
            start_rev,
            file_path.as_deref(),
            creds.as_ref(),
        )
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_add_ignore(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    by_extension: bool,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .add_ignore(Path::new(&wc_path), &rel_path, by_extension)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_list_props(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
) -> CmdResult<Vec<SvnProperty>> {
    SvnOps::new(&state.runner)
        .list_props(Path::new(&wc_path), &rel_path)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_set_prop(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    name: String,
    value: String,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .set_prop(Path::new(&wc_path), &rel_path, &name, &value)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_del_prop(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    name: String,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .del_prop(Path::new(&wc_path), &rel_path, &name)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_create_patch(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
    dest_file: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    let patch = SvnOps::new(&state.runner)
        .create_patch(Path::new(&wc_path), &paths, creds.as_ref())
        .await?;
    std::fs::write(&dest_file, &patch).map_err(|e| SerializableError {
        code: "IO".into(),
        message: e.to_string(),
        url: None,
    })?;
    Ok(dest_file)
}

#[tauri::command]
pub async fn svn_apply_patch(
    state: State<'_, AppState>,
    wc_path: String,
    patch_file: String,
    dry_run: bool,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .apply_patch(Path::new(&wc_path), Path::new(&patch_file), dry_run)
        .await
        .map_err(Into::into)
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
    let api_key = keychain::load_ai_api_key().ok().flatten();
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
    let api_key = keychain::load_ai_api_key().ok().flatten();
    ai::list_models(
        &cfg.settings.ai,
        api_key.as_deref(),
        cfg.settings.http_proxy.as_deref(),
    )
    .await
    .map_err(Into::into)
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
    let cfg: WorkspaceConfig = serde_json::from_str(&raw).map_err(|e| SerializableError {
        code: "STORAGE".into(),
        message: format!("Invalid Kestrel config JSON: {e}"),
        url: None,
    })?;
    state.store.save(&cfg)?;
    state.runner.configure(
        cfg.settings.svn_binary.clone(),
        cfg.settings.trust_server_cert,
        cfg.settings.global_ignores.clone(),
    );
    if !cfg.settings.auto_watch {
        state.watcher.stop();
    }
    Ok(cfg)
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
    let api_key = keychain::load_ai_api_key().ok().flatten();
    if cfg.working_copies.iter().any(|wc| wc.path == wc_path && wc.kind == VcsKind::Git) {
        let patch = git::staged_patch(Path::new(&wc_path)).await?;
        if patch.trim().is_empty() {
            return Err(SvnError::Git("No staged changes".into()).into());
        }
        let history = git::history_query(Path::new(&wc_path), false, None, None, 12, 0)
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
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    let ops = SvnOps::new(&state.runner);
    let diff = ops
        .create_patch(Path::new(&wc_path), &paths, creds.as_ref())
        .await
        .unwrap_or_default();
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
    let api_key = keychain::load_ai_api_key().ok().flatten();
    if cfg.working_copies.iter().any(|wc| wc.path == wc_path && wc.kind == VcsKind::Git) {
        let repo = Path::new(&wc_path);
        let mut diff = if paths.is_empty() {
            git::staged_patch(repo).await.unwrap_or_default()
        } else {
            git::working_patch(repo, &paths).await.unwrap_or_default()
        };
        if diff.trim().is_empty() {
            diff = git::working_patch(repo, &[]).await.unwrap_or_default();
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
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    let diff = SvnOps::new(&state.runner)
        .create_patch(Path::new(&wc_path), &paths, creds.as_ref())
        .await
        .unwrap_or_default();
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
    let api_key = keychain::load_ai_api_key().ok().flatten();
    let repo = Path::new(&wc_path);
    let patch = git::commit_patch(repo, &commit).await?;
    let files = git::commit_files(repo, &commit).await.unwrap_or_default();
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
    let api_key = keychain::load_ai_api_key().ok().flatten();
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    let ops = SvnOps::new(&state.runner);

    let diff = if from_rev == to_rev {
        ops.diff_revision(&target, to_rev, None, creds.as_ref())
            .await
            .map(|d| d.unified_diff)
            .unwrap_or_default()
    } else {
        ops.diff_range(&target, from_rev, to_rev, creds.as_ref())
            .await
            .unwrap_or_default()
    };

    let (lo, hi) = if from_rev <= to_rev {
        (from_rev, to_rev)
    } else {
        (to_rev, from_rev)
    };
    let logs = ops
        .log_range(&target, lo, hi, creds.as_ref())
        .await
        .unwrap_or_default();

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
    let api_key = keychain::load_ai_api_key().ok().flatten();
    let full = Path::new(&wc_path).join(&rel_path);
    let content = std::fs::read_to_string(&full).unwrap_or_default();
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
pub async fn svn_list(
    state: State<'_, AppState>,
    url: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<Vec<RepoListEntry>> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .list(&url, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_checkout(
    state: State<'_, AppState>,
    url: String,
    dest: String,
    repo_key: Option<String>,
    username: Option<String>,
    group: Option<String>,
) -> CmdResult<WorkspaceConfig> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    let ops = SvnOps::new(&state.runner);
    ops.checkout(&url, Path::new(&dest), creds.as_ref()).await?;
    let info = ops.info(&dest, creds.as_ref()).await?;
    let name = Path::new(&dest)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| dest.clone());
    let clean_group = group.filter(|s| !s.trim().is_empty()).map(|s| s.trim().to_string());
    if let Some(ref g) = clean_group {
        let _ = state.store.add_group("wc", g);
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
    state.store.upsert_working_copy(wc).map_err(Into::into)
}

#[tauri::command]
pub async fn svn_blame(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<Vec<BlameLine>> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .blame(Path::new(&wc_path), &rel_path, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_switch(
    state: State<'_, AppState>,
    wc_path: String,
    target_url: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .switch(Path::new(&wc_path), &target_url, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_merge(
    state: State<'_, AppState>,
    wc_path: String,
    source_url: String,
    revision_range: Option<String>,
    dry_run: bool,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .merge(
            Path::new(&wc_path),
            &source_url,
            revision_range.as_deref(),
            dry_run,
            creds.as_ref(),
        )
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_copy_branch(
    state: State<'_, AppState>,
    src_url: String,
    dst_url: String,
    message: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .copy_branch_or_tag(&src_url, &dst_url, &message, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_mkdir_remote(
    state: State<'_, AppState>,
    url: String,
    message: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .mkdir_remote(&url, &message, creds.as_ref())
        .await
        .map_err(Into::into)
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
pub fn reveal_in_finder(path: String) -> CmdResult<()> {
    platform::reveal(&path).map_err(|e| SerializableError {
        code: "OPEN_FAILED".into(),
        message: e.to_string(),
        url: None,
    })
}

#[tauri::command]
pub fn open_in_terminal(state: State<'_, AppState>, path: String) -> CmdResult<()> {
    let configured = state
        .store
        .load()
        .ok()
        .and_then(|c| c.settings.terminal_app)
        .filter(|s| !s.trim().is_empty());

    if let Some(template) = configured {
        let mut parts = template.split_whitespace();
        let program = parts.next().unwrap_or("open");
        let mut cmd = platform::command(program);
        let mut used_path = false;
        for token in parts {
            if token.contains("{path}") {
                used_path = true;
                cmd.arg(token.replace("{path}", &path));
            } else {
                cmd.arg(token);
            }
        }
        if !used_path {
            cmd.arg(&path);
        }
        cmd.spawn().map_err(|e| SerializableError {
            code: "OPEN_TERMINAL_FAILED".into(),
            message: format!("Failed to launch terminal `{template}`: {e}"),
            url: None,
        })?;
        return Ok(());
    }

    platform::open_terminal(&path).map_err(|e| SerializableError {
        code: "OPEN_TERMINAL_FAILED".into(),
        message: format!("Failed to launch terminal: {e}"),
        url: None,
    })
}

#[tauri::command]
pub fn open_in_editor(
    state: State<'_, AppState>,
    file_path: String,
    line: Option<u32>,
    editor_cmd: Option<String>,
) -> CmdResult<()> {
    let is_dir = Path::new(&file_path).is_dir();
    let configured = editor_cmd
        .or_else(|| state.store.load().ok().and_then(|c| c.settings.editor_command));

    if let Some(cmd_line) = configured.filter(|s| !s.trim().is_empty()) {
        let mut parts = cmd_line.split_whitespace();
        let program = parts.next().unwrap_or("code");
        let mut cmd = platform::command(program);
        let mut used_file = false;
        if is_dir {
            for arg in parts {
                if arg == "-g" || arg == "--goto" {
                    continue;
                }
                if arg.contains("{file}") {
                    used_file = true;
                    let prefix = arg.split("{file}").next().unwrap_or("");
                    cmd.arg(format!("{prefix}{file_path}"));
                } else if arg.contains("{line}") || arg.contains("{col}") {
                    continue;
                } else {
                    cmd.arg(arg);
                }
            }
            if !used_file {
                cmd.arg(&file_path);
            }
        } else {
            for arg in parts {
                match arg {
                    "{file}" => {
                        used_file = true;
                        cmd.arg(&file_path);
                    }
                    "{line}" => {
                        cmd.arg(line.unwrap_or(1).to_string());
                    }
                    "{col}" => {
                        cmd.arg("1");
                    }
                    _ => {
                        if arg.contains("{file}") {
                            used_file = true;
                            let replaced = arg
                                .replace("{file}", &file_path)
                                .replace("{line}", &line.unwrap_or(1).to_string())
                                .replace("{col}", "1");
                            cmd.arg(replaced);
                        } else {
                            cmd.arg(arg);
                        }
                    }
                }
            }
            if !used_file {
                cmd.arg(&file_path);
            }
        }
        cmd.spawn().map_err(|e| SerializableError {
            code: "EDITOR_OPEN_FAILED".into(),
            message: format!("Failed to launch editor `{cmd_line}`: {e}"),
            url: None,
        })?;
        return Ok(());
    }

    // Auto-detect common editors (including absolute paths since GUI apps have a minimal PATH)
    for (bin, kind) in platform::editor_candidates() {
        let bin = bin.as_str();
        if Path::new(bin).is_absolute() && !Path::new(bin).exists() {
            continue;
        }
        let mut cmd = platform::command(bin);
        if is_dir {
            cmd.arg(&file_path);
        } else if kind == "vscode" {
            if let Some(ln) = line {
                cmd.arg("-g").arg(format!("{file_path}:{ln}:1"));
            } else {
                cmd.arg(&file_path);
            }
        } else if let Some(ln) = line {
            cmd.arg(format!("{file_path}:{ln}"));
        } else {
            cmd.arg(&file_path);
        }
        if cmd.spawn().is_ok() {
            return Ok(());
        }
    }

    // Fallback: installed macOS editor apps
    #[cfg(target_os = "macos")]
    {
        let apps = ["Visual Studio Code", "Cursor", "Zed", "Sublime Text"];
        let home = std::env::var("HOME").unwrap_or_default();
        for app in apps {
            let system_app = format!("/Applications/{app}.app");
            let home_app = format!("{home}/Applications/{app}.app");
            if Path::new(&system_app).exists() || Path::new(&home_app).exists() {
                let mut cmd = Command::new("open");
                cmd.args(["-a", app, file_path.as_str()]);
                if cmd.spawn().is_ok() {
                    return Ok(());
                }
            }
        }
    }

    if is_dir {
        return Err(SerializableError {
            code: "EDITOR_NOT_FOUND".into(),
            message: "No editor found. Set one in Settings → Diff & Tools.".into(),
            url: None,
        });
    }

    // Fallback: system default app for a single file
    platform::open_path(&file_path).map_err(|e| SerializableError {
        code: "OPEN_FAILED".into(),
        message: e.to_string(),
        url: None,
    })
}

// ---------------------------------------------------------------------------
// Extra commands: reverse merge, range diff, tasks, repo writes, export,
// relocate, blame opts, revision info, health, hygiene, merge tool, shelves
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn svn_reverse_merge(
    state: State<'_, AppState>,
    wc_path: String,
    revision: i64,
    path_filter: Option<String>,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .reverse_merge(
            Path::new(&wc_path),
            revision,
            path_filter.as_deref(),
            creds.as_ref(),
        )
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_diff_range(
    state: State<'_, AppState>,
    target: String,
    from_rev: i64,
    to_rev: i64,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .diff_range(&target, from_rev, to_rev, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_update_task(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
    wc_path: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    let token = register_task(&state, &task_id);
    let cb = progress_callback(&app, &task_id, "Update");
    let res = SvnOps::new(&state.runner)
        .update_streaming(Path::new(&wc_path), creds.as_ref(), Some(token), Some(cb))
        .await;
    unregister_task(&state, &task_id);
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
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    let token = register_task(&state, &task_id);
    let cb = progress_callback(&app, &task_id, "Checkout");
    let ops = SvnOps::new(&state.runner);
    let res = ops
        .checkout_streaming(&url, Path::new(&dest), creds.as_ref(), Some(token), Some(cb))
        .await;
    unregister_task(&state, &task_id);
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
                    let _ = keychain::save_credentials(&info.repo_root, c);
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
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    let token = register_task(&state, &task_id);
    let cb = progress_callback(&app, &task_id, "Commit");
    let res = SvnOps::new(&state.runner)
        .commit_streaming(
            Path::new(&wc_path),
            &paths,
            &message,
            creds.as_ref(),
            Some(token),
            Some(cb),
        )
        .await;
    unregister_task(&state, &task_id);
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
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    let token = register_task(&state, &task_id);
    let cb = progress_callback(&app, &task_id, "Merge");
    let res = SvnOps::new(&state.runner)
        .merge_streaming(
            Path::new(&wc_path),
            &source_url,
            revision_range.as_deref(),
            dry_run,
            creds.as_ref(),
            Some(token),
            Some(cb),
        )
        .await;
    unregister_task(&state, &task_id);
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
    if let Ok(map) = state.tasks.lock() {
        if let Some(token) = map.get(&task_id) {
            token.store(true, Ordering::Relaxed);
            return true;
        }
    }
    false
}

#[tauri::command]
pub async fn svn_delete_remote(
    state: State<'_, AppState>,
    url: String,
    message: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .delete_remote(&url, &message, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_move_remote(
    state: State<'_, AppState>,
    src_url: String,
    dst_url: String,
    message: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .move_remote(&src_url, &dst_url, &message, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_import_remote(
    state: State<'_, AppState>,
    local_path: String,
    dst_url: String,
    message: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .import_remote(Path::new(&local_path), &dst_url, &message, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_export(
    state: State<'_, AppState>,
    target: String,
    dest: String,
    revision: Option<i64>,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .export(&target, Path::new(&dest), revision, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_relocate(
    state: State<'_, AppState>,
    wc_path: String,
    from_url: String,
    to_url: String,
) -> CmdResult<String> {
    let out = SvnOps::new(&state.runner)
        .relocate(Path::new(&wc_path), &from_url, &to_url)
        .await?;
    if let Ok(mut cfg) = state.store.load() {
        if let Ok(info) = SvnOps::new(&state.runner).info(&wc_path, None).await {
            if let Some(wc) = cfg.working_copies.iter_mut().find(|w| w.path == wc_path) {
                wc.url = info.url;
                wc.repo_root = info.repo_root;
                wc.revision = info.revision;
                let _ = state.store.save(&cfg);
            }
        }
    }
    Ok(out)
}

#[tauri::command]
pub async fn svn_blame_opts(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    revision: Option<i64>,
    ignore_whitespace: bool,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<Vec<BlameLine>> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .blame_opts(
            Path::new(&wc_path),
            &rel_path,
            revision,
            ignore_whitespace,
            creds.as_ref(),
        )
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_revision_info(
    state: State<'_, AppState>,
    target: String,
    revision: i64,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<LogEntry> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .revision_info(&target, revision, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_health(
    state: State<'_, AppState>,
    wc_path: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<WcHealth> {
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
    SvnOps::new(&state.runner)
        .health(Path::new(&wc_path), creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub fn check_commit_hygiene(wc_path: String, paths: Vec<String>) -> CmdResult<Vec<HygieneIssue>> {
    Ok(checks::analyze_paths(Path::new(&wc_path), &paths))
}

#[tauri::command]
pub fn open_external_merge(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
) -> CmdResult<()> {
    let tool = state
        .store
        .load()?
        .settings
        .external_merge_tool
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| SerializableError {
            code: "NO_MERGE_TOOL".into(),
            message: "No external merge tool configured. Set one in Settings → Diff & Tools."
                .into(),
            url: None,
        })?;

    let merged = Path::new(&wc_path).join(&rel_path);
    let merged_str = merged.to_string_lossy().to_string();
    let local = format!("{merged_str}.mine");
    let parent = merged.parent().unwrap_or(Path::new(&wc_path));
    let file_name = merged
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".into());
    let mut rev_files: Vec<String> = std::fs::read_dir(parent)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with(&format!("{file_name}.r")) {
                Some(e.path().to_string_lossy().to_string())
            } else {
                None
            }
        })
        .collect();
    rev_files.sort();
    let base = rev_files.first().cloned().unwrap_or_else(|| merged_str.clone());
    let remote = rev_files.get(1).cloned().unwrap_or_else(|| base.clone());

    let has_placeholder = ["{merged}", "{local}", "{base}", "{remote}"]
        .iter()
        .any(|p| tool.contains(p));

    let mut parts = tool.split_whitespace();
    let program = parts.next().unwrap_or("opendiff");
    let mut cmd = platform::command(program);
    if has_placeholder {
        for arg in parts {
            let replaced = arg
                .replace("{merged}", &merged_str)
                .replace("{local}", &local)
                .replace("{base}", &base)
                .replace("{remote}", &remote);
            cmd.arg(replaced);
        }
    } else {
        for arg in parts {
            cmd.arg(arg);
        }
        cmd.arg(&local).arg(&base).arg(&remote).arg(&merged_str);
    }
    cmd.spawn().map_err(|e| SerializableError {
        code: "MERGE_TOOL_FAILED".into(),
        message: format!("Failed to launch `{tool}`: {e}"),
        url: None,
    })?;
    Ok(())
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
    let creds = resolve_creds(repo_key.as_deref(), username.as_deref());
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


#[tauri::command]
pub async fn ai_chat_with_tools(
    state: State<'_, AppState>,
    messages: Vec<serde_json::Value>,
    tools: Vec<serde_json::Value>,
) -> CmdResult<ai::AssistantTurn> {
    let cfg = state.store.load()?;
    let api_key = keychain::load_ai_api_key().ok().flatten();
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
