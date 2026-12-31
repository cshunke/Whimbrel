use crate::error::{Result, SvnError};
use crate::models::{AppSettings, RepoBookmark, Shelf, WorkingCopy, WorkspaceConfig};
use jiff::Timestamp;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub struct ConfigStore {
    path: PathBuf,
    lock: Mutex<()>,
}

impl ConfigStore {
    pub fn new() -> Result<Self> {
        if let Ok(override_path) = std::env::var("WHIMBREL_CONFIG_PATH") {
            let trimmed = override_path.trim();
            if !trimmed.is_empty() {
                let path = PathBuf::from(trimmed);
                if let Some(parent) = path.parent() {
                    if !parent.as_os_str().is_empty() {
                        fs::create_dir_all(parent)?;
                    }
                }
                return Ok(Self {
                    path,
                    lock: Mutex::new(()),
                });
            }
        }
        let base = dirs::data_dir()
            .ok_or_else(|| SvnError::Storage("Cannot resolve application data directory".into()))?;
        let dir = base.join("com.whimbrel.svn");
        fs::create_dir_all(&dir)?;
        Ok(Self {
            path: dir.join("workspace.json"),
            lock: Mutex::new(()),
        })
    }

    pub fn with_path(path: PathBuf) -> Self {
        Self {
            path,
            lock: Mutex::new(()),
        }
    }

    pub fn path(&self) -> &PathBuf {
        &self.path
    }

    fn lock(&self) -> Result<std::sync::MutexGuard<'_, ()>> {
        self.lock
            .lock()
            .map_err(|_| SvnError::Storage("Config lock poisoned".into()))
    }

    fn load_raw(&self) -> Result<WorkspaceConfig> {
        if !self.path.exists() {
            return Ok(WorkspaceConfig::default());
        }
        let raw = fs::read_to_string(&self.path)?;
        serde_json::from_str(&raw).map_err(|e| SvnError::Storage(e.to_string()))
    }

    fn save_raw(&self, config: &WorkspaceConfig) -> Result<()> {
        let data =
            serde_json::to_string_pretty(config).map_err(|e| SvnError::Storage(e.to_string()))?;
        write_atomic(&self.path, data.as_bytes())
    }

    pub fn load(&self) -> Result<WorkspaceConfig> {
        let _guard = self.lock()?;
        self.load_raw()
    }

    pub fn save(&self, config: &WorkspaceConfig) -> Result<()> {
        let _guard = self.lock()?;
        self.save_raw(config)
    }

    /// Atomically load, mutate and persist the config under a single lock.
    pub fn mutate<F>(&self, f: F) -> Result<WorkspaceConfig>
    where
        F: FnOnce(&mut WorkspaceConfig),
    {
        let _guard = self.lock()?;
        let mut cfg = self.load_raw()?;
        f(&mut cfg);
        self.save_raw(&cfg)?;
        Ok(cfg)
    }

    pub fn upsert_working_copy(&self, mut wc: WorkingCopy) -> Result<WorkspaceConfig> {
        let _guard = self.lock()?;
        let mut cfg = self.load_raw()?;
        if let Some(existing) = cfg
            .working_copies
            .iter_mut()
            .find(|item| item.path == wc.path || item.id == wc.id)
        {
            // Keep stable identity/metadata when re-adding or re-checking out the same path.
            if existing.path == wc.path && existing.id != wc.id {
                wc.id = existing.id.clone();
            }
            if wc.group.is_none() {
                wc.group = existing.group.clone();
            }
            if wc.username.is_none() {
                wc.username = existing.username.clone();
            }
            *existing = wc;
        } else {
            cfg.working_copies.push(wc);
        }
        self.save_raw(&cfg)?;
        Ok(cfg)
    }

    pub fn remove_working_copy(&self, id: &str) -> Result<WorkspaceConfig> {
        let _guard = self.lock()?;
        let mut cfg = self.load_raw()?;
        cfg.working_copies.retain(|item| item.id != id);
        self.save_raw(&cfg)?;
        Ok(cfg)
    }

    pub fn upsert_repository(&self, repo: RepoBookmark) -> Result<WorkspaceConfig> {
        let _guard = self.lock()?;
        let mut cfg = self.load_raw()?;
        if let Some(existing) = cfg
            .repositories
            .iter_mut()
            .find(|item| item.url == repo.url || item.id == repo.id)
        {
            *existing = repo;
        } else {
            cfg.repositories.push(repo);
        }
        self.save_raw(&cfg)?;
        Ok(cfg)
    }

    pub fn remove_repository(&self, id: &str) -> Result<WorkspaceConfig> {
        let _guard = self.lock()?;
        let mut cfg = self.load_raw()?;
        cfg.repositories.retain(|item| item.id != id);
        self.save_raw(&cfg)?;
        Ok(cfg)
    }

    pub fn push_commit_message(&self, msg: &str) -> Result<WorkspaceConfig> {
        let _guard = self.lock()?;
        let trimmed = msg.trim();
        let mut cfg = self.load_raw()?;
        if !trimmed.is_empty() {
            cfg.recent_commit_messages.retain(|m| m != trimmed);
            cfg.recent_commit_messages.insert(0, trimmed.to_string());
            cfg.recent_commit_messages.truncate(30);
            self.save_raw(&cfg)?;
        }
        Ok(cfg)
    }

    pub fn update_settings(&self, settings: AppSettings) -> Result<WorkspaceConfig> {
        let _guard = self.lock()?;
        let mut cfg = self.load_raw()?;
        cfg.settings = settings;
        self.save_raw(&cfg)?;
        Ok(cfg)
    }

    pub fn add_group(&self, kind: &str, name: &str) -> Result<WorkspaceConfig> {
        let _guard = self.lock()?;
        let trimmed = name.trim();
        let mut cfg = self.load_raw()?;
        if !trimmed.is_empty() {
            let list = if kind == "repo" {
                &mut cfg.repo_groups
            } else {
                &mut cfg.wc_groups
            };
            if !list.iter().any(|g| g == trimmed) {
                list.push(trimmed.to_string());
                self.save_raw(&cfg)?;
            }
        }
        Ok(cfg)
    }

    pub fn rename_group(&self, kind: &str, old_name: &str, new_name: &str) -> Result<WorkspaceConfig> {
        let _guard = self.lock()?;
        let trimmed = new_name.trim();
        let mut cfg = self.load_raw()?;
        if !trimmed.is_empty() && old_name != trimmed {
            if kind == "repo" {
                cfg.repo_groups.retain(|g| g != trimmed);
                for g in &mut cfg.repo_groups {
                    if g == old_name {
                        *g = trimmed.to_string();
                    }
                }
                for repo in &mut cfg.repositories {
                    if repo.group.as_deref() == Some(old_name) {
                        repo.group = Some(trimmed.to_string());
                    }
                }
            } else {
                cfg.wc_groups.retain(|g| g != trimmed);
                for g in &mut cfg.wc_groups {
                    if g == old_name {
                        *g = trimmed.to_string();
                    }
                }
                for wc in &mut cfg.working_copies {
                    if wc.group.as_deref() == Some(old_name) {
                        wc.group = Some(trimmed.to_string());
                    }
                }
            }
            self.save_raw(&cfg)?;
        }
        Ok(cfg)
    }

    pub fn delete_group(&self, kind: &str, name: &str) -> Result<WorkspaceConfig> {
        let _guard = self.lock()?;
        let mut cfg = self.load_raw()?;
        if kind == "repo" {
            cfg.repo_groups.retain(|g| g != name);
            for repo in &mut cfg.repositories {
                if repo.group.as_deref() == Some(name) {
                    repo.group = None;
                }
            }
        } else {
            cfg.wc_groups.retain(|g| g != name);
            for wc in &mut cfg.working_copies {
                if wc.group.as_deref() == Some(name) {
                    wc.group = None;
                }
            }
        }
        self.save_raw(&cfg)?;
        Ok(cfg)
    }

    pub fn shelves_dir(&self) -> PathBuf {
        self.path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join("shelves")
    }

    fn shelves_index_path(&self) -> PathBuf {
        self.path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .join("shelves.json")
    }

    fn read_shelves(&self) -> Result<Vec<Shelf>> {
        let path = self.shelves_index_path();
        if !path.exists() {
            return Ok(Vec::new());
        }
        let raw = fs::read_to_string(path)?;
        serde_json::from_str::<Vec<Shelf>>(&raw).map_err(|e| SvnError::Storage(e.to_string()))
    }

    fn write_shelves(&self, shelves: &[Shelf]) -> Result<()> {
        let data = serde_json::to_string_pretty(shelves)
            .map_err(|e| SvnError::Storage(e.to_string()))?;
        write_atomic(&self.shelves_index_path(), data.as_bytes())
    }

    pub fn list_shelves(&self, wc_path: Option<&str>) -> Vec<Shelf> {
        let mut shelves = self.read_shelves().unwrap_or_default();
        if let Some(wc) = wc_path {
            shelves.retain(|s| s.wc_path == wc);
        }
        shelves.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        shelves
    }

    pub fn create_shelf(
        &self,
        wc_path: &str,
        name: &str,
        paths: Vec<String>,
        patch: &str,
    ) -> Result<Shelf> {
        let _guard = self.lock()?;
        let dir = self.shelves_dir();
        fs::create_dir_all(&dir)?;
        let display_name = if name.trim().is_empty() {
            format!("Shelf {}", Timestamp::now().strftime("%Y-%m-%d %H:%M:%S"))
        } else {
            name.trim().to_string()
        };
        let shelf = Shelf {
            id: uuid::Uuid::new_v4().to_string(),
            name: display_name,
            wc_path: wc_path.to_string(),
            created_at: Timestamp::now().to_string(),
            paths,
        };
        let mut shelves = self.read_shelves()?;
        shelves.push(shelf.clone());
        let patch_path = dir.join(format!("{}.patch", shelf.id));
        write_atomic(&patch_path, patch.as_bytes())?;
        if let Err(err) = self.write_shelves(&shelves) {
            let _ = fs::remove_file(&patch_path);
            return Err(err);
        }
        Ok(shelf)
    }

    fn validate_shelf_id(shelf_id: &str) -> Result<()> {
        if shelf_id.is_empty()
            || !shelf_id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        {
            return Err(SvnError::Storage("Invalid shelf id".into()));
        }
        Ok(())
    }

    pub fn read_shelf_patch(&self, shelf_id: &str) -> Result<String> {
        Self::validate_shelf_id(shelf_id)?;
        let _guard = self.lock()?;
        let shelves = self.read_shelves()?;
        if !shelves.iter().any(|s| s.id == shelf_id) {
            return Err(SvnError::Storage("Shelf not found".into()));
        }
        let path = self.shelves_dir().join(format!("{shelf_id}.patch"));
        fs::read_to_string(path).map_err(|e| SvnError::Storage(e.to_string()))
    }

    pub fn delete_shelf(&self, shelf_id: &str) -> Result<()> {
        Self::validate_shelf_id(shelf_id)?;
        let _guard = self.lock()?;
        let mut shelves = self.read_shelves()?;
        if !shelves.iter().any(|s| s.id == shelf_id) {
            return Err(SvnError::Storage("Shelf not found".into()));
        }
        shelves.retain(|s| s.id != shelf_id);
        self.write_shelves(&shelves)?;
        let path = self.shelves_dir().join(format!("{shelf_id}.patch"));
        let _ = fs::remove_file(path);
        Ok(())
    }

    pub fn set_working_copy_group(
        &self,
        id: &str,
        group: Option<String>,
    ) -> Result<WorkspaceConfig> {
        let _guard = self.lock()?;
        let mut cfg = self.load_raw()?;
        let normalized = group.filter(|s| !s.trim().is_empty()).map(|s| s.trim().to_string());
        if let Some(ref g) = normalized {
            if !cfg.wc_groups.iter().any(|x| x == g) {
                cfg.wc_groups.push(g.clone());
            }
        }
        if let Some(wc) = cfg.working_copies.iter_mut().find(|w| w.id == id) {
            wc.group = normalized;
        }
        self.save_raw(&cfg)?;
        Ok(cfg)
    }

    pub fn set_repository_group(
        &self,
        id: &str,
        group: Option<String>,
    ) -> Result<WorkspaceConfig> {
        let _guard = self.lock()?;
        let mut cfg = self.load_raw()?;
        let normalized = group.filter(|s| !s.trim().is_empty()).map(|s| s.trim().to_string());
        if let Some(ref g) = normalized {
            if !cfg.repo_groups.iter().any(|x| x == g) {
                cfg.repo_groups.push(g.clone());
            }
        }
        if let Some(repo) = cfg.repositories.iter_mut().find(|r| r.id == id) {
            repo.group = normalized;
        }
        self.save_raw(&cfg)?;
        Ok(cfg)
    }

    pub fn reorder_working_copy(
        &self,
        id: &str,
        group: Option<String>,
        before_id: Option<String>,
    ) -> Result<WorkspaceConfig> {
        let _guard = self.lock()?;
        let mut cfg = self.load_raw()?;
        let normalized = normalize_group(group);
        if let Some(ref g) = normalized {
            if !cfg.wc_groups.iter().any(|x| x == g) {
                cfg.wc_groups.push(g.clone());
            }
        }
        if let Some(index) = cfg.working_copies.iter().position(|w| w.id == id) {
            let mut item = cfg.working_copies.remove(index);
            item.group = normalized;
            let before = before_id.as_deref().filter(|b| *b != id);
            let insert_at = before
                .and_then(|bid| cfg.working_copies.iter().position(|w| w.id == bid))
                .unwrap_or(cfg.working_copies.len());
            cfg.working_copies.insert(insert_at, item);
        }
        self.save_raw(&cfg)?;
        Ok(cfg)
    }

    pub fn reorder_repository(
        &self,
        id: &str,
        group: Option<String>,
        before_id: Option<String>,
    ) -> Result<WorkspaceConfig> {
        let _guard = self.lock()?;
        let mut cfg = self.load_raw()?;
        let normalized = normalize_group(group);
        if let Some(ref g) = normalized {
            if !cfg.repo_groups.iter().any(|x| x == g) {
                cfg.repo_groups.push(g.clone());
            }
        }
        if let Some(index) = cfg.repositories.iter().position(|r| r.id == id) {
            let mut item = cfg.repositories.remove(index);
            item.group = normalized;
            let before = before_id.as_deref().filter(|b| *b != id);
            let insert_at = before
                .and_then(|bid| cfg.repositories.iter().position(|r| r.id == bid))
                .unwrap_or(cfg.repositories.len());
            cfg.repositories.insert(insert_at, item);
        }
        self.save_raw(&cfg)?;
        Ok(cfg)
    }

    pub fn reorder_group(
        &self,
        kind: &str,
        name: &str,
        before_name: Option<String>,
    ) -> Result<WorkspaceConfig> {
        let _guard = self.lock()?;
        let mut cfg = self.load_raw()?;
        let mut changed = false;
        if kind == "repo" {
            let mut ordered = cfg.repo_groups.clone();
            for repo in &cfg.repositories {
                if let Some(g) = &repo.group {
                    if !ordered.iter().any(|x| x == g) {
                        ordered.push(g.clone());
                    }
                }
            }
            if reorder_group_name(&mut ordered, name, before_name.as_deref()) {
                cfg.repo_groups = ordered;
                changed = true;
            }
        } else {
            let mut ordered = cfg.wc_groups.clone();
            for wc in &cfg.working_copies {
                if let Some(g) = &wc.group {
                    if !ordered.iter().any(|x| x == g) {
                        ordered.push(g.clone());
                    }
                }
            }
            if reorder_group_name(&mut ordered, name, before_name.as_deref()) {
                cfg.wc_groups = ordered;
                changed = true;
            }
        }
        if changed {
            self.save_raw(&cfg)?;
        }
        Ok(cfg)
    }
}

fn normalize_group(group: Option<String>) -> Option<String> {
    group
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn reorder_group_name(groups: &mut Vec<String>, name: &str, before_name: Option<&str>) -> bool {
    let Some(index) = groups.iter().position(|g| g == name) else {
        return false;
    };
    let item = groups.remove(index);
    let before = before_name.filter(|b| *b != name);
    let insert_at = before
        .and_then(|b| groups.iter().position(|g| g == b))
        .unwrap_or(groups.len());
    groups.insert(insert_at, item);
    true
}

fn write_atomic(path: &Path, data: &[u8]) -> Result<()> {
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(parent)?;
    let tmp = parent.join(format!(".{}.tmp", uuid::Uuid::new_v4()));
    {
        use std::io::Write;
        let mut file = fs::File::create(&tmp)?;
        file.write_all(data)?;
        file.sync_all()?;
    }
    if let Err(err) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(err.into());
    }
    Ok(())
}


#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mutate_is_atomic_and_shelves_write_patch_before_index() {
        let dir = tempfile::tempdir().unwrap();
        let store = ConfigStore::with_path(dir.path().join("workspace.json"));
        let cfg = store
            .mutate(|cfg| {
                cfg.settings.theme = "dark".into();
            })
            .unwrap();
        assert_eq!(cfg.settings.theme, "dark");
        assert_eq!(store.load().unwrap().settings.theme, "dark");

        let shelf = store
            .create_shelf("/wc", "demo", vec!["a.txt".into()], "diff --git a/a.txt b/a.txt\n")
            .unwrap();
        let listed = store.list_shelves(Some("/wc"));
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].id, shelf.id);
        assert!(store.shelves_dir().join(format!("{}.patch", shelf.id)).exists());
        store.delete_shelf(&shelf.id).unwrap();
        assert!(store.list_shelves(None).is_empty());
    }

    fn test_wc(id: &str, group: Option<&str>) -> WorkingCopy {
        WorkingCopy {
            kind: crate::models::VcsKind::Svn,
            id: id.into(),
            name: id.into(),
            path: format!("/tmp/{id}"),
            url: String::new(),
            repo_root: String::new(),
            revision: 0,
            username: None,
            group: group.map(str::to_string),
        }
    }

    fn test_repo(id: &str, group: Option<&str>) -> RepoBookmark {
        RepoBookmark {
            id: id.into(),
            name: id.into(),
            url: format!("file:///tmp/{id}"),
            username: None,
            group: group.map(str::to_string),
        }
    }

    #[test]
    fn reorder_moves_items_between_groups_and_positions() {
        let dir = tempfile::tempdir().unwrap();
        let store = ConfigStore::with_path(dir.path().join("workspace.json"));
        store
            .mutate(|cfg| {
                cfg.wc_groups = vec!["G1".into()];
                cfg.working_copies = vec![
                    test_wc("a", Some("G1")),
                    test_wc("b", Some("G1")),
                    test_wc("c", Some("G2")),
                ];
                cfg.repositories = vec![
                    test_repo("r1", Some("RG")),
                    test_repo("r2", None),
                    test_repo("r3", Some("RG")),
                ];
            })
            .unwrap();

        // Move c into G1 just before b.
        let cfg = store
            .reorder_working_copy("c", Some(" G1 ".into()), Some("b".into()))
            .unwrap();
        let ids: Vec<&str> = cfg.working_copies.iter().map(|w| w.id.as_str()).collect();
        assert_eq!(ids, vec!["a", "c", "b"]);
        assert_eq!(cfg.working_copies[1].group.as_deref(), Some("G1"));
        assert_eq!(cfg.working_copies[2].group.as_deref(), Some("G1"));
        assert_eq!(store.load().unwrap().working_copies[1].id, "c");

        // Append to a new group: the group is created and the item lands last.
        let cfg = store.reorder_working_copy("a", Some("G3".into()), None).unwrap();
        let ids: Vec<&str> = cfg.working_copies.iter().map(|w| w.id.as_str()).collect();
        assert_eq!(ids, vec!["c", "b", "a"]);
        assert!(cfg.wc_groups.contains(&"G3".to_string()));
        assert_eq!(cfg.working_copies[2].group.as_deref(), Some("G3"));

        // Reorder repositories within a group, then move one back to ungrouped.
        let cfg = store
            .reorder_repository("r3", Some("RG".into()), Some("r1".into()))
            .unwrap();
        let ids: Vec<&str> = cfg.repositories.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids, vec!["r3", "r1", "r2"]);
        let cfg = store.reorder_repository("r1", None, None).unwrap();
        let ids: Vec<&str> = cfg.repositories.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids, vec!["r3", "r2", "r1"]);
        assert_eq!(cfg.repositories[2].group, None);
    }

    #[test]
    fn reorder_group_persists_implicit_groups_and_new_order() {
        let dir = tempfile::tempdir().unwrap();
        let store = ConfigStore::with_path(dir.path().join("workspace.json"));
        store
            .mutate(|cfg| {
                cfg.wc_groups = vec!["G1".into(), "G2".into()];
                cfg.working_copies = vec![
                    test_wc("a", Some("G1")),
                    test_wc("b", Some("G2")),
                    test_wc("c", Some("G3")),
                ];
                cfg.repo_groups = vec!["RG1".into(), "RG2".into()];
                cfg.repositories = vec![
                    test_repo("r1", Some("RG1")),
                    test_repo("r2", Some("RG2")),
                ];
            })
            .unwrap();

        // G3 exists only on a working copy; moving it before G2 materializes it.
        let cfg = store
            .reorder_group("wc", "G3", Some("G2".into()))
            .unwrap();
        assert_eq!(cfg.wc_groups, vec!["G1", "G3", "G2"]);

        // Append G1 to the end.
        let cfg = store.reorder_group("wc", "G1", None).unwrap();
        assert_eq!(cfg.wc_groups, vec!["G3", "G2", "G1"]);
        assert_eq!(store.load().unwrap().wc_groups, vec!["G3", "G2", "G1"]);

        // Repository groups follow the same rule.
        let cfg = store
            .reorder_group("repo", "RG2", Some("RG1".into()))
            .unwrap();
        assert_eq!(cfg.repo_groups, vec!["RG2", "RG1"]);
    }
}
