use crate::error::{Result, SvnError};
use crate::models::AiSettings;
use crate::path_safety::safe_wc_join;
use crate::redact::redact_url_credentials;
use crate::runner::CancelFlag;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::atomic::Ordering;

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
    #[serde(default)]
    content: Option<String>,
}

fn build_http_client(http_proxy: Option<&str>, timeout_secs: u64) -> Result<reqwest::Client> {
    let mut builder =
        reqwest::Client::builder().timeout(std::time::Duration::from_secs(timeout_secs));
    if let Some(proxy_url) = http_proxy.filter(|s| !s.trim().is_empty()) {
        let proxy = reqwest::Proxy::all(proxy_url.trim()).map_err(|e| {
            SvnError::Storage(format!(
                "Invalid HTTP proxy `{}`: {e}",
                redact_url_credentials(proxy_url.trim())
            ))
        })?;
        builder = builder.proxy(proxy);
    }
    builder.build().map_err(|e| SvnError::CommandFailed {
        code: None,
        stderr: format!(
            "HTTP client error: {}",
            redact_url_credentials(&e.to_string())
        ),
    })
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

    let client = build_http_client(http_proxy, timeout_secs)?;

    let mut req = client.post(&url).json(&req_body);
    if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
        req = req.bearer_auth(key.trim());
    }

    let resp = req.send().await.map_err(|e| SvnError::CommandFailed {
        code: None,
        stderr: format!("AI request failed: {}", redact_url_credentials(&e.to_string())),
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
        .map(|c| c.message.content.unwrap_or_default().trim().to_string())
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

    let client = build_http_client(http_proxy, 20)?;

    let mut req = client.get(&url);
    if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
        req = req.bearer_auth(key.trim());
    }

    let resp = req.send().await.map_err(|e| SvnError::CommandFailed {
        code: None,
        stderr: format!("Failed to list models: {}", redact_url_credentials(&e.to_string())),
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

    let client = build_http_client(http_proxy, 90)?;

    let mut req = client.post(&url).json(&body);
    if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
        req = req.bearer_auth(key.trim());
    }

    let resp = req.send().await.map_err(|e| SvnError::CommandFailed {
        code: None,
        stderr: format!("AI request failed: {}", redact_url_credentials(&e.to_string())),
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

#[derive(Default)]
struct SseAccumulator {
    content: String,
    tool_calls: BTreeMap<usize, ToolCall>,
}

impl SseAccumulator {
    fn feed_data_line<F>(&mut self, payload: &str, on_delta: &mut F) -> bool
    where
        F: FnMut(&str),
    {
        let trimmed = payload.trim();
        if trimmed.is_empty() {
            return false;
        }
        if trimmed == "[DONE]" {
            return true;
        }
        let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) else {
            return false;
        };
        let Some(choice) = val.get("choices").and_then(|c| c.as_array()).and_then(|a| a.first()) else {
            return false;
        };
        let Some(delta) = choice.get("delta") else {
            return false;
        };
        if let Some(text) = delta.get("content").and_then(|c| c.as_str()) {
            if !text.is_empty() {
                self.content.push_str(text);
                on_delta(text);
            }
        }
        if let Some(tcs) = delta.get("tool_calls").and_then(|t| t.as_array()) {
            for (pos, tc) in tcs.iter().enumerate() {
                let idx = tc
                    .get("index")
                    .and_then(|i| i.as_u64())
                    .map(|i| i as usize)
                    .unwrap_or(pos);
                let entry = self.tool_calls.entry(idx).or_insert_with(|| ToolCall {
                    id: String::new(),
                    kind: default_tool_type(),
                    function: ToolCallFunction {
                        name: String::new(),
                        arguments: String::new(),
                    },
                });
                if let Some(id) = tc.get("id").and_then(|v| v.as_str()) {
                    if !id.is_empty() {
                        entry.id = id.to_string();
                    }
                }
                if let Some(kind) = tc.get("type").and_then(|v| v.as_str()) {
                    if !kind.is_empty() {
                        entry.kind = kind.to_string();
                    }
                }
                if let Some(func) = tc.get("function") {
                    if let Some(name) = func.get("name").and_then(|v| v.as_str()) {
                        entry.function.name.push_str(name);
                    }
                    if let Some(args) = func.get("arguments").and_then(|v| v.as_str()) {
                        entry.function.arguments.push_str(args);
                    }
                }
            }
        }
        false
    }

    fn finish(self) -> AssistantTurn {
        let content = if self.content.is_empty() {
            None
        } else {
            Some(self.content)
        };
        let tool_calls = self
            .tool_calls
            .into_values()
            .filter(|tc| !tc.function.name.is_empty())
            .collect();
        AssistantTurn {
            content,
            tool_calls,
        }
    }
}

pub async fn chat_with_tools_streaming<F>(
    settings: &AiSettings,
    api_key: Option<&str>,
    http_proxy: Option<&str>,
    messages: Vec<serde_json::Value>,
    tools: Vec<serde_json::Value>,
    cancel: Option<CancelFlag>,
    mut on_delta: F,
) -> Result<AssistantTurn>
where
    F: FnMut(&str) + Send,
{
    let url = chat_url(settings)?;
    let model = require_model(settings)?;

    let mut body = serde_json::json!({
        "model": model,
        "messages": messages,
        "temperature": 0.2,
        "stream": true,
    });
    if !tools.is_empty() {
        body["tools"] = serde_json::Value::Array(tools);
        body["tool_choice"] = serde_json::Value::String("auto".into());
    }

    let client = build_http_client(http_proxy, 120)?;
    let mut req = client.post(&url).json(&body);
    if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
        req = req.bearer_auth(key.trim());
    }

    let is_cancelled = || cancel.as_ref().is_some_and(|c| c.load(Ordering::Relaxed));
    if is_cancelled() {
        return Err(SvnError::Cancelled);
    }

    let mut resp = req.send().await.map_err(|e| SvnError::CommandFailed {
        code: None,
        stderr: format!("AI request failed: {}", redact_url_credentials(&e.to_string())),
    })?;
    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(SvnError::CommandFailed {
            code: Some(status.as_u16() as i32),
            stderr: format!("AI API returned {status}: {body}"),
        });
    }

    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    // Some OpenAI-compatible proxies ignore stream=true and return a single JSON object.
    if content_type.contains("application/json") {
        let raw = resp.text().await.map_err(|e| SvnError::CommandFailed {
            code: None,
            stderr: format!("Failed to read AI response: {e}"),
        })?;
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
        let parsed: ChatResp = serde_json::from_str(&raw).map_err(|e| SvnError::CommandFailed {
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
            Some(serde_json::Value::String(s)) => {
                if !s.is_empty() {
                    on_delta(&s);
                }
                Some(s)
            }
            Some(serde_json::Value::Null) | None => None,
            Some(other) => {
                let s = other.to_string();
                if !s.is_empty() {
                    on_delta(&s);
                }
                Some(s)
            }
        };
        return Ok(AssistantTurn {
            content,
            tool_calls: message.tool_calls.unwrap_or_default(),
        });
    }

    let mut acc = SseAccumulator::default();
    let mut buf = String::new();
    let mut done = false;

    while !done {
        if is_cancelled() {
            return Err(SvnError::Cancelled);
        }
        let next_chunk = resp.chunk().await.map_err(|e| SvnError::CommandFailed {
            code: None,
            stderr: format!("AI stream read failed: {}", redact_url_credentials(&e.to_string())),
        })?;
        let Some(bytes) = next_chunk else {
            break;
        };
        if is_cancelled() {
            return Err(SvnError::Cancelled);
        }
        buf.push_str(&String::from_utf8_lossy(&bytes));
        while let Some(nl) = buf.find('\n') {
            let line = buf[..nl].trim_end_matches('\r').to_string();
            buf.drain(..=nl);
            if let Some(data) = line.strip_prefix("data:") {
                if acc.feed_data_line(data, &mut on_delta) {
                    done = true;
                    break;
                }
            }
        }
    }
    if !done && !buf.trim().is_empty() {
        if let Some(data) = buf.trim().strip_prefix("data:") {
            acc.feed_data_line(data, &mut on_delta);
        }
    }

    if is_cancelled() {
        return Err(SvnError::Cancelled);
    }
    Ok(acc.finish())
}

fn strip_code_fences(raw: &str) -> String {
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

pub async fn merge_conflict_code(
    settings: &AiSettings,
    api_key: Option<&str>,
    http_proxy: Option<&str>,
    file_path: &str,
    base: Option<&str>,
    ours: Option<&str>,
    theirs: Option<&str>,
    working: Option<&str>,
    locale: &str,
) -> Result<String> {
    let lang = language_hint(settings, locale);
    let system_prompt = format!(
        "You are an expert software engineer resolving a 3-way Git merge conflict. \
         {lang} Return ONLY the complete, cleanly merged file content with ZERO conflict markers \
         (<<<<<<<, |||||||, =======, >>>>>>>) and ZERO markdown code fences or commentary. \
         Preserve indentation, formatting, and both sides' intent wherever compatible."
    );
    let mut user_prompt = format!("Resolve the merge conflict for file: {file_path}\n");
    if let Some(b) = base {
        user_prompt.push_str("\n=== BASE ===\n");
        user_prompt.push_str(&truncate_utf8(b, 8_000));
    }
    if let Some(o) = ours {
        user_prompt.push_str("\n=== OURS ===\n");
        user_prompt.push_str(&truncate_utf8(o, 10_000));
    }
    if let Some(t) = theirs {
        user_prompt.push_str("\n=== THEIRS ===\n");
        user_prompt.push_str(&truncate_utf8(t, 10_000));
    }
    if let Some(w) = working {
        user_prompt.push_str("\n=== WORKING (with markers) ===\n");
        user_prompt.push_str(&truncate_utf8(w, 10_000));
    }

    let raw = chat_completion(
        settings,
        api_key,
        http_proxy,
        &system_prompt,
        &user_prompt,
        0.1,
        60,
    )
    .await?;
    Ok(strip_code_fences(&raw))
}

// ---------------------------------------------------------------------------
// Safe read-only repository context helpers for the AI assistant
// ---------------------------------------------------------------------------

pub fn read_repo_file(
    wc_path: &Path,
    rel_path: &str,
    start_line: usize,
    end_line: usize,
) -> Result<String> {
    let full = safe_wc_join(wc_path, rel_path)?;
    let meta = std::fs::metadata(&full)?;
    if !meta.is_file() {
        return Err(SvnError::Storage(format!("Not a file: {rel_path}")));
    }
    if meta.len() > 2_000_000 {
        return Err(SvnError::Storage(format!(
            "File is too large to read directly ({:.1} MB): {rel_path}",
            meta.len() as f64 / 1_048_576.0
        )));
    }
    let bytes = std::fs::read(&full)?;
    if bytes.iter().take(8192).any(|&b| b == 0) {
        return Err(SvnError::Storage(format!("Binary file cannot be read as text: {rel_path}")));
    }
    let text = String::from_utf8_lossy(&bytes);
    let lines: Vec<&str> = text.lines().collect();
    let total = lines.len();
    if total == 0 {
        return Ok(format!("{rel_path} (empty file)"));
    }
    let start = start_line.max(1).min(total);
    let end = end_line.max(start).min(start.saturating_add(249)).min(total);
    let mut out = format!("{rel_path} (lines {start}-{end} of {total}):\n");
    for (offset, line) in lines[start - 1..end].iter().enumerate() {
        out.push_str(&format!("{}: {}\n", start + offset, line));
    }
    Ok(out)
}

const IGNORED_SEARCH_DIRS: &[&str] = &[
    ".git",
    ".svn",
    "node_modules",
    "target",
    "dist",
    "build",
    ".next",
    ".nuxt",
    ".turbo",
    ".cache",
];

pub fn search_in_repo(wc_path: &Path, query: &str, max_results: usize) -> Result<String> {
    let needle = query.trim();
    if needle.is_empty() {
        return Err(SvnError::Storage("Search query must not be empty".into()));
    }
    let needle_lower = needle.to_ascii_lowercase();
    let limit = max_results.clamp(1, 80);
    let mut matches = Vec::new();
    let mut stack = vec![wc_path.to_path_buf()];
    let mut files_scanned = 0usize;

    while let Some(dir) = stack.pop() {
        if matches.len() >= limit || files_scanned >= 4_000 {
            break;
        }
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            if matches.len() >= limit || files_scanned >= 4_000 {
                break;
            }
            let path = entry.path();
            let Ok(ft) = entry.file_type() else { continue };
            if ft.is_symlink() {
                continue;
            }
            let name = entry.file_name();
            let name_str = name.to_string_lossy();
            if ft.is_dir() {
                if !IGNORED_SEARCH_DIRS.contains(&name_str.as_ref()) {
                    stack.push(path);
                }
                continue;
            }
            if !ft.is_file() {
                continue;
            }
            let Ok(meta) = entry.metadata() else { continue };
            if meta.len() == 0 || meta.len() > 1_000_000 {
                continue;
            }
            files_scanned += 1;
            let Ok(bytes) = std::fs::read(&path) else { continue };
            if bytes.iter().take(4096).any(|&b| b == 0) {
                continue;
            }
            let text = String::from_utf8_lossy(&bytes);
            if !text.to_ascii_lowercase().contains(&needle_lower) {
                continue;
            }
            let rel = path
                .strip_prefix(wc_path)
                .unwrap_or(&path)
                .to_string_lossy()
                .replace('\\', "/");
            for (idx, line) in text.lines().enumerate() {
                if line.to_ascii_lowercase().contains(&needle_lower) {
                    let snippet = truncate_utf8(line.trim(), 200);
                    matches.push(format!("{rel}:{}: {snippet}", idx + 1));
                    if matches.len() >= limit {
                        break;
                    }
                }
            }
        }
    }

    if matches.is_empty() {
        Ok(format!("No matches found for `{needle}` (scanned {files_scanned} files)."))
    } else {
        Ok(matches.join("\n"))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitSplitGroup {
    pub title: String,
    pub message: String,
    pub files: Vec<String>,
}

fn parse_split_groups(raw: &str, allowed_files: &[String]) -> Result<Vec<CommitSplitGroup>> {
    let cleaned = strip_code_fences(raw);
    let trimmed = cleaned.trim();
    let json_slice = match (trimmed.find('['), trimmed.rfind(']')) {
        (Some(start), Some(end)) if end >= start => &trimmed[start..=end],
        _ => {
            return Err(SvnError::CommandFailed {
                code: None,
                stderr: "AI did not return a valid JSON array of commit groups".into(),
            });
        }
    };
    let parsed: Vec<CommitSplitGroup> =
        serde_json::from_str(json_slice).map_err(|e| SvnError::CommandFailed {
            code: None,
            stderr: format!("Failed to parse commit split plan: {e}"),
        })?;
    let allowed: std::collections::HashSet<&str> =
        allowed_files.iter().map(String::as_str).collect();
    let mut seen = std::collections::HashSet::new();
    let mut groups = Vec::new();
    for g in parsed {
        let files: Vec<String> = g
            .files
            .into_iter()
            .filter(|f| allowed.contains(f.as_str()) && seen.insert(f.clone()))
            .collect();
        if files.is_empty() {
            continue;
        }
        let message = g.message.trim().to_string();
        let title = if g.title.trim().is_empty() {
            message.lines().next().unwrap_or("Group").to_string()
        } else {
            g.title.trim().to_string()
        };
        let final_message = if message.is_empty() { title.clone() } else { message };
        groups.push(CommitSplitGroup {
            title,
            message: final_message,
            files,
        });
    }
    if groups.is_empty() {
        return Err(SvnError::CommandFailed {
            code: None,
            stderr: "AI split plan matched none of the changed files".into(),
        });
    }
    Ok(groups)
}

pub async fn plan_commit_split(
    settings: &AiSettings,
    api_key: Option<&str>,
    http_proxy: Option<&str>,
    changed_files: &[String],
    diff_text: &str,
    locale: &str,
) -> Result<Vec<CommitSplitGroup>> {
    let lang = language_hint(settings, locale);
    let truncated_diff = truncate_utf8(diff_text, 16_000);
    let file_list = changed_files
        .iter()
        .map(|f| format!("- {f}"))
        .collect::<Vec<_>>()
        .join("\n");
    let system_prompt = format!(
        "You are a senior software engineer organizing pending changes into clean, atomic commits. \
         {lang} Group the provided file paths into 2 to 6 logical commits (or 1 if truly indivisible). \
         Return ONLY a raw JSON array (no markdown fences, no prose) of objects with keys: \
         \"title\" (short 3-8 word label), \"message\" (concise commit message), and \"files\" (array of exact paths from the provided list). \
         Every file should appear in at most one group; never invent paths."
    );
    let user_prompt = format!(
        "Changed files:\n{file_list}\n\nDiff excerpt:\n{truncated_diff}"
    );
    let raw = chat_completion(
        settings,
        api_key,
        http_proxy,
        &system_prompt,
        &user_prompt,
        0.2,
        60,
    )
    .await?;
    parse_split_groups(&raw, changed_files)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sse_accumulator_merges_content_and_tool_calls() {
        let mut acc = SseAccumulator::default();
        let mut streamed = String::new();
        assert!(!acc.feed_data_line(
            r#"{"choices":[{"delta":{"content":"Hello "}}]}"#,
            &mut |d| streamed.push_str(d)
        ));
        assert!(!acc.feed_data_line(
            r#"{"choices":[{"delta":{"content":"world"}}]}"#,
            &mut |d| streamed.push_str(d)
        ));
        assert!(!acc.feed_data_line(
            r#"{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"read_repo","arguments":"{\"path\":"}}]}}]}"#,
            &mut |d| streamed.push_str(d)
        ));
        assert!(!acc.feed_data_line(
            r#"{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"_file","arguments":"\"a.rs\"}"}}]}}]}"#,
            &mut |d| streamed.push_str(d)
        ));
        assert!(acc.feed_data_line("[DONE]", &mut |d| streamed.push_str(d)));
        let turn = acc.finish();
        assert_eq!(streamed, "Hello world");
        assert_eq!(turn.content.as_deref(), Some("Hello world"));
        assert_eq!(turn.tool_calls.len(), 1);
        assert_eq!(turn.tool_calls[0].id, "call_1");
        assert_eq!(turn.tool_calls[0].function.name, "read_repo_file");
        assert_eq!(turn.tool_calls[0].function.arguments, r#"{"path":"a.rs"}"#);
    }

    #[test]
    fn strip_code_fences_unwraps_markdown_block() {
        assert_eq!(strip_code_fences("```ts\nconst x = 1;\n```"), "const x = 1;\n");
        assert_eq!(strip_code_fences("plain text"), "plain text");
    }

    #[test]
    fn parse_split_groups_filters_hallucinated_and_duplicate_paths() {
        let allowed = vec!["src/a.ts".into(), "src/b.ts".into(), "README.md".into()];
        let raw = "```json\n[\n  {\"title\":\"Core\",\"message\":\"feat: update core\",\"files\":[\"src/a.ts\",\"fake.ts\",\"src/b.ts\"]},\n  {\"title\":\"Docs\",\"message\":\"docs: update readme\",\"files\":[\"src/a.ts\",\"README.md\"]},\n  {\"title\":\"Empty\",\"message\":\"chore: none\",\"files\":[\"nope.txt\"]}\n]\n```";
        let groups = parse_split_groups(raw, &allowed).unwrap();
        assert_eq!(groups.len(), 2);
        assert_eq!(groups[0].files, vec!["src/a.ts", "src/b.ts"]);
        assert_eq!(groups[1].files, vec!["README.md"]);
    }

    #[test]
    fn read_and_search_repo_respect_sandbox_and_ignores() {
        let dir = tempfile::TempDir::new().unwrap();
        std::fs::create_dir_all(dir.path().join("src")).unwrap();
        std::fs::create_dir_all(dir.path().join(".git")).unwrap();
        std::fs::write(dir.path().join("src/app.ts"), "line1\nconst targetSym = 42;\nline3\n").unwrap();
        std::fs::write(dir.path().join(".git/config"), "targetSym should be ignored\n").unwrap();
        std::fs::write(dir.path().join("bin.dat"), b"\0targetSym").unwrap();

        let excerpt = read_repo_file(dir.path(), "src/app.ts", 2, 3).unwrap();
        assert!(excerpt.contains("2: const targetSym = 42;"));
        assert!(excerpt.contains("3: line3"));
        assert!(!excerpt.contains("1: line1"));

        assert!(read_repo_file(dir.path(), "../outside.txt", 1, 10).is_err());
        assert!(read_repo_file(dir.path(), "bin.dat", 1, 10).is_err());

        let found = search_in_repo(dir.path(), "targetSym", 10).unwrap();
        assert!(found.contains("src/app.ts:2: const targetSym = 42;"));
        assert!(!found.contains(".git/config"));
        assert!(!found.contains("bin.dat"));
    }
}
