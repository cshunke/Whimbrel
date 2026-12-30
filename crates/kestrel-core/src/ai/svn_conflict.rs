use super::transport::chat_completion;
use super::{language_hint, strip_code_fences};
use crate::conflict::{read_conflict_artifacts, ConflictArtifacts};
use crate::error::{Result, SvnError};
use crate::models::AiSettings;
use std::path::Path;

/// Combined input budget for the SVN conflict merge prompt. Oversized inputs fail
/// instead of being truncated so a conflict region can never silently disappear.
pub(crate) const SVN_CONFLICT_INPUT_BUDGET: usize = 32_000;

const CONFLICT_MARKERS: [&str; 4] = ["<<<<<<<", "|||||||", "=======", ">>>>>>>"];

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

fn build_user_prompt(rel_path: &str, artifacts: &ConflictArtifacts) -> String {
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
    let artifacts = read_conflict_artifacts(wc_path, rel_path)?;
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
