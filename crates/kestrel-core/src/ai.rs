use crate::error::{Result, SvnError};
use crate::models::AiSettings;
use serde::{Deserialize, Serialize};

#[derive(Serialize)]
struct ChatRequest {
    model: String,
    messages: Vec<ChatMessage>,
    temperature: f32,
}

#[derive(Serialize)]
struct ChatMessage {
    role: &'static str,
    content: String,
}

#[derive(Deserialize)]
struct ChatResponse {
    choices: Vec<ChatChoice>,
}

#[derive(Deserialize)]
struct ChatChoice {
    message: ChatChoiceMessage,
}

#[derive(Deserialize)]
struct ChatChoiceMessage {
    content: String,
}

fn chat_url(settings: &AiSettings) -> Result<String> {
    let endpoint = settings.endpoint.trim().trim_end_matches('/');
    if endpoint.is_empty() {
        return Err(SvnError::Storage(
            "AI endpoint is not configured. Open Settings → AI to configure it.".into(),
        ));
    }
    if endpoint.ends_with("/chat/completions") {
        Ok(endpoint.to_string())
    } else {
        Ok(format!("{endpoint}/chat/completions"))
    }
}

fn require_model(settings: &AiSettings) -> Result<String> {
    let model = settings.model.trim();
    if model.is_empty() {
        return Err(SvnError::Storage(
            "AI model is not selected. Choose one in Settings → AI.".into(),
        ));
    }
    Ok(model.to_string())
}

fn language_hint(settings: &AiSettings, locale: &str) -> &'static str {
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

fn resolve_prompt(custom: &str, default_prompt: &str, lang: &str) -> String {
    let c = custom.trim();
    if c.is_empty() {
        return default_prompt.to_string();
    }
    if c.contains("{lang}") {
        c.replace("{lang}", lang)
    } else {
        format!("{c}\n{lang}")
    }
}

fn truncate_utf8(text: &str, max_bytes: usize) -> String {
    if text.len() <= max_bytes {
        return text.to_string();
    }
    let mut end = max_bytes;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}\n... [truncated]", &text[..end])
}

async fn chat_completion(
    settings: &AiSettings,
    api_key: Option<&str>,
    http_proxy: Option<&str>,
    system_prompt: &str,
    user_prompt: &str,
    temperature: f32,
    timeout_secs: u64,
) -> Result<String> {
    let url = chat_url(settings)?;
    let model = require_model(settings)?;

    let req_body = ChatRequest {
        model,
        messages: vec![
            ChatMessage {
                role: "system",
                content: system_prompt.to_string(),
            },
            ChatMessage {
                role: "user",
                content: user_prompt.to_string(),
            },
        ],
        temperature,
    };

    let mut builder =
        reqwest::Client::builder().timeout(std::time::Duration::from_secs(timeout_secs));
    if let Some(proxy_url) = http_proxy.filter(|s| !s.trim().is_empty()) {
        if let Ok(p) = reqwest::Proxy::all(proxy_url.trim()) {
            builder = builder.proxy(p);
        }
    }
    let client = builder.build().map_err(|e| SvnError::CommandFailed {
        code: None,
        stderr: format!("HTTP client error: {e}"),
    })?;

    let mut req = client.post(&url).json(&req_body);
    if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
        req = req.bearer_auth(key.trim());
    }

    let resp = req.send().await.map_err(|e| SvnError::CommandFailed {
        code: None,
        stderr: format!("AI request failed: {e}"),
    })?;

    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(SvnError::CommandFailed {
            code: Some(status.as_u16() as i32),
            stderr: format!("AI API returned {status}: {body}"),
        });
    }

    let parsed: ChatResponse = resp.json().await.map_err(|e| SvnError::CommandFailed {
        code: None,
        stderr: format!("Failed to parse AI response: {e}"),
    })?;

    let content = parsed
        .choices
        .into_iter()
        .next()
        .map(|c| c.message.content.trim().to_string())
        .unwrap_or_default();

    if content.is_empty() {
        return Err(SvnError::CommandFailed {
            code: None,
            stderr: "AI returned an empty response".into(),
        });
    }

    Ok(content)
}

pub async fn list_models(
    settings: &AiSettings,
    api_key: Option<&str>,
    http_proxy: Option<&str>,
) -> Result<Vec<String>> {
    let endpoint = settings.endpoint.trim().trim_end_matches('/');
    if endpoint.is_empty() {
        return Err(SvnError::Storage("AI endpoint is empty.".into()));
    }
    let base = endpoint.trim_end_matches("/chat/completions");
    let url = format!("{base}/models");

    let mut builder = reqwest::Client::builder().timeout(std::time::Duration::from_secs(20));
    if let Some(proxy_url) = http_proxy.filter(|s| !s.trim().is_empty()) {
        if let Ok(p) = reqwest::Proxy::all(proxy_url.trim()) {
            builder = builder.proxy(p);
        }
    }
    let client = builder.build().map_err(|e| SvnError::CommandFailed {
        code: None,
        stderr: format!("HTTP client error: {e}"),
    })?;

    let mut req = client.get(&url);
    if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
        req = req.bearer_auth(key.trim());
    }

    let resp = req.send().await.map_err(|e| SvnError::CommandFailed {
        code: None,
        stderr: format!("Failed to list models: {e}"),
    })?;

    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(SvnError::CommandFailed {
            code: Some(status.as_u16() as i32),
            stderr: format!("HTTP {status}: {body}"),
        });
    }

    #[derive(Deserialize)]
    struct ModelsResp {
        #[serde(default)]
        data: Vec<ModelItem>,
    }
    #[derive(Deserialize)]
    struct ModelItem {
        id: String,
    }

    let parsed: ModelsResp = resp.json().await.map_err(|e| SvnError::CommandFailed {
        code: None,
        stderr: format!("Failed to parse models list: {e}"),
    })?;

    let mut ids: Vec<String> = parsed.data.into_iter().map(|m| m.id).collect();
    ids.sort();
    Ok(ids)
}

pub async fn test_connection(
    settings: &AiSettings,
    api_key: Option<&str>,
    http_proxy: Option<&str>,
) -> Result<String> {
    let model = require_model(settings)?;
    let reply = chat_completion(
        settings,
        api_key,
        http_proxy,
        "You are a connectivity check. Reply with OK.",
        "Reply with OK.",
        0.0,
        20,
    )
    .await?;
    let _ = reply;
    Ok(format!("Connected ({model})"))
}

pub async fn generate_commit_message(
    settings: &AiSettings,
    api_key: Option<&str>,
    http_proxy: Option<&str>,
    diff_text: &str,
    history: Option<&str>,
    locale: &str,
) -> Result<String> {
    let lang = language_hint(settings, locale);
    let truncated_diff = truncate_utf8(diff_text, 12_000);

    let style_section = match history.filter(|h| !h.trim().is_empty()) {
        Some(h) => format!(
            "\nMatch the repository's existing commit message style shown in these recent commits:\n{}\n",
            truncate_utf8(h, 2_500)
        ),
        None => String::new(),
    };

    let default_prompt = format!(
        "You are a senior software engineer writing a clear, concise commit message. \
         {lang} Return ONLY the commit message text (no markdown code fences, no quotes). \
         Use a crisp single-line summary (under 72 chars), optionally followed by a blank line and 2-4 brief bullet points if multiple changes exist.\
         {style_section}"
    );
    let system_prompt = if settings.prompt_commit.trim().is_empty() {
        default_prompt
    } else {
        format!("{}{}", resolve_prompt(&settings.prompt_commit, "", lang), style_section)
    };

    chat_completion(
        settings,
        api_key,
        http_proxy,
        &system_prompt,
        &format!("Generate a commit message for this diff:\n\n{truncated_diff}"),
        0.2,
        45,
    )
    .await
}

pub async fn review_diff(
    settings: &AiSettings,
    api_key: Option<&str>,
    http_proxy: Option<&str>,
    diff_text: &str,
    locale: &str,
) -> Result<String> {
    let lang = language_hint(settings, locale);
    let truncated_diff = truncate_utf8(diff_text, 14_000);

    let default_prompt = format!(
        "You are a meticulous code reviewer reviewing a pending diff before commit. \
         {lang} Focus on concrete, high-signal issues: bugs, edge cases, security problems, \
         accidental debug code or secrets, obvious missing error handling, and unintended changes. \
         Format as a short bulleted list referencing file/line where relevant. \
         If the diff looks clean, reply with a single short sentence saying no obvious issues were found. \
         Do not restate the whole diff."
    );
    let system_prompt = resolve_prompt(&settings.prompt_review, &default_prompt, lang);

    chat_completion(
        settings,
        api_key,
        http_proxy,
        &system_prompt,
        &format!("Review this pending diff before commit:\n\n{truncated_diff}"),
        0.2,
        45,
    )
    .await
}

pub async fn summarize_changes(
    settings: &AiSettings,
    api_key: Option<&str>,
    http_proxy: Option<&str>,
    revision_context: &str,
    diff_text: &str,
    locale: &str,
    perspective: Option<&str>,
) -> Result<String> {
    let lang = language_hint(settings, locale);
    let truncated = truncate_utf8(diff_text, 28_000);

    let perspective_hint = match perspective.unwrap_or("general") {
        "review" => "Perspective: code reviewer. Emphasize modules/flow touched, behavior changes, edge cases, error handling and maintainability; bullets should point to concrete files/symbols.",
        "release" => "Perspective: release notes. Focus on user-visible changes (new features, fixes, breaking changes, config/DB/migration items) and upgrade actions; avoid low-level implementation trivia unless user-facing.",
        "testing" => "Perspective: QA/test engineer. List test scope, affected features/APIs/pages, boundary and negative cases, regression areas, and any test data/config prerequisites.",
        "risk" => "Perspective: risk review. Highlight compatibility risks, data/schema migrations, permission/security impact, performance concerns, dependency changes, and rollback/mitigation suggestions.",
        "report" => "Perspective: concise status report for stakeholders. Summarize business impact and status in plain language, limit jargon; 2-4 short bullets plus risk/next step.",
        _ => "Perspective: balanced technical summary for teammates.",
    };

    let default_prompt = format!(
        "You are a senior engineer writing a concrete change summary for teammates reviewing commits. \
         {lang} {perspective_hint} Output plain text (never markdown code fences). Structure:\n\
         1) One-sentence overview of the intent/effect.\n\
         2) Concrete changes: 2-6 concise bullets grouped by feature/module/file. Name specific files, classes, functions, endpoints, config keys or SQL/tables, and state observable behavior before/after. Quote short identifiers from the diff. Do NOT write vague filler such as 'improved code' or 'optimized implementation' unless you state exactly how.\n\
         3) Risks / follow-ups: only real issues, or write 'None apparent'.\n\
         Ground every claim in the provided metadata and diff. If the diff is truncated or missing for some files, summarize what is visible and explicitly note the limitation; never invent details. Do not merely repeat the commit message verbatim. Keep it information-dense and short."
    );
    let system_prompt = if settings.prompt_summary.trim().is_empty() {
        default_prompt
    } else {
        format!(
            "{}\n{}",
            resolve_prompt(&settings.prompt_summary, "", lang),
            perspective_hint
        )
    };

    chat_completion(
        settings,
        api_key,
        http_proxy,
        &system_prompt,
        &format!(
            "Summarize these changes in {revision_context}:\n\n{truncated}"
        ),
        0.2,
        60,
    )
    .await
}

pub async fn suggest_conflict_resolution(
    settings: &AiSettings,
    api_key: Option<&str>,
    http_proxy: Option<&str>,
    file_path: &str,
    conflict_text: &str,
    locale: &str,
) -> Result<String> {
    let lang = language_hint(settings, locale);
    let truncated = truncate_utf8(conflict_text, 14_000);

    let default_prompt = format!(
        "You are a senior engineer helping resolve a merge conflict. \
         {lang} Explain both sides briefly, then recommend a concrete resolution strategy \
         and, when feasible, show the merged code snippet for the conflicted hunk. \
         Keep it practical and concise."
    );
    let system_prompt = resolve_prompt(&settings.prompt_conflict, &default_prompt, lang);

    chat_completion(
        settings,
        api_key,
        http_proxy,
        &system_prompt,
        &format!(
            "File with merge conflict markers: {file_path}\n\n{truncated}"
        ),
        0.2,
        45,
    )
    .await
}

// ---------------------------------------------------------------------------
// Generic tool-calling turn for the in-app AI assistant
// ---------------------------------------------------------------------------

fn default_tool_type() -> String {
    "function".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolCallFunction {
    pub name: String,
    pub arguments: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolCall {
    #[serde(default)]
    pub id: String,
    #[serde(rename = "type", default = "default_tool_type")]
    pub kind: String,
    pub function: ToolCallFunction,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistantTurn {
    pub content: Option<String>,
    pub tool_calls: Vec<ToolCall>,
}

pub async fn chat_with_tools(
    settings: &AiSettings,
    api_key: Option<&str>,
    http_proxy: Option<&str>,
    messages: Vec<serde_json::Value>,
    tools: Vec<serde_json::Value>,
) -> Result<AssistantTurn> {
    let url = chat_url(settings)?;
    let model = require_model(settings)?;

    let mut body = serde_json::json!({
        "model": model,
        "messages": messages,
        "temperature": 0.2,
    });
    if !tools.is_empty() {
        body["tools"] = serde_json::Value::Array(tools);
        body["tool_choice"] = serde_json::Value::String("auto".into());
    }

    let mut builder =
        reqwest::Client::builder().timeout(std::time::Duration::from_secs(90));
    if let Some(proxy_url) = http_proxy.filter(|s| !s.trim().is_empty()) {
        if let Ok(p) = reqwest::Proxy::all(proxy_url.trim()) {
            builder = builder.proxy(p);
        }
    }
    let client = builder.build().map_err(|e| SvnError::CommandFailed {
        code: None,
        stderr: format!("HTTP client error: {e}"),
    })?;

    let mut req = client.post(&url).json(&body);
    if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
        req = req.bearer_auth(key.trim());
    }

    let resp = req.send().await.map_err(|e| SvnError::CommandFailed {
        code: None,
        stderr: format!("AI request failed: {e}"),
    })?;
    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(SvnError::CommandFailed {
            code: Some(status.as_u16() as i32),
            stderr: format!("AI API returned {status}: {body}"),
        });
    }

    #[derive(Deserialize)]
    struct ChatResp {
        #[serde(default)]
        choices: Vec<Choice>,
    }
    #[derive(Deserialize)]
    struct Choice {
        message: RespMessage,
    }
    #[derive(Deserialize)]
    struct RespMessage {
        #[serde(default)]
        content: Option<serde_json::Value>,
        #[serde(default)]
        tool_calls: Option<Vec<ToolCall>>,
    }

    let parsed: ChatResp = resp.json().await.map_err(|e| SvnError::CommandFailed {
        code: None,
        stderr: format!("Failed to parse AI response: {e}"),
    })?;
    let message = parsed
        .choices
        .into_iter()
        .next()
        .map(|c| c.message)
        .ok_or_else(|| SvnError::CommandFailed {
            code: None,
            stderr: "AI response contained no choices".into(),
        })?;

    let content = match message.content {
        Some(serde_json::Value::String(s)) => Some(s),
        Some(serde_json::Value::Null) | None => None,
        Some(other) => Some(other.to_string()),
    };
    Ok(AssistantTurn {
        content,
        tool_calls: message.tool_calls.unwrap_or_default(),
    })
}
