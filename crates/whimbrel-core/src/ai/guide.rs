use super::transport::chat_completion;
use crate::error::Result;
use crate::models::AiSettings;

/// One-shot Guide turn. The feature index and contract are built on the frontend
/// (the single source of truth for UI labels), then sent as system/user prompts.
pub async fn ask_guide(
    settings: &AiSettings,
    api_key: Option<&str>,
    http_proxy: Option<&str>,
    system_prompt: &str,
    user_prompt: &str,
) -> Result<String> {
    chat_completion(settings, api_key, http_proxy, system_prompt, user_prompt, 0.2, 30).await
}
