use crate::models::HygieneIssue;
use crate::path_safety::safe_wc_join;
use std::path::Path;

const LARGE_FILE_BYTES: u64 = 1_000_000;

/// Offline pre-commit checks. Pure heuristic, never blocks a commit.
pub fn analyze_paths(wc_path: &Path, paths: &[String]) -> Vec<HygieneIssue> {
    let mut issues = Vec::new();
    for rel in paths {
        let full = match safe_wc_join(wc_path, rel) {
            Ok(path) => path,
            Err(_) => continue,
        };
        let meta = match std::fs::metadata(&full) {
            Ok(m) if m.is_file() => m,
            _ => continue,
        };
        if meta.len() > LARGE_FILE_BYTES {
            issues.push(HygieneIssue {
                path: rel.clone(),
                rule: "large-file".into(),
                line: None,
                detail: Some(format!("{:.1} MB", meta.len() as f64 / 1_048_576.0)),
            });
        }
        if meta.len() > 5_000_000 {
            continue;
        }
        let bytes = match std::fs::read(&full) {
            Ok(b) => b,
            Err(_) => continue,
        };
        if bytes.iter().take(8192).any(|&b| b == 0) {
            continue;
        }
        let text = String::from_utf8_lossy(&bytes).to_string();
        analyze_text(rel, &text, &mut issues);
    }
    issues
}

pub fn analyze_text(rel: &str, text: &str, issues: &mut Vec<HygieneIssue>) {
    if text.is_empty() {
        return;
    }

    let mut trailing_count = 0usize;
    let mut trailing_first: Option<usize> = None;
    let mut conflict_first: Option<usize> = None;
    let mut secret_first: Option<usize> = None;
    let mut secret_detail: Option<String> = None;
    let mut debug_first: Option<usize> = None;
    let mut debug_detail: Option<String> = None;

    for (idx, line) in text.lines().enumerate() {
        let n = idx + 1;
        if line.ends_with(' ') || line.ends_with('\t') {
            trailing_count += 1;
            if trailing_first.is_none() {
                trailing_first = Some(n);
            }
        }
        let trimmed = line.trim_start();
        if conflict_first.is_none()
            && (trimmed.starts_with("<<<<<<< ")
                || trimmed.starts_with(">>>>>>> ")
                || (trimmed == "=======" && text.contains("<<<<<<<")))
        {
            conflict_first = Some(n);
        }
        let lower = trimmed.to_ascii_lowercase();
        if secret_first.is_none() {
            let marker = if lower.contains("-----begin") && lower.contains("private key-----") {
                Some("private-key")
            } else if lower.contains("aws_secret_access_key") {
                Some("aws-secret")
            } else if lower.contains("ghp_") && trimmed.len() > 30 {
                Some("github-token")
            } else if lower.contains("sk_live_") {
                Some("stripe-key")
            } else {
                None
            };
            if let Some(m) = marker {
                secret_first = Some(n);
                secret_detail = Some(m.to_string());
            }
        }
        if debug_first.is_none() {
            let dbg_marker = if trimmed.starts_with("console.log(") {
                Some("console.log")
            } else if trimmed.starts_with("dbg!(") {
                Some("dbg!")
            } else if trimmed == "debugger;" {
                Some("debugger")
            } else if trimmed.contains("binding.pry") {
                Some("binding.pry")
            } else if trimmed.starts_with("var_dump(") {
                Some("var_dump")
            } else {
                None
            };
            if let Some(m) = dbg_marker {
                debug_first = Some(n);
                debug_detail = Some(m.to_string());
            }
        }
    }

    if let Some(line) = conflict_first {
        issues.push(HygieneIssue {
            path: rel.to_string(),
            rule: "conflict-marker".into(),
            line: Some(line),
            detail: None,
        });
    }
    if let Some(line) = trailing_first {
        issues.push(HygieneIssue {
            path: rel.to_string(),
            rule: "trailing-whitespace".into(),
            line: Some(line),
            detail: Some(format!("{trailing_count} lines")),
        });
    }
    let has_crlf = text.contains("\r\n");
    let has_bare_lf = text.replace("\r\n", "").contains('\n');
    let has_bare_cr = text.replace("\r\n", "").contains('\r');
    if (has_crlf && has_bare_lf) || (has_crlf && has_bare_cr) {
        issues.push(HygieneIssue {
            path: rel.to_string(),
            rule: "mixed-line-endings".into(),
            line: None,
            detail: None,
        });
    }
    if !text.ends_with('\n') {
        issues.push(HygieneIssue {
            path: rel.to_string(),
            rule: "no-final-newline".into(),
            line: None,
            detail: None,
        });
    }
    if let Some(line) = secret_first {
        issues.push(HygieneIssue {
            path: rel.to_string(),
            rule: "secret".into(),
            line: Some(line),
            detail: secret_detail,
        });
    }
    if let Some(line) = debug_first {
        issues.push(HygieneIssue {
            path: rel.to_string(),
            rule: "debug-print".into(),
            line: Some(line),
            detail: debug_detail,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_common_issues() {
        let mut out = Vec::new();
        analyze_text(
            "a.txt",
            "line with trailing   \nconsole.log(\"x\");\n<<<<<<< HEAD\na\n=======\nb\n>>>>>>> other\nsk_live_abcdef12345678901234567890",
            &mut out,
        );
        let rules: Vec<&str> = out.iter().map(|i| i.rule.as_str()).collect();
        assert!(rules.contains(&"trailing-whitespace"));
        assert!(rules.contains(&"debug-print"));
        assert!(rules.contains(&"conflict-marker"));
        assert!(rules.contains(&"secret"));
        assert!(rules.contains(&"no-final-newline"));
    }

    #[test]
    fn clean_text_has_no_issues() {
        let mut out = Vec::new();
        analyze_text("ok.rs", "fn main() {\n    println!(\"hi\");\n}\n", &mut out);
        assert!(out.is_empty(), "unexpected issues: {out:?}");
    }
}
