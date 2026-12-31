use crate::platform;
use crate::watcher::WcWatcher;
use whimbrel_core::runner::{CancelFlag, OutputCallback};
use whimbrel_core::workspace_fs::{cleanup_old_diff_dirs, split_command_line};
use whimbrel_core::{
    checks, git, keychain, models::merge_imported_settings, AppSettings, BlameLine,
    ConfigStore, ConflictDetail, Credentials, DiffResult, HygieneIssue, LogEntry, RepoBookmark,
    RepoListEntry,
    SerializableError, Shelf, StatusEntry, SvnError, SvnInfo, SvnOps, SvnProperty, SvnRunner,
    TranscriptEntry, WcHealth, WorkingCopy, VcsKind, WorkspaceConfig,
};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, State};
use uuid::Uuid;

pub struct AppState {
    pub runner: SvnRunner,
    pub store: ConfigStore,
    pub watcher: WcWatcher,
    pub tasks: Arc<Mutex<HashMap<String, CancelFlag>>>,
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

fn lock_tasks(tasks: &Mutex<HashMap<String, CancelFlag>>) -> MutexGuard<'_, HashMap<String, CancelFlag>> {
    tasks.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub(crate) struct TaskRegistration {
    tasks: Arc<Mutex<HashMap<String, CancelFlag>>>,
    task_id: String,
    token: CancelFlag,
}

impl TaskRegistration {
    pub(crate) fn token(&self) -> CancelFlag {
        self.token.clone()
    }
}

impl Drop for TaskRegistration {
    fn drop(&mut self) {
        lock_tasks(&self.tasks).remove(&self.task_id);
    }
}

pub(crate) fn register_task(state: &AppState, task_id: &str) -> TaskRegistration {
    let token = Arc::new(AtomicBool::new(false));
    lock_tasks(&state.tasks).insert(task_id.to_string(), token.clone());
    TaskRegistration {
        tasks: Arc::clone(&state.tasks),
        task_id: task_id.to_string(),
        token,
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

pub(crate) type CmdResult<T> = std::result::Result<T, SerializableError>;

pub(crate) async fn resolve_creds(
    repo_key: Option<String>,
    username: Option<String>,
) -> Result<Option<Credentials>, SvnError> {
    let (Some(key), Some(user)) = (repo_key, username) else {
        return Ok(None);
    };
    tokio::task::spawn_blocking(move || keychain::load_credentials(&key, &user))
        .await
        .map_err(|e| SvnError::Storage(format!("Credential task failed: {e}")))?
}


mod external;
mod svn;
mod tasks;
mod workspace;

pub use external::*;
pub use svn::*;
pub use tasks::*;
pub use workspace::*;
