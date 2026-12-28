use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VcsKind {
    #[default]
    Svn,
    Git,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkingCopy {
    #[serde(default)]
    pub kind: VcsKind,
    pub id: String,
    pub name: String,
    pub path: String,
    pub url: String,
    pub repo_root: String,
    pub revision: i64,
    pub username: Option<String>,
    #[serde(default)]
    pub group: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoBookmark {
    pub id: String,
    pub name: String,
    pub url: String,
    pub username: Option<String>,
    #[serde(default)]
    pub group: Option<String>,
}

fn default_locale() -> String {
    "system".into()
}

fn default_theme() -> String {
    "system".into()
}

fn default_true() -> bool {
    true
}

fn default_diff_mode() -> String {
    "split".into()
}

fn default_view_mode() -> String {
    "flat".into()
}

fn default_font_size() -> u8 {
    13
}

fn default_ui_font_size() -> u8 {
    14
}

fn default_line_height() -> f32 {
    1.55
}

fn default_accent() -> String {
    "blue".into()
}

fn default_icon_style() -> String {
    "auto".into()
}

fn default_git_pull_mode() -> String {
    "ff-only".into()
}

fn default_global_ignores() -> Vec<String> {
    vec![
        ".DS_Store".into(),
        "*.swp".into(),
        "*~".into(),
        "*.pyc".into(),
        "__pycache__".into(),
        "node_modules".into(),
        "target".into(),
        "dist".into(),
        "*.xcuserdata".into(),
    ]
}

fn default_log_limit() -> u32 {
    100
}

fn default_ai_endpoint() -> String {
    "https://api.openai.com/v1".into()
}

fn default_ai_model() -> String {
    String::new()
}

fn default_ai_lang() -> String {
    "auto".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettings {
    #[serde(default = "default_ai_endpoint")]
    pub endpoint: String,
    #[serde(default = "default_ai_model")]
    pub model: String,
    #[serde(default = "default_ai_lang")]
    pub language: String, // "auto" | "zh-CN" | "en-US"
    #[serde(default)]
    pub prompt_commit: String,
    #[serde(default)]
    pub prompt_review: String,
    #[serde(default)]
    pub prompt_summary: String,
    #[serde(default)]
    pub prompt_conflict: String,
}

impl Default for AiSettings {
    fn default() -> Self {
        Self {
            endpoint: default_ai_endpoint(),
            model: default_ai_model(),
            language: default_ai_lang(),
            prompt_commit: String::new(),
            prompt_review: String::new(),
            prompt_summary: String::new(),
            prompt_conflict: String::new(),
        }
    }
}

fn default_editor() -> Option<String> {
    None
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default)]
    pub svn_binary: Option<String>,
    #[serde(default)]
    pub git_binary: Option<String>,
    #[serde(default = "default_git_pull_mode")]
    pub git_pull_mode: String, // "ff-only" | "merge" | "rebase"
    #[serde(default)]
    pub git_auto_prune: bool,
    #[serde(default)]
    pub external_diff_tool: Option<String>,
    #[serde(default)]
    pub external_merge_tool: Option<String>,
    #[serde(default)]
    pub terminal_app: Option<String>,
    #[serde(default = "default_editor")]
    pub editor_command: Option<String>,
    #[serde(default = "default_theme")]
    pub theme: String, // "system" | "light" | "dark"
    #[serde(default = "default_accent")]
    pub accent_color: String, // "blue" | "amber" | "emerald" | "violet" | "rose" | "slate"
    #[serde(default = "default_icon_style")]
    pub icon_style: String, // "auto" | "light" | "dark"
    #[serde(default = "default_locale")]
    pub locale: String, // "system" | "zh-CN" | "en-US"
    #[serde(default = "default_true")]
    pub auto_watch: bool,
    #[serde(default = "default_view_mode")]
    pub default_view_mode: String, // "flat" | "tree"
    #[serde(default = "default_diff_mode")]
    pub default_diff_mode: String, // "split" | "unified"
    #[serde(default = "default_font_size")]
    pub font_size: u8,
    #[serde(default = "default_ui_font_size")]
    pub ui_font_size: u8,
    #[serde(default = "default_line_height")]
    pub code_line_height: f32,
    #[serde(default)]
    pub http_proxy: Option<String>,
    #[serde(default)]
    pub diff_ignore_whitespace: bool,
    #[serde(default = "default_log_limit")]
    pub default_log_limit: u32,
    #[serde(default = "default_true")]
    pub trust_server_cert: bool,
    #[serde(default = "default_global_ignores")]
    pub global_ignores: Vec<String>,
    #[serde(default)]
    pub auto_open_transcript_on_error: bool,
    #[serde(default)]
    pub ai: AiSettings,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            svn_binary: None,
            git_binary: None,
            git_pull_mode: default_git_pull_mode(),
            git_auto_prune: false,
            external_diff_tool: None,
            external_merge_tool: None,
            terminal_app: None,
            editor_command: None,
            theme: "system".into(),
            accent_color: default_accent(),
            icon_style: default_icon_style(),
            locale: default_locale(),
            auto_watch: true,
            default_view_mode: default_view_mode(),
            default_diff_mode: default_diff_mode(),
            font_size: default_font_size(),
            ui_font_size: default_ui_font_size(),
            code_line_height: default_line_height(),
            http_proxy: None,
            diff_ignore_whitespace: false,
            default_log_limit: default_log_limit(),
            trust_server_cert: true,
            global_ignores: default_global_ignores(),
            auto_open_transcript_on_error: false,
            ai: AiSettings::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceConfig {
    #[serde(default)]
    pub working_copies: Vec<WorkingCopy>,
    #[serde(default)]
    pub repositories: Vec<RepoBookmark>,
    #[serde(default)]
    pub wc_groups: Vec<String>,
    #[serde(default)]
    pub repo_groups: Vec<String>,
    #[serde(default)]
    pub recent_commit_messages: Vec<String>,
    #[serde(default)]
    pub settings: AppSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SvnInfo {
    pub path: String,
    pub url: String,
    pub repo_root: String,
    pub repo_uuid: String,
    pub revision: i64,
    pub last_changed_rev: i64,
    pub last_changed_author: String,
    pub last_changed_date: String,
    pub node_kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LockInfo {
    pub owner: String,
    pub comment: Option<String>,
    pub created: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusEntry {
    pub path: String,
    pub item_status: String,
    pub props_status: String,
    pub revision: Option<i64>,
    pub copied: bool,
    pub tree_conflicted: bool,
    pub changelist: Option<String>,
    pub lock: Option<LockInfo>,
    pub is_dir: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogPath {
    pub action: String,
    pub kind: Option<String>,
    pub path: String,
    pub copyfrom_path: Option<String>,
    pub copyfrom_rev: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogEntry {
    pub revision: i64,
    pub author: String,
    pub date: String,
    pub message: String,
    pub paths: Vec<LogPath>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoListEntry {
    pub kind: String, // "file" | "dir"
    pub name: String,
    pub url: String,
    pub size: Option<u64>,
    pub commit_rev: i64,
    pub commit_author: String,
    pub commit_date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlameLine {
    pub line_number: usize,
    pub revision: Option<i64>,
    pub author: String,
    pub date: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffResult {
    pub path: String,
    pub is_binary: bool,
    pub is_image: bool,
    #[serde(default)]
    pub is_unchanged: bool,
    #[serde(default)]
    pub plain_content: Option<String>,
    pub unified_diff: String,
    pub base_image_data_url: Option<String>,
    pub working_image_data_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptEntry {
    pub id: String,
    pub timestamp: String,
    pub command: String,
    pub cwd: Option<String>,
    pub exit_code: Option<i32>,
    pub duration_ms: u64,
    pub stdout: String,
    pub stderr: String,
    pub ok: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SvnProperty {
    pub name: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Credentials {
    pub username: String,
    pub password: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HygieneIssue {
    pub path: String,
    pub rule: String,
    pub line: Option<usize>,
    #[serde(default)]
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Shelf {
    pub id: String,
    pub name: String,
    pub wc_path: String,
    pub created_at: String,
    pub paths: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WcHealth {
    pub path: String,
    pub url: String,
    pub repo_root: String,
    pub revision: i64,
    pub last_changed_rev: i64,
    pub last_changed_author: String,
    pub last_changed_date: String,
    pub modified: usize,
    pub added: usize,
    pub deleted: usize,
    pub conflicted: usize,
    pub missing: usize,
    pub unversioned: usize,
    pub locked: usize,
    pub mixed_revisions: bool,
    pub svnversion: Option<String>,
}
