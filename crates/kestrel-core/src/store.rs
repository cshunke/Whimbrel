use crate::error::{Result, SvnError};
use crate::models::{AppSettings, RepoBookmark, Shelf, WorkingCopy, WorkspaceConfig};
use chrono::Utc;
use std::fs;
use std::path::{Path, PathBuf};

pub struct ConfigStore {
    path: PathBuf,
}

impl ConfigStore {
    pub fn new() -> Result<Self> {
        let base = dirs::data_dir()
            .ok_or_else(|| SvnError::Storage("Cannot resolve application data directory".into()))?;
        let dir = base.join("com.kestrel.svn");
        fs::create_dir_all(&dir)?;
        Ok(Self {
            path: dir.join("workspace.json"),
        })
    }

    pub fn with_path(path: PathBuf) -> Self {
        Self { path }
    }

    pub fn path(&self) -> &PathBuf {
        &self.path
    }

    pub fn load(&self) -> Result<WorkspaceConfig> {
        if !self.path.exists() {
            return Ok(WorkspaceConfig::default());
        }
        let raw = fs::read_to_string(&self.path)?;
        serde_json::from_str(&raw).map_err(|e| SvnError::Storage(e.to_string()))
    }

    pub fn save(&self, config: &WorkspaceConfig) -> Result<()> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent)?;
        }
        let data =
            serde_json::to_string_pretty(config).map_err(|e| SvnError::Storage(e.to_string()))?;
        fs::write(&self.path, data)?;
        Ok(())
    }

    pub fn upsert_working_copy(&self, wc: WorkingCopy) -> Result<WorkspaceConfig> {
        let mut cfg = self.load()?;
        if let Some(existing) = cfg
            .working_copies
            .iter_mut()
            .find(|item| item.path == wc.path || item.id == wc.id)
        {
            *existing = wc;
        } else {
            cfg.working_copies.push(wc);
        }
        self.save(&cfg)?;
        Ok(cfg)
    }

    pub fn remove_working_copy(&self, id: &str) -> Result<WorkspaceConfig> {
        let mut cfg = self.load()?;
        cfg.working_copies.retain(|item| item.id != id);
        self.save(&cfg)?;
        Ok(cfg)
    }

    pub fn upsert_repository(&self, repo: RepoBookmark) -> Result<WorkspaceConfig> {
        let mut cfg = self.load()?;
        if let Some(existing) = cfg
            .repositories
            .iter_mut()
            .find(|item| item.url == repo.url || item.id == repo.id)
        {
            *existing = repo;
        } else {
            cfg.repositories.push(repo);
        }
        self.save(&cfg)?;
        Ok(cfg)
    }

    pub fn remove_repository(&self, id: &str) -> Result<WorkspaceConfig> {
        let mut cfg = self.load()?;
        cfg.repositories.retain(|item| item.id != id);
        self.save(&cfg)?;
        Ok(cfg)
    }

    pub fn push_commit_message(&self, msg: &str) -> Result<WorkspaceConfig> {
        let trimmed = msg.trim();
        let mut cfg = self.load()?;
        if !trimmed.is_empty() {
            cfg.recent_commit_messages.retain(|m| m != trimmed);
            cfg.recent_commit_messages.insert(0, trimmed.to_string());
            cfg.recent_commit_messages.truncate(30);
            self.save(&cfg)?;
        }
        Ok(cfg)
    }

    pub fn update_settings(&self, settings: AppSettings) -> Result<WorkspaceConfig> {
        let mut cfg = self.load()?;
        cfg.settings = settings;
        self.save(&cfg)?;
        Ok(cfg)
    }

    pub fn add_group(&self, kind: &str, name: &str) -> Result<WorkspaceConfig> {
        let trimmed = name.trim();
        let mut cfg = self.load()?;
        if !trimmed.is_empty() {
            let list = if kind == "repo" {
                &mut cfg.repo_groups
            } else {
                &mut cfg.wc_groups
            };
            if !list.iter().any(|g| g == trimmed) {
                list.push(trimmed.to_string());
                self.save(&cfg)?;
            }
        }
        Ok(cfg)
    }

    pub fn rename_group(&self, kind: &str, old_name: &str, new_name: &str) -> Result<WorkspaceConfig> {
        let trimmed = new_name.trim();
        let mut cfg = self.load()?;
        if !trimmed.is_empty() && old_name != trimmed {
            if kind == "repo" {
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
            self.save(&cfg)?;
        }
        Ok(cfg)
    }

    pub fn delete_group(&self, kind: &str, name: &str) -> Result<WorkspaceConfig> {
        let mut cfg = self.load()?;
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
        self.save(&cfg)?;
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

    fn read_shelves(&self) -> Vec<Shelf> {
        let path = self.shelves_index_path();
        fs::read_to_string(path)
            .ok()
            .and_then(|raw| serde_json::from_str::<Vec<Shelf>>(&raw).ok())
            .unwrap_or_default()
    }

    fn write_shelves(&self, shelves: &[Shelf]) -> Result<()> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent)?;
        }
        let data = serde_json::to_string_pretty(shelves)
            .map_err(|e| SvnError::Storage(e.to_string()))?;
        fs::write(self.shelves_index_path(), data)?;
        Ok(())
    }

    pub fn list_shelves(&self, wc_path: Option<&str>) -> Vec<Shelf> {
        let mut shelves = self.read_shelves();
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
        let dir = self.shelves_dir();
        fs::create_dir_all(&dir)?;
        let display_name = if name.trim().is_empty() {
            format!("Shelf {}", Utc::now().format("%Y-%m-%d %H:%M:%S"))
        } else {
            name.trim().to_string()
        };
        let shelf = Shelf {
            id: uuid::Uuid::new_v4().to_string(),
            name: display_name,
            wc_path: wc_path.to_string(),
            created_at: Utc::now().to_rfc3339(),
            paths,
        };
        fs::write(dir.join(format!("{}.patch", shelf.id)), patch)?;
        let mut shelves = self.read_shelves();
        shelves.push(shelf.clone());
        self.write_shelves(&shelves)?;
        Ok(shelf)
    }

    pub fn read_shelf_patch(&self, shelf_id: &str) -> Result<String> {
        let path = self.shelves_dir().join(format!("{shelf_id}.patch"));
        fs::read_to_string(path).map_err(|e| SvnError::Storage(e.to_string()))
    }

    pub fn delete_shelf(&self, shelf_id: &str) -> Result<()> {
        let mut shelves = self.read_shelves();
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
        let mut cfg = self.load()?;
        let normalized = group.filter(|s| !s.trim().is_empty()).map(|s| s.trim().to_string());
        if let Some(ref g) = normalized {
            if !cfg.wc_groups.iter().any(|x| x == g) {
                cfg.wc_groups.push(g.clone());
            }
        }
        if let Some(wc) = cfg.working_copies.iter_mut().find(|w| w.id == id) {
            wc.group = normalized;
        }
        self.save(&cfg)?;
        Ok(cfg)
    }

    pub fn set_repository_group(
        &self,
        id: &str,
        group: Option<String>,
    ) -> Result<WorkspaceConfig> {
        let mut cfg = self.load()?;
        let normalized = group.filter(|s| !s.trim().is_empty()).map(|s| s.trim().to_string());
        if let Some(ref g) = normalized {
            if !cfg.repo_groups.iter().any(|x| x == g) {
                cfg.repo_groups.push(g.clone());
            }
        }
        if let Some(repo) = cfg.repositories.iter_mut().find(|r| r.id == id) {
            repo.group = normalized;
        }
        self.save(&cfg)?;
        Ok(cfg)
    }
}
