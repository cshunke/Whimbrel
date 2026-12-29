use super::transport::chat_completion;
use crate::error::{Result, SvnError};
use crate::models::AiSettings;
use crate::path_safety::safe_wc_join;
use std::path::Path;

/// Combined input budget for the SVN conflict merge prompt. Oversized inputs fail
/// instead of being truncated so a conflict region can never silently disappear.
pub(crate) const SVN_CONFLICT_INPUT_BUDGET: usize = 32_000;

const CONFLICT_MARKERS: [&str; 4] = ["<<<<<<<", "|||||||", "=======", ">>>>>>>"];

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

fn command_failed(message: String) -> SvnError {
    SvnError::CommandFailed {
        code: None,
        stderr: message,
    }
}

pub(crate) fn validate_merged_content(content: &str) -> Result<()> {
    if content.trim().is_empty() {
        return Err(command_failed(
            "AI returned an empty merged file. Nothing was written.".into(),
        ));
    }
    let has_marker = CONFLICT_MARKERS.iter().any(|marker| {
        if *marker == "=======" {
            content
                .lines()
                .any(|line| line.trim_start().starts_with(marker))
        } else {
            content.contains(marker)
        }
    });
    if has_marker {
        return Err(command_failed(
            "AI returned conflict markers in the merged file. Nothing was written.".into(),
        ));
    }
    Ok(())
}

fn read_optional_artifact(wc_path: &Path, rel: String) -> Result<Option<String>> {
    let full = safe_wc_join(wc_path, &rel)?;
    if !full.exists() {
        return Ok(None);
    }
    if !full.is_file() {
        return Ok(None);
    }
    let bytes = std::fs::read(&full)
        .map_err(|e| command_failed(format!("Cannot read conflict artifact {rel}: {e}")))?;
    if bytes.contains(&0) {
        return Err(command_failed(format!(
            "Cannot merge conflict for {rel}: not a text file"
        )));
    }
    let text = String::from_utf8(bytes)
        .map_err(|_| command_failed(format!("Cannot merge conflict for {rel}: not valid UTF-8 text")))?;
    Ok(Some(text))
}

struct Artifacts {
    mine: Option<String>,
    base: Option<String>,
    theirs: Option<String>,
    working: String,
}

fn numeric_rev_suffix(name: &str) -> Option<i64> {
    if name.is_empty() || !name.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    name.parse().ok()
}

fn read_artifacts(wc_path: &Path, rel_path: &str) -> Result<Artifacts> {
    let full = safe_wc_join(wc_path, rel_path)?;
    if !full.is_file() {
        return Err(command_failed(format!(
            "Conflicted working file is missing: {rel_path}"
        )));
    }
    let working_bytes = std::fs::read(&full)
        .map_err(|e| command_failed(format!("Cannot read conflicted file {rel_path}: {e}")))?;
    if working_bytes.contains(&0) {
        return Err(command_failed(format!(
            "Cannot merge conflict for {rel_path}: binary conflicts stay manual"
        )));
    }
    let working = String::from_utf8(working_bytes).map_err(|_| {
        command_failed(format!(
            "Cannot merge conflict for {rel_path}: binary conflicts stay manual"
        ))
    })?;

    let mine = read_optional_artifact(wc_path, format!("{rel_path}.mine"))?;

    // SVN leaves `.rOLD` / `.rNEW` or `.r<revision>` sibling artifacts depending on version.
    let parent = full.parent().unwrap_or_else(|| Path::new("."));
    let file_name = full
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| command_failed(format!("Invalid file name: {rel_path}")))?;
    let prefix = format!("{file_name}.r");

    let mut old_literal: Option<String> = None;
    let mut new_literal: Option<String> = None;
    let mut numeric: Vec<(i64, String)> = Vec::new();
    if let Ok(entries) = std::fs::read_dir(parent) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(name) = name.to_str() else { continue };
            let Some(suffix) = name.strip_prefix(&prefix) else {
                continue;
            };
            if suffix == "OLD" {
                old_literal = Some(format!("{rel_path}.rOLD"));
            } else if suffix == "NEW" {
                new_literal = Some(format!("{rel_path}.rNEW"));
            } else if let Some(rev) = numeric_rev_suffix(suffix) {
                numeric.push((rev, format!("{rel_path}.r{suffix}")));
            }
        }
    }
    numeric.sort_by_key(|(rev, _)| *rev);

    let mut base = match old_literal {
        Some(rel) => read_optional_artifact(wc_path, rel)?,
        None => None,
    };
    let mut theirs = match new_literal {
        Some(rel) => read_optional_artifact(wc_path, rel)?,
        None => None,
    };
    if base.is_none() && !numeric.is_empty() {
        base = read_optional_artifact(wc_path, numeric[0].1.clone())?;
    }
    if theirs.is_none() && numeric.len() > 1 {
        theirs = read_optional_artifact(wc_path, numeric[numeric.len() - 1].1.clone())?;
    }

    Ok(Artifacts {
        mine,
        base,
        theirs,
        working,
    })
}

fn build_user_prompt(rel_path: &str, artifacts: &Artifacts) -> String {
    let mut prompt = format!("Resolve the SVN text conflict for file: {rel_path}\n");
    if let Some(mine) = &artifacts.mine {
        prompt.push_str("\n=== MINE (user's working side) ===\n");
        prompt.push_str(mine);
    }
    if let Some(base) = &artifacts.base {
        prompt.push_str("\n=== BASE (common ancestor) ===\n");
        prompt.push_str(base);
    }
    if let Some(theirs) = &artifacts.theirs {
        prompt.push_str("\n=== THEIRS (repository side) ===\n");
        prompt.push_str(theirs);
    }
    prompt.push_str("\n=== WORKING (with conflict markers) ===\n");
    prompt.push_str(&artifacts.working);
    prompt
}

pub async fn merge_svn_conflict(
    settings: &AiSettings,
    api_key: Option<&str>,
    http_proxy: Option<&str>,
    wc_path: &Path,
    rel_path: &str,
    locale: &str,
) -> Result<String> {
    let artifacts = read_artifacts(wc_path, rel_path)?;
    let user_prompt = build_user_prompt(rel_path, &artifacts);

    let total = user_prompt.len();
    if total > SVN_CONFLICT_INPUT_BUDGET {
        return Err(command_failed(format!(
            "The conflict in {rel_path} is too large for AI merge ({total} characters, limit {SVN_CONFLICT_INPUT_BUDGET}). Resolve it manually."
        )));
    }

    let lang = language_hint(settings, locale);
    let system_prompt = format!(
        "You are an expert software engineer resolving a 3-way Subversion text conflict. \
         {lang} Return ONLY the complete, cleanly merged file content with ZERO conflict markers \
         (<<<<<<<, |||||||, =======, >>>>>>>) and ZERO markdown code fences or commentary. \
         Resolve from the user's side, the common ancestor base, the repository side, and the \
         marked-up working file. Preserve indentation, formatting, and both sides' intent wherever compatible."
    );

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

    let merged = strip_code_fences(&raw);
    validate_merged_content(&merged)?;
    Ok(merged)
}
