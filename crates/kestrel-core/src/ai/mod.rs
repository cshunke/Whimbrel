mod guide;
mod svn_conflict;
mod tasks;
mod transport;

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
