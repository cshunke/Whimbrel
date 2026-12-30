use crate::error::{Result, SvnError};
use crate::path_safety::safe_wc_join;
use std::path::Path;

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


/// Split a user-configured command line into program + args, honoring single/double quotes.
pub fn split_command_line(input: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut quote: Option<char> = None;
    let mut has_token = false;
    let mut chars = input.chars().peekable();
    while let Some(ch) = chars.next() {
        if let Some(q) = quote {
            if ch == q {
                quote = None;
            } else if ch == '\\' && q == '"' {
                if let Some(&next) = chars.peek() {
                    if next == '"' || next == '\\' {
                        cur.push(chars.next().unwrap());
                        continue;
                    }
                }
                cur.push(ch);
            } else {
                cur.push(ch);
            }
        } else if ch == '\'' || ch == '"' {
            quote = Some(ch);
            has_token = true;
        } else if ch == '\\' {
            if let Some(&next) = chars.peek() {
                if next.is_whitespace() || next == '\'' || next == '"' {
                    cur.push(chars.next().unwrap());
                    has_token = true;
                    continue;
                }
            }
            cur.push(ch);
            has_token = true;
        } else if ch.is_whitespace() {
            if has_token {
                out.push(std::mem::take(&mut cur));
                has_token = false;
            }
        } else {
            cur.push(ch);
            has_token = true;
        }
    }
    if has_token {
        out.push(cur);
    }
    out
}

/// Removes stale per-invocation external-diff temp directories (older than 24h).
pub fn cleanup_old_diff_dirs(root: &Path) {
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };
    let max_age = std::time::Duration::from_secs(24 * 60 * 60);
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else { continue };
        if !meta.is_dir() {
            continue;
        }
        let old = meta
            .modified()
            .ok()
            .and_then(|m| m.elapsed().ok())
            .map(|age| age > max_age)
            .unwrap_or(false);
        if old {
            let _ = std::fs::remove_dir_all(path);
        }
    }
}


#[cfg(test)]
mod tests {
    use super::*;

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

    #[test]
    fn split_command_line_honors_quotes_and_escapes() {
        assert_eq!(
            split_command_line(r#"code --wait "my file.txt" 'single quoted' a\ b"#),
            vec!["code", "--wait", "my file.txt", "single quoted", "a b"]
        );
        assert!(split_command_line("   ").is_empty());
    }

    #[test]
    fn cleanup_old_diff_dirs_keeps_fresh_dirs() {
        let dir = tempfile::TempDir::new().unwrap();
        let fresh = dir.path().join("recent");
        std::fs::create_dir(&fresh).unwrap();
        cleanup_old_diff_dirs(dir.path());
        assert!(fresh.exists());
    }
}
