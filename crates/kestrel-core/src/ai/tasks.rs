use super::transport::chat_completion;
use crate::error::{Result, SvnError};
use crate::models::AiSettings;
use serde::{Deserialize, Serialize};

// Keep in sync with `AI_OUTPUT_CONTRACT` in apps/desktop/src/lib/assistantPrompt.ts.
pub const AI_OUTPUT_CONTRACT: &str = "Output contract: conclusion first; default to at most 5 bullets or 150 characters; one sentence per item; cite file:line (or revision/commit) where relevant; no greetings, apologies, or restating the question; no filler.";

fn with_output_contract(prompt: String) -> String {
    format!("{prompt}\n\n{AI_OUTPUT_CONTRACT}")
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
    let system_prompt = with_output_contract(resolve_prompt(
        &settings.prompt_review,
        &default_prompt,
        lang,
    ));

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
         2) Concrete changes: 2-5 concise bullets grouped by feature/module/file. Name specific files, classes, functions, endpoints, config keys or SQL/tables, and state observable behavior before/after. Quote short identifiers from the diff. Do NOT write vague filler such as 'improved code' or 'optimized implementation' unless you state exactly how.\n\
         3) Risks / follow-ups: only real issues, or write 'None apparent'.\n\
         Ground every claim in the provided metadata and diff. If the diff is truncated or missing for some files, summarize what is visible and explicitly note the limitation; never invent details. Do not merely repeat the commit message verbatim. Keep it information-dense and short."
    );
    let system_prompt = with_output_contract(if settings.prompt_summary.trim().is_empty() {
        default_prompt
    } else {
        format!(
            "{}\n{}",
            resolve_prompt(&settings.prompt_summary, "", lang),
            perspective_hint
        )
    });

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
         {lang} Explain both sides briefly, then recommend a concrete resolution strategy; \
         put the recommendation first and any merged code snippet for the conflicted hunk \
         after it as supporting detail. Keep it practical and concise."
    );
    let system_prompt = with_output_contract(resolve_prompt(
        &settings.prompt_conflict,
        &default_prompt,
        lang,
    ));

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
    use std::io::{Read, Write};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};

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

    struct FakeChatServer {
        addr: std::net::SocketAddr,
        requests: Arc<Mutex<Vec<String>>>,
        stop: Arc<AtomicBool>,
        handle: Option<std::thread::JoinHandle<()>>,
    }

    impl FakeChatServer {
        fn start() -> Self {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            listener.set_nonblocking(true).unwrap();
            let addr = listener.local_addr().unwrap();
            let requests = Arc::new(Mutex::new(Vec::new()));
            let requests_thread = requests.clone();
            let stop = Arc::new(AtomicBool::new(false));
            let stop_thread = stop.clone();
            let handle = std::thread::spawn(move || {
                while !stop_thread.load(Ordering::Relaxed) {
                    match listener.accept() {
                        Ok((mut stream, _)) => {
                            let _ = stream.set_nonblocking(false);
                            let _ = stream
                                .set_read_timeout(Some(std::time::Duration::from_secs(2)));
                            let mut buf = Vec::new();
                            let mut tmp = [0u8; 4096];
                            let header_end = loop {
                                match stream.read(&mut tmp) {
                                    Ok(0) | Err(_) => break None,
                                    Ok(n) => {
                                        buf.extend_from_slice(&tmp[..n]);
                                        if let Some(pos) =
                                            buf.windows(4).position(|w| w == b"\r\n\r\n")
                                        {
                                            break Some(pos + 4);
                                        }
                                    }
                                }
                            };
                            if let Some(pos) = header_end {
                                let headers = String::from_utf8_lossy(&buf[..pos]).to_string();
                                let content_length = headers
                                    .lines()
                                    .find_map(|line| {
                                        let lower = line.to_lowercase();
                                        lower
                                            .strip_prefix("content-length:")
                                            .and_then(|v| v.trim().parse::<usize>().ok())
                                    })
                                    .unwrap_or(0);
                                while buf.len() < pos + content_length {
                                    match stream.read(&mut tmp) {
                                        Ok(0) | Err(_) => break,
                                        Ok(n) => buf.extend_from_slice(&tmp[..n]),
                                    }
                                }
                                let end = (pos + content_length).min(buf.len());
                                let body = String::from_utf8_lossy(&buf[pos..end]).to_string();
                                requests_thread.lock().unwrap().push(body);
                            }
                            let response_body = r#"{"choices":[{"message":{"content":"ok"}}]}"#;
                            let response = format!(
                                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                                response_body.len(),
                                response_body
                            );
                            let _ = stream.write_all(response.as_bytes());
                            let _ = stream.flush();
                        }
                        Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                            std::thread::sleep(std::time::Duration::from_millis(5));
                        }
                        Err(_) => break,
                    }
                }
            });
            Self {
                addr,
                requests,
                stop,
                handle: Some(handle),
            }
        }

        fn settings(&self) -> AiSettings {
            AiSettings {
                endpoint: format!("http://{}/v1", self.addr),
                model: "test-model".into(),
                ..Default::default()
            }
        }

        fn system_prompts(&self) -> Vec<String> {
            let requests = self.requests.lock().unwrap().clone();
            requests
                .iter()
                .map(|body| {
                    let value: serde_json::Value = serde_json::from_str(body).unwrap();
                    value["messages"][0]["content"]
                        .as_str()
                        .unwrap_or_default()
                        .to_string()
                })
                .collect()
        }
    }

    impl Drop for FakeChatServer {
        fn drop(&mut self) {
            self.stop.store(true, Ordering::Relaxed);
            if let Some(handle) = self.handle.take() {
                let _ = handle.join();
            }
        }
    }

    fn assert_shared_output_contract(prompt: &str) {
        let lower = prompt.to_lowercase();
        for required in [
            "conclusion first",
            "5 bullets",
            "150 characters",
            "one sentence per item",
            "file:line",
            "no greetings",
            "no filler",
        ] {
            assert!(
                lower.contains(required),
                "expected `{required}` in prompt: {prompt}"
            );
        }
    }

    #[tokio::test]
    async fn natural_language_task_prompts_carry_the_shared_output_contract() {
        let server = FakeChatServer::start();
        let settings = server.settings();

        review_diff(&settings, None, None, "diff", "en-US").await.unwrap();
        summarize_changes(&settings, None, None, "r1", "diff", "en-US", None)
            .await
            .unwrap();
        suggest_conflict_resolution(&settings, None, None, "a.txt", "conflict", "zh-CN")
            .await
            .unwrap();

        let prompts = server.system_prompts();
        assert_eq!(prompts.len(), 3);
        for prompt in &prompts {
            assert_shared_output_contract(prompt);
        }
    }

    #[tokio::test]
    async fn custom_natural_language_prompts_also_carry_the_shared_output_contract() {
        let server = FakeChatServer::start();
        let mut settings = server.settings();
        settings.prompt_review = "Custom review instructions.".into();
        settings.prompt_summary = "Custom summary instructions.".into();
        settings.prompt_conflict = "Custom conflict instructions.".into();

        review_diff(&settings, None, None, "diff", "en-US").await.unwrap();
        summarize_changes(&settings, None, None, "r1", "diff", "en-US", None)
            .await
            .unwrap();
        suggest_conflict_resolution(&settings, None, None, "a.txt", "conflict", "en-US")
            .await
            .unwrap();

        let prompts = server.system_prompts();
        assert_eq!(prompts.len(), 3);
        for prompt in &prompts {
            assert!(prompt.contains("Custom"));
            assert_shared_output_contract(prompt);
        }
    }

    #[tokio::test]
    async fn format_only_task_prompts_keep_their_format_contracts_without_the_prose_contract() {
        let server = FakeChatServer::start();
        let settings = server.settings();

        generate_commit_message(&settings, None, None, "diff", None, "en-US")
            .await
            .unwrap();
        merge_conflict_code(
            &settings,
            None,
            None,
            "a.txt",
            Some("base"),
            Some("ours"),
            Some("theirs"),
            Some("working"),
            "en-US",
        )
        .await
        .unwrap();
        let split = plan_commit_split(&settings, None, None, &["a.txt".into()], "diff", "en-US").await;
        assert!(split.is_err(), "fake server's non-JSON reply must fail split parsing");

        let prompts = server.system_prompts();
        assert_eq!(prompts.len(), 3);
        for prompt in &prompts {
            assert!(
                !prompt.to_lowercase().contains("conclusion first"),
                "format-only prompt must not carry the prose contract: {prompt}"
            );
        }
        assert!(prompts[0].contains("Return ONLY the commit message text"));
        assert!(prompts[1].contains("Return ONLY the complete, cleanly merged file content"));
        assert!(prompts[2].contains("Return ONLY a raw JSON array"));
    }
}
