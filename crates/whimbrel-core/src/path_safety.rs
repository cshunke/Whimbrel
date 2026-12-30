use crate::error::{Result, SvnError};
use std::path::{Component, Path, PathBuf};

/// Resolve a repository-relative path inside `wc_path`, rejecting absolute paths,
/// `..` traversal and symlink escapes. Works for files that do not exist yet
/// (unversioned files) by validating the nearest existing ancestor.
pub fn safe_wc_join(wc_path: &Path, rel: &str) -> Result<PathBuf> {
    if rel.trim().is_empty() {
        return Err(SvnError::Git("Expected a relative working-copy path".into()));
    }
    let rel_path = Path::new(rel);
    if rel_path.is_absolute() {
        return Err(SvnError::Git(
            "Absolute paths are not allowed inside the working copy".into(),
        ));
    }
    if rel_path.components().any(|c| {
        matches!(
            c,
            Component::ParentDir | Component::RootDir | Component::Prefix(_)
        )
    }) {
        return Err(SvnError::Git(
            "Path traversal is not allowed inside the working copy".into(),
        ));
    }
    let candidate = wc_path.join(rel_path);
    if candidate.exists() {
        let root = wc_path
            .canonicalize()
            .map_err(|e| SvnError::Storage(e.to_string()))?;
        let real = candidate
            .canonicalize()
            .map_err(|e| SvnError::Storage(e.to_string()))?;
        if !real.starts_with(&root) {
            return Err(SvnError::Git(
                "Path escapes the working copy through a symlink".into(),
            ));
        }
    } else {
        // Walk up to the nearest existing ancestor and verify it stays inside the working copy.
        let mut probe = candidate.as_path();
        let mut rest = Vec::new();
        while !probe.exists() {
            // `exists()` follows symlinks and returns false for dangling links; reject
            // them explicitly so a missing target can't redirect writes outside the root.
            if !rest.is_empty() {
                if let Ok(meta) = std::fs::symlink_metadata(probe) {
                    if meta.file_type().is_symlink() {
                        return Err(SvnError::Git(
                            "Path escapes the working copy through a symlink".into(),
                        ));
                    }
                }
            }
            if let Some(name) = probe.file_name() {
                rest.push(name.to_os_string());
            }
            match probe.parent() {
                Some(parent) => probe = parent,
                None => break,
            }
        }
        if probe.exists() {
            let root = wc_path
                .canonicalize()
                .map_err(|e| SvnError::Storage(e.to_string()))?;
            let parent_real = probe
                .canonicalize()
                .map_err(|e| SvnError::Storage(e.to_string()))?;
            if !parent_real.starts_with(&root) {
                return Err(SvnError::Git(
                    "Path escapes the working copy through a symlink".into(),
                ));
            }
        }
        // Ensure lexical normalization never leaves the root even for missing paths.
        let mut normalized = wc_path.to_path_buf();
        for component in rel_path.components() {
            if let Component::Normal(part) = component {
                normalized.push(part);
            }
        }
        let _ = rest;
        return Ok(normalized);
    }
    Ok(candidate)
}

/// Escape a SVN CLI target that may contain `@` so SVN doesn't interpret the
/// last `@...` as a peg revision.
pub fn escape_svn_target(target: &str) -> String {
    let path_part = target.rsplit('/').next().unwrap_or(target);
    if path_part.contains('@') {
        format!("{target}@")
    } else {
        target.to_string()
    }
}

/// Escape a relative path for the SVN CLI and append an optional peg revision.
pub fn svn_peg_target(rel: &str, revision: Option<i64>) -> String {
    match revision {
        Some(rev) => format!("{rel}@{rev}"),
        None => escape_svn_target(rel),
    }
}

fn encode_segment(segment: &str) -> String {
    let mut out = String::with_capacity(segment.len());
    for byte in segment.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                out.push(byte as char);
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

fn hex_value(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

/// Decode percent-encoded bytes in a SVN URL path back to raw path text.
pub fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_value(bytes[i + 1]), hex_value(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Join a repository URL with a raw relative path, percent-encoding each segment.
pub fn join_svn_url(base: &str, rel: &str) -> String {
    let base = base.trim_end_matches('/');
    let rel = rel.trim_start_matches('/');
    if rel.is_empty() {
        return base.to_string();
    }
    let encoded: Vec<String> = rel
        .split('/')
        .filter(|s| !s.is_empty())
        .map(encode_segment)
        .collect();
    format!("{base}/{}", encoded.join("/"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_traversal_and_absolute_paths() {
        let root = std::env::temp_dir().join(format!("whimbrel-safe-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        assert!(safe_wc_join(&root, "../secret").is_err());
        assert!(safe_wc_join(&root, "/etc/passwd").is_err());
        assert!(safe_wc_join(&root, "a/b.txt").unwrap().ends_with("a/b.txt"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn decodes_percent_encoded_url_paths() {
        assert_eq!(percent_decode("/a%20b/c%20d"), "/a b/c d");
        assert_eq!(percent_decode("/a%402.txt"), "/a@2.txt");
        assert_eq!(percent_decode("/plain"), "/plain");
    }

    #[test]
    fn escapes_peg_and_encodes_url_segments() {
        assert_eq!(escape_svn_target("a@2.txt"), "a@2.txt@");
        assert_eq!(escape_svn_target("plain.txt"), "plain.txt");
        assert_eq!(escape_svn_target("https://user@host/repo"), "https://user@host/repo");
        assert_eq!(escape_svn_target("https://host/repo/a@2.txt"), "https://host/repo/a@2.txt@");
        assert_eq!(
            join_svn_url("https://host/repo/", "dir x/file name.txt"),
            "https://host/repo/dir%20x/file%20name.txt"
        );
    }

    #[cfg(unix)]
    #[test]
    fn allows_leaf_but_rejects_traversed_dangling_symlinks() {
        let root = std::env::temp_dir().join(format!("whimbrel-safe-{}", uuid::Uuid::new_v4()));
        let outside = std::env::temp_dir().join(format!("whimbrel-out-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        let link = root.join("escape");
        std::os::unix::fs::symlink(outside.join("missing"), &link).unwrap();
        // The leaf itself may be a legal dangling symlink, but traversing through it is not.
        assert!(safe_wc_join(&root, "escape").is_ok());
        assert!(safe_wc_join(&root, "escape/new.txt").is_err());
        let _ = std::fs::remove_dir_all(&root);
        let _ = std::fs::remove_dir_all(&outside);
    }
}
