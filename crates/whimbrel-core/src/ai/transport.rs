use crate::error::{Result, SvnError};
use crate::models::AiSettings;
use crate::redact::redact_url_credentials;
use crate::runner::CancelFlag;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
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



pub(super) async fn chat_completion(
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

fn parse_chat_turn(raw: &str) -> Result<AssistantTurn> {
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

    let parsed: ChatResp = serde_json::from_str(raw).map_err(|e| SvnError::CommandFailed {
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

    let raw = resp.text().await.map_err(|e| SvnError::CommandFailed {
        code: None,
        stderr: format!("Failed to read AI response: {e}"),
    })?;
    parse_chat_turn(&raw)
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
        let turn = parse_chat_turn(&raw)?;
        if let Some(ref s) = turn.content {
            if !s.is_empty() {
                on_delta(s);
            }
        }
        return Ok(turn);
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
}
