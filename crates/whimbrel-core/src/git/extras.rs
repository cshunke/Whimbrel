use super::{malformed, output_message, run, run_logged, utf8};
use crate::{Result, SvnError};
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Remote {
    pub name: String,
    pub fetch_url: String,
    pub push_url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Worktree {
    pub path: String,
    pub head: Option<String>,
    pub branch: Option<String>,
    pub is_main: bool,
    pub is_bare: bool,
    pub locked: bool,
    pub prunable: bool,
}

fn validate_remote_name(name: &str) -> Result<()> {
    if name.is_empty()
        || name.starts_with('-')
        || name.contains('/')
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
    {
        return Err(SvnError::Git("Invalid remote name".into()));
    }
    Ok(())
}

fn validate_remote_url(url: &str) -> Result<()> {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.starts_with('-') {
        return Err(SvnError::Git("Invalid remote URL".into()));
    }
    // Reject custom remote helpers like `ext::...`
    if let Some((scheme, _)) = trimmed.split_once("::") {
        return Err(SvnError::Git(format!(
            "Unsupported remote transport: {scheme}"
        )));
    }
    if let Some((scheme, _)) = trimmed.split_once("://") {
        if !matches!(
            scheme.to_ascii_lowercase().as_str(),
            "https" | "http" | "ssh" | "git" | "file"
        ) {
            return Err(SvnError::Git(format!("Unsupported URL protocol: {scheme}")));
        }
    }
    Ok(())
}

pub async fn remotes(path: &Path) -> Result<Vec<Remote>> {
    let out = run(path, &["remote", "-v"]).await?;
    let text = String::from_utf8_lossy(&out.stdout);
    let mut map: BTreeMap<String, (String, String)> = BTreeMap::new();
    for line in text.lines() {
        let Some((name, rest)) = line.split_once('\t') else {
            continue;
        };
        let entry = map
            .entry(name.to_string())
            .or_insert_with(|| (String::new(), String::new()));
        if let Some(url) = rest.strip_suffix(" (fetch)") {
            entry.0 = url.trim().to_string();
        } else if let Some(url) = rest.strip_suffix(" (push)") {
            entry.1 = url.trim().to_string();
        }
    }
    Ok(map
        .into_iter()
        .map(|(name, (fetch_url, push_url))| Remote {
            name,
            push_url: if push_url.is_empty() {
                fetch_url.clone()
            } else {
                push_url
            },
            fetch_url,
        })
        .collect())
}

pub async fn manage_remote(
    path: &Path,
    op: &str,
    name: &str,
    url: Option<&str>,
) -> Result<String> {
    let name = name.trim();
    validate_remote_name(name)?;
    let out = match op {
        "add" => {
            let url = url.unwrap_or_default().trim();
            validate_remote_url(url)?;
            run_logged(path, &["remote", "add", "--", name, url]).await?
        }
        "setUrl" => {
            let url = url.unwrap_or_default().trim();
            validate_remote_url(url)?;
            run_logged(path, &["remote", "set-url", "--", name, url]).await?
        }
        "remove" => run_logged(path, &["remote", "remove", name]).await?,
        _ => return Err(SvnError::Git("Unknown remote operation".into())),
    };
    Ok(output_message(&out))
}

pub async fn manage_tag(
    path: &Path,
    op: &str,
    name: &str,
    commit: Option<&str>,
    message: Option<&str>,
) -> Result<String> {
    let name = name.trim();
    if name.is_empty() || name.starts_with('-') || matches!(name, "HEAD" | "@") {
        return Err(SvnError::Git("Invalid tag name".into()));
    }
    run(path, &["check-ref-format", &format!("refs/tags/{name}")]).await?;
    let out = match op {
        "create" => {
            let mut args: Vec<&str> = vec!["tag"];
            let msg = message.map(str::trim).unwrap_or_default();
            if !msg.is_empty() {
                args.extend(["-a", name, "-m", msg]);
            } else {
                args.push(name);
            }
            if let Some(target) = commit.map(str::trim).filter(|s| !s.is_empty()) {
                if !(4..=64).contains(&target.len())
                    || !target.bytes().all(|b| b.is_ascii_hexdigit())
                {
                    return Err(SvnError::Git("Expected a Git commit ID".into()));
                }
                args.push(target);
            }
            run_logged(path, &args).await?
        }
        "delete" => run_logged(path, &["tag", "-d", "--", name]).await?,
        "push" => {
            let refspec = format!("refs/tags/{name}");
            let remote = super::default_remote(path)
                .await?
                .ok_or_else(|| SvnError::Git("No remote configured".into()))?;
            run_logged(path, &["push", &remote, &refspec]).await?
        }
        _ => return Err(SvnError::Git("Unknown tag operation".into())),
    };
    Ok(output_message(&out))
}

pub async fn worktrees(path: &Path) -> Result<Vec<Worktree>> {
    let out = run(path, &["worktree", "list", "--porcelain"]).await?;
    let text = utf8(&out.stdout)?;
    let mut result = Vec::new();
    let mut current: Option<Worktree> = None;

    let flush = |cur: &mut Option<Worktree>, list: &mut Vec<Worktree>| {
        if let Some(mut wt) = cur.take() {
            wt.is_main = list.is_empty();
            list.push(wt);
        }
    };

    for line in text.lines() {
        if line.is_empty() {
            flush(&mut current, &mut result);
            continue;
        }
        if let Some(wt_path) = line.strip_prefix("worktree ") {
            flush(&mut current, &mut result);
            current = Some(Worktree {
                path: wt_path.to_string(),
                head: None,
                branch: None,
                is_main: false,
                is_bare: false,
                locked: false,
                prunable: false,
            });
        } else if let Some(wt) = current.as_mut() {
            if let Some(head) = line.strip_prefix("HEAD ") {
                wt.head = Some(head.to_string());
            } else if let Some(branch) = line.strip_prefix("branch ") {
                wt.branch = Some(
                    branch
                        .strip_prefix("refs/heads/")
                        .unwrap_or(branch)
                        .to_string(),
                );
            } else if line == "bare" {
                wt.is_bare = true;
            } else if line == "locked" || line.starts_with("locked ") {
                wt.locked = true;
            } else if line == "prunable" || line.starts_with("prunable ") {
                wt.prunable = true;
            }
        }
    }
    flush(&mut current, &mut result);
    Ok(result)
}

pub async fn manage_worktree(
    path: &Path,
    op: &str,
    worktree_path: &str,
    branch: Option<&str>,
    create_branch: bool,
) -> Result<String> {
    let wt_path = worktree_path.trim();
    if wt_path.is_empty() || wt_path.starts_with('-') {
        return Err(SvnError::Git("Invalid worktree path".into()));
    }
    let out = match op {
        "add" => {
            let branch_name = branch.map(str::trim).filter(|s| !s.is_empty());
            if let Some(b) = branch_name {
                if b.starts_with('-') || matches!(b, "HEAD" | "@") {
                    return Err(SvnError::Git("Invalid branch name".into()));
                }
                run(path, &["check-ref-format", &format!("refs/heads/{b}")]).await?;
            }
            match (branch_name, create_branch) {
                (Some(b), true) => {
                    run_logged(path, &["worktree", "add", "-b", b, "--", wt_path]).await?
                }
                (Some(b), false) => {
                    run_logged(path, &["worktree", "add", "--", wt_path, b]).await?
                }
                (None, _) => {
                    run_logged(path, &["worktree", "add", "--detach", "--", wt_path]).await?
                }
            }
        }
        "remove" => {
            let list = worktrees(path).await?;
            let target = list
                .iter()
                .find(|w| w.path == wt_path)
                .ok_or_else(|| SvnError::Git("Worktree not found".into()))?;
            if target.is_main {
                return Err(SvnError::Git("Cannot remove the main worktree".into()));
            }
            run_logged(path, &["worktree", "remove", "--", &target.path]).await?
        }
        _ => return Err(malformed()),
    };
    Ok(output_message(&out))
}
