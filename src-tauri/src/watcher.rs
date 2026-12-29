use notify::event::ModifyKind;
use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

struct DebounceState {
    seq: u64,
    active: bool,
    paths: HashSet<PathBuf>,
    overflow: bool,
}

pub struct WcWatcher {
    inner: Mutex<Option<(PathBuf, RecommendedWatcher)>>,
    generation: Arc<AtomicU64>,
}

impl Default for WcWatcher {
    fn default() -> Self {
        Self {
            inner: Mutex::new(None),
            generation: Arc::new(AtomicU64::new(0)),
        }
    }
}

impl WcWatcher {
    pub fn watch(&self, app: AppHandle, path: PathBuf) -> Result<(), String> {
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        if let Some((current, _)) = guard.as_ref() {
            if current == &path {
                return Ok(());
            }
        }
        // Only publish the new generation after both watcher construction and watch()
        // succeed, so a failed switch leaves the old watcher and debounce thread valid.
        let my_generation = self.generation.load(Ordering::SeqCst) + 1;
        let generation = Arc::clone(&self.generation);

        let watched_path = path.clone();
        let state = Arc::new(Mutex::new(DebounceState {
            seq: 0,
            active: false,
            paths: HashSet::new(),
            overflow: false,
        }));

        let mut watcher = RecommendedWatcher::new(
            move |res: notify::Result<Event>| {
                if generation.load(Ordering::SeqCst) != my_generation {
                    return;
                }
                if let Ok(event) = res {
                    if event.paths.is_empty()
                        || matches!(
                            event.kind,
                            EventKind::Access(_)
                                | EventKind::Other
                                | EventKind::Modify(ModifyKind::Metadata(_))
                        )
                    {
                        return;
                    }
                    let relevant: Vec<PathBuf> = event
                        .paths
                        .into_iter()
                        .filter(|p| !is_internal_vcs_path(p))
                        .collect();
                    if relevant.is_empty() {
                        return;
                    }
                    let should_spawn = {
                        let mut st = match state.lock() {
                            Ok(st) => st,
                            Err(_) => return,
                        };
                        st.seq = st.seq.wrapping_add(1);
                        if !st.overflow {
                            for p in relevant {
                                if st.paths.len() >= 32 {
                                    st.overflow = true;
                                    st.paths.clear();
                                    break;
                                }
                                st.paths.insert(p);
                            }
                        }
                        if st.active {
                            false
                        } else {
                            st.active = true;
                            true
                        }
                    };
                    if !should_spawn {
                        return;
                    }
                    let state = Arc::clone(&state);
                    let app = app.clone();
                    let watched_path = watched_path.clone();
                    let generation = Arc::clone(&generation);
                    std::thread::spawn(move || {
                        let mut last = match state.lock() {
                            Ok(st) => st.seq,
                            Err(_) => return,
                        };
                        loop {
                            std::thread::sleep(Duration::from_millis(500));
                            if generation.load(Ordering::SeqCst) != my_generation {
                                return;
                            }
                            let batch = match state.lock() {
                                Ok(mut st) => {
                                    if st.seq != last {
                                        last = st.seq;
                                        None
                                    } else {
                                        let overflow = st.overflow;
                                        let paths: Vec<PathBuf> = st.paths.drain().collect();
                                        st.overflow = false;
                                        Some((overflow, paths))
                                    }
                                }
                                Err(_) => return,
                            };
                            let Some((overflow, paths)) = batch else {
                                continue;
                            };
                            if generation.load(Ordering::SeqCst) != my_generation {
                                return;
                            }
                            if overflow || has_unignored_git_change(&watched_path, &paths) {
                                let _ = app.emit(
                                    "wc-changed",
                                    watched_path.to_string_lossy().to_string(),
                                );
                            }
                            // Mark idle only after emitting; re-check for events that arrived during emit.
                            let idle = match state.lock() {
                                Ok(mut st) => {
                                    if st.seq == last {
                                        st.active = false;
                                        true
                                    } else {
                                        false
                                    }
                                }
                                Err(_) => return,
                            };
                            if idle {
                                break;
                            }
                        }
                    });
                }
            },
            Config::default(),
        )
        .map_err(|e| e.to_string())?;

        // If watching the new path fails, keep the previous watcher active instead of losing all watches.
        watcher
            .watch(&path, RecursiveMode::Recursive)
            .map_err(|e| e.to_string())?;

        self.generation.store(my_generation, Ordering::SeqCst);
        *guard = Some((path, watcher));
        Ok(())
    }

    pub fn stop(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            self.generation.fetch_add(1, Ordering::SeqCst);
            *guard = None;
        }
    }
}

fn is_internal_vcs_path(path: &Path) -> bool {
    path.components().any(|c| {
        matches!(
            c.as_os_str().to_str(),
            Some(".svn" | ".git" | ".DS_Store")
        )
    })
}

/// For Git working trees, skip refresh when every changed path is ignored by `.gitignore`
/// (e.g. runtime `logs/`, `run/`, build caches). Uses the repository's configured Git binary.
fn has_unignored_git_change(root: &Path, paths: &[PathBuf]) -> bool {
    if paths.is_empty() || !root.join(".git").exists() {
        return true;
    }
    let rels: Vec<String> = paths
        .iter()
        .filter_map(|p| p.strip_prefix(root).ok())
        .filter(|rel| !rel.as_os_str().is_empty())
        .filter_map(|rel| rel.to_str().map(str::to_owned))
        .collect();
    if rels.is_empty() {
        return true;
    }
    match kestrel_core::git::check_ignored_blocking(root, &rels) {
        Ok(ignored) => ignored.len() < rels.len(),
        Err(_) => true,
    }
}

#[cfg(test)]
mod tests {
    use super::is_internal_vcs_path;
    use std::path::Path;

    #[test]
    fn ignores_svn_and_git_internal_paths() {
        assert!(is_internal_vcs_path(Path::new("/repo/.git/index.lock")));
        assert!(is_internal_vcs_path(Path::new("/repo/.git/HEAD")));
        assert!(is_internal_vcs_path(Path::new("/repo/.svn/wc.db")));
        assert!(!is_internal_vcs_path(Path::new("/repo/node_modules/pkg/index.js")));
        assert!(!is_internal_vcs_path(Path::new("/repo/src/main.rs")));
        assert!(!is_internal_vcs_path(Path::new("/repo/.gitignore")));
    }
}
