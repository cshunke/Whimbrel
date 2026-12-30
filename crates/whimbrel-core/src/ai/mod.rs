mod guide;
mod svn_conflict;
mod tasks;
mod transport;

use crate::models::AiSettings;

pub(crate) fn language_hint(settings: &AiSettings, locale: &str) -> &'static str {
    match settings.language.as_str() {
        "zh-CN" => "Reply in concise Simplified Chinese.",
        "en-US" => "Reply in concise English.",
        _ => {
            if locale.starts_with("zh") {
                "Reply in concise Simplified Chinese."
            } else {
                "Reply in concise English."
            }
        }
    }
}

pub(crate) fn strip_code_fences(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix("```") {
        let after_lang = match rest.find('\n') {
            Some(idx) => &rest[idx + 1..],
            None => rest,
        };
        if let Some(stripped) = after_lang.trim_end().strip_suffix("```") {
            return stripped.trim_end_matches('\r').to_string();
        }
    }
    raw.to_string()
}

pub(crate) use svn_conflict::validate_merged_content;
pub use crate::workspace_fs::{read_repo_file, search_in_repo};
pub use guide::ask_guide;
pub use svn_conflict::merge_svn_conflict;
pub use tasks::{
    generate_commit_message, merge_conflict_code, plan_commit_split, review_diff,
    suggest_conflict_resolution, summarize_changes, CommitSplitGroup,
};
pub use transport::{
    chat_with_tools, chat_with_tools_streaming, list_models, test_connection, AssistantTurn,
    ToolCall, ToolCallFunction,
};
