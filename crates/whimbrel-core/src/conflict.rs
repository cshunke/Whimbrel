use crate::error::{Result, SvnError};
use crate::models::{ConflictDetail, ConflictSide, ConflictSideReason, StatusEntry};
use crate::path_safety::safe_wc_join;
use std::path::Path;

/// Per-side text read cap for the conflict detail API (1 MiB).
pub(crate) const CONFLICT_SIDE_LIMIT_BYTES: usize = 1024 * 1024;

fn command_failed(message: String) -> SvnError {
    SvnError::CommandFailed {
        code: None,
        stderr: message,
    }
}

fn numeric_rev_suffix(name: &str) -> Option<i64> {
    if name.is_empty() || !name.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    name.parse().ok()
}

/// Shared discovery of SVN conflict sibling artifacts (`.mine`, `.rOLD`/`.rNEW`,
/// or numbered `.r<revision>` files) used by both AI Merge and the conflict dialog.
pub(crate) struct ConflictArtifactPaths {
    pub mine: Option<String>,
    pub base: Option<String>,
    pub theirs: Option<String>,
}

pub(crate) fn discover_conflict_artifacts(
    wc_path: &Path,
    rel_path: &str,
) -> Result<ConflictArtifactPaths> {
    let full = safe_wc_join(wc_path, rel_path)?;
    let mine_rel = format!("{rel_path}.mine");
    let mine = if safe_wc_join(wc_path, &mine_rel)?.is_file() {
        Some(mine_rel)
    } else {
        None
    };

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
                let rel = format!("{rel_path}.rOLD");
                if safe_wc_join(wc_path, &rel)?.is_file() {
                    old_literal = Some(rel);
                }
            } else if suffix == "NEW" {
                let rel = format!("{rel_path}.rNEW");
                if safe_wc_join(wc_path, &rel)?.is_file() {
                    new_literal = Some(rel);
                }
            } else if let Some(rev) = numeric_rev_suffix(suffix) {
                let rel = format!("{rel_path}.r{suffix}");
                if safe_wc_join(wc_path, &rel)?.is_file() {
                    numeric.push((rev, rel));
                }
            }
        }
    }
    numeric.sort_by_key(|(rev, _)| *rev);

    let base = old_literal.or_else(|| numeric.first().map(|(_, rel)| rel.clone()));
    let theirs = new_literal.or_else(|| {
        if numeric.len() > 1 {
            numeric.last().map(|(_, rel)| rel.clone())
        } else {
            None
        }
    });

    Ok(ConflictArtifactPaths {
        mine,
        base,
        theirs,
    })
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

pub(crate) struct ConflictArtifacts {
    pub mine: Option<String>,
    pub base: Option<String>,
    pub theirs: Option<String>,
    pub working: String,
}

pub(crate) fn read_conflict_artifacts(
    wc_path: &Path,
    rel_path: &str,
) -> Result<ConflictArtifacts> {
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

    let paths = discover_conflict_artifacts(wc_path, rel_path)?;
    let mine = match paths.mine {
        Some(rel) => read_optional_artifact(wc_path, rel)?,
        None => None,
    };
    let base = match paths.base {
        Some(rel) => read_optional_artifact(wc_path, rel)?,
        None => None,
    };
    let theirs = match paths.theirs {
        Some(rel) => read_optional_artifact(wc_path, rel)?,
        None => None,
    };

    Ok(ConflictArtifacts {
        mine,
        base,
        theirs,
        working,
    })
}

fn unavailable(reason: String, code: ConflictSideReason) -> ConflictSide {
    ConflictSide {
        available: false,
        content: None,
        reason: Some(reason),
        reason_code: Some(code),
    }
}

fn read_detail_side(wc_path: &Path, rel: Option<&str>) -> Result<ConflictSide> {
    let Some(rel) = rel else {
        return Ok(unavailable("Conflict side is missing.".into(), ConflictSideReason::Missing));
    };
    let full = safe_wc_join(wc_path, rel)?;
    let meta = match std::fs::metadata(&full) {
        Ok(meta) => meta,
        Err(_) => return Ok(unavailable(format!("Conflict side is missing: {rel}"), ConflictSideReason::Missing)),
    };
    if !meta.is_file() {
        return Ok(unavailable(format!("Conflict side is missing: {rel}"), ConflictSideReason::Missing));
    }
    if meta.len() > CONFLICT_SIDE_LIMIT_BYTES as u64 {
        return Ok(unavailable(
            format!("Conflict side exceeds the 1 MiB display limit: {rel}"),
            ConflictSideReason::TooLarge,
        ));
    }
    let bytes = match std::fs::read(&full) {
        Ok(bytes) => bytes,
        Err(e) => {
            return Ok(unavailable(
                format!("Conflict side could not be read ({rel}): {e}"),
                ConflictSideReason::ReadError,
            ))
        }
    };
    if bytes.len() > CONFLICT_SIDE_LIMIT_BYTES {
        return Ok(unavailable(
            format!("Conflict side exceeds the 1 MiB display limit: {rel}"),
            ConflictSideReason::TooLarge,
        ));
    }
    if bytes.contains(&0) || std::str::from_utf8(&bytes).is_err() {
        return Ok(unavailable(
            format!("Conflict side is binary; text display is unavailable: {rel}"),
            ConflictSideReason::Binary,
        ));
    }
    Ok(ConflictSide {
        available: true,
        content: Some(String::from_utf8(bytes).expect("validated UTF-8")),
        reason: None,
        reason_code: None,
    })
}

fn read_property_description(wc_path: &Path, rel_path: &str) -> Option<String> {
    let rel = format!("{rel_path}.prej");
    let full = safe_wc_join(wc_path, &rel).ok()?;
    if !full.is_file() {
        return None;
    }
    let meta = std::fs::metadata(&full).ok()?;
    if meta.len() > CONFLICT_SIDE_LIMIT_BYTES as u64 {
        return None;
    }
    let bytes = std::fs::read(&full).ok()?;
    let text = String::from_utf8_lossy(&bytes).to_string();
    if text.trim().is_empty() {
        None
    } else {
        Some(text)
    }
}

pub(crate) fn build_conflict_detail(
    wc_path: &Path,
    rel_path: &str,
    entry: Option<&StatusEntry>,
) -> Result<ConflictDetail> {
    let paths = discover_conflict_artifacts(wc_path, rel_path)?;
    let working = read_detail_side(wc_path, Some(rel_path))?;
    // SVN keeps binary conflicts' local side directly in the working file (no `.mine` artifact).
    let mine = if paths.mine.is_none() && working.reason_code == Some(ConflictSideReason::Binary) {
        working.clone()
    } else {
        read_detail_side(wc_path, paths.mine.as_deref())?
    };
    let base = read_detail_side(wc_path, paths.base.as_deref())?;
    let theirs = read_detail_side(wc_path, paths.theirs.as_deref())?;

    let item_conflicted = entry.map(|e| e.item_status == "conflicted").unwrap_or(false);
    let is_property_conflict = entry
        .map(|e| e.props_status == "conflicted")
        .unwrap_or(false);
    let is_tree_conflict = entry.map(|e| e.tree_conflicted).unwrap_or(false);
    let is_binary_conflict =
        item_conflicted && working.reason_code == Some(ConflictSideReason::Binary);
    let is_text_conflict = item_conflicted && !is_binary_conflict;
    let property_description = if is_property_conflict {
        read_property_description(wc_path, rel_path)
    } else {
        None
    };

    Ok(ConflictDetail {
        path: rel_path.to_string(),
        is_text_conflict,
        is_property_conflict,
        is_tree_conflict,
        is_binary_conflict,
        mine,
        base,
        theirs,
        working,
        property_description,
        tree_conflict: None,
    })
}
