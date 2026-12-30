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

type WatcherSlot = Arc<Mutex<Option<(PathBuf, RecommendedWatcher)>>>;

#[derive(Clone)]
pub struct WcWatcher {
    inner: WatcherSlot,
    generation: Arc<AtomicU64>,
    /// Newest requested path: registrations can overlap, and an older one that loses the
    /// race for `inner` must not overwrite the watcher of a newer switch.
    latest: Arc<Mutex<Option<PathBuf>>>,
}

impl Default for WcWatcher {
    fn default() -> Self {
        Self {
            inner: Arc::new(Mutex::new(None)),
            generation: Arc::new(AtomicU64::new(0)),
            latest: Arc::new(Mutex::new(None)),
        }
    }
}

impl WcWatcher {
    pub fn watch(&self, app: AppHandle, path: PathBuf) -> Result<(), String> {
        if let Ok(mut latest) = self.latest.lock() {
            *latest = Some(path.clone());
        }
        let mut guard = self.inner.lock().map_err(|e| e.to_string())?;
        if let Some((current, _)) = guard.as_ref() {
            if current == &path {
                return Ok(());
            }
        }
        let still_latest = self
            .latest
            .lock()
            .map(|latest| latest.as_deref() == Some(path.as_path()))
            .unwrap_or(true);
        if !still_latest {
            return Ok(());
        }
        // Only publish the new generation after both watcher construction and watch()
        // succeed, so a failed switch leaves the old watcher and debounce thread valid.
        let my_generation = self.generation.load(Ordering::SeqCst) + 1;
        let generation = Arc::clone(&self.generation);

        let watched_path = path.clone();
        let slot = Arc::clone(&self.inner);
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
                    // FSEvents reports dropped events as an Other/Rescan event with no paths;
                    // treat it like a path overflow so the UI refreshes instead of going stale.
                    let rescan = event.need_rescan();
                    if !rescan
                        && (event.paths.is_empty()
                            || matches!(
                                event.kind,
                                EventKind::Access(_)
                                    | EventKind::Other
                                    | EventKind::Modify(ModifyKind::Metadata(_))
                            ))
                    {
                        return;
                    }
                    let relevant: Vec<PathBuf> = event
                        .paths
                        .into_iter()
                        .filter(|p| !is_internal_vcs_path(p))
                        .collect();
                    if relevant.is_empty() && !rescan {
                        return;
                    }
                    ensure_top_level_watches(
                        &slot,
                        &generation,
                        my_generation,
                        &watched_path,
                        &relevant,
                    );
                    let should_spawn = {
                        let mut st = match state.lock() {
                            Ok(st) => st,
                            Err(_) => return,
                        };
                        st.seq = st.seq.wrapping_add(1);
                        if rescan {
                            st.overflow = true;
                        }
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
        register_tree(&mut watcher, &path).map_err(|e| e.to_string())?;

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

/// Register the watch for `root`. Windows and macOS have native recursive watches, so one
/// call covers the whole tree. Linux (inotify) needs one watch per directory, so watching
/// the root recursively walks VCS metadata dirs (.git, .svn) that only produce filtered-out
/// events; watch the root non-recursively and each child directory recursively instead.
fn register_tree(watcher: &mut RecommendedWatcher, root: &Path) -> notify::Result<()> {
    if !cfg!(target_os = "linux") {
        return watcher.watch(root, RecursiveMode::Recursive);
    }
    watcher.watch(root, RecursiveMode::NonRecursive)?;
    for dir in top_level_watch_dirs(root) {
        watcher.watch(&dir, RecursiveMode::Recursive)?;
    }
    Ok(())
}

/// Child directories of `root` that need their own recursive watch on Linux.
fn top_level_watch_dirs(root: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(root) else {
        return Vec::new();
    };
    entries
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.path())
        .filter(|path| path.is_dir() && !is_internal_vcs_path(path))
        .collect()
}

/// Directories created directly under `root`: on Linux their subtrees need a new watch.
fn new_top_level_dirs(root: &Path, paths: &[PathBuf]) -> Vec<PathBuf> {
    paths
        .iter()
        .filter(|path| path.parent() == Some(root) && path.is_dir() && !is_internal_vcs_path(path))
        .cloned()
        .collect()
}

/// Add recursive watches for directories newly created directly under the watched root.
fn ensure_top_level_watches(
    slot: &WatcherSlot,
    generation: &Arc<AtomicU64>,
    expected_generation: u64,
    root: &Path,
    paths: &[PathBuf],
) {
    if !cfg!(target_os = "linux") {
        return;
    }
    let dirs = new_top_level_dirs(root, paths);
    if dirs.is_empty() {
        return;
    }
    let slot = Arc::clone(slot);
    let generation = Arc::clone(generation);
    let root = root.to_path_buf();
    // `Watcher::watch` blocks until the watcher's own event loop handles the request, and
    // this is called from that event loop thread, so the watches are added from a new thread.
    std::thread::spawn(move || {
        if generation.load(Ordering::SeqCst) != expected_generation {
            return;
        }
        let Ok(mut guard) = slot.lock() else { return };
        let Some((current, watcher)) = guard.as_mut() else {
            return;
        };
        if *current != root || generation.load(Ordering::SeqCst) != expected_generation {
            return;
        }
        for dir in dirs {
            let _ = watcher.watch(&dir, RecursiveMode::Recursive);
        }
    });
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
    match whimbrel_core::git::check_ignored_blocking(root, &rels) {
        Ok(ignored) => ignored.len() < rels.len(),
        Err(_) => true,
    }
}

#[cfg(test)]
mod tests {
    use super::{
        is_internal_vcs_path, new_top_level_dirs, top_level_watch_dirs,
    };
    use std::path::{Path, PathBuf};

    #[test]
    fn ignores_svn_and_git_internal_paths() {
        assert!(is_internal_vcs_path(Path::new("/repo/.git/index.lock")));
        assert!(is_internal_vcs_path(Path::new("/repo/.git/HEAD")));
        assert!(is_internal_vcs_path(Path::new("/repo/.svn/wc.db")));
        assert!(!is_internal_vcs_path(Path::new("/repo/node_modules/pkg/index.js")));
        assert!(!is_internal_vcs_path(Path::new("/repo/src/main.rs")));
        assert!(!is_internal_vcs_path(Path::new("/repo/.gitignore")));
    }

    fn temp_root(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("whimbrel-watcher-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        root
    }

    #[test]
    fn top_level_watch_dirs_skips_vcs_metadata_dirs() {
        let root = temp_root("top-level");
        for dir in [".git/objects", ".svn/pristine", "src", "node_modules/pkg"] {
            std::fs::create_dir_all(root.join(dir)).unwrap();
        }
        std::fs::write(root.join("Cargo.toml"), "").unwrap();

        let mut dirs = top_level_watch_dirs(&root);
        dirs.sort();
        assert_eq!(dirs, vec![root.join("node_modules"), root.join("src")]);

        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn new_top_level_dirs_only_picks_direct_child_directories() {
        let root = temp_root("created");
        for dir in ["fresh", "fresh/nested", ".git", "existing"] {
            std::fs::create_dir_all(root.join(dir)).unwrap();
        }
        std::fs::write(root.join("notes.txt"), "").unwrap();
        let paths = vec![
            root.join("fresh"),
            root.join("fresh/nested"),
            root.join("existing"),
            root.join("notes.txt"),
            root.join(".git"),
        ];

        assert_eq!(new_top_level_dirs(&root, &paths), vec![root.join("fresh"), root.join("existing")]);

        std::fs::remove_dir_all(&root).unwrap();
    }
}
