use super::{malformed, output_message, run, run_logged, status, utf8};
use crate::{DiffResult, Result, SvnError};
use serde::{Deserialize, Serialize};
use std::path::Path;
use tokio::{fs, sync::Mutex};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Refs {
    pub local: Vec<String>,
    pub remote: Vec<String>,
    pub tags: Vec<String>,
    pub stashes: Vec<Stash>,
    pub operation: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stash {
    pub id: String,
    pub selector: String,
    pub subject: String,
    pub date: String,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ManageAction {
    RenameBranch,
    DeleteBranch,
    TrackBranch,
    StashSave,
    StashApply,
    StashPop,
    StashDrop,
    CheckoutCommit,
    Merge,
    Rebase,
    CherryPick,
    Revert,
    ResetSoft,
    ResetMixed,
    ContinueOperation,
    AbortOperation,
}

async fn stashes(path: &Path) -> Result<Vec<Stash>> {
    let out = run(
        path,
        &[
            "stash",
            "list",
            "--no-show-signature",
            "-z",
            "--format=%H%x00%gs%x00%cI",
        ],
    )
    .await?;
    let text = String::from_utf8_lossy(&out.stdout);
    let mut fields = text.split_terminator('\0');
    let mut result = Vec::new();
    while let Some(id) = fields.next() {
        result.push(Stash {
            id: id.into(),
            selector: format!("stash@{{{}}}", result.len()),
            subject: fields.next().ok_or_else(malformed)?.into(),
            date: fields.next().ok_or_else(malformed)?.into(),
        });
    }
    Ok(result)
}

// Use the per-worktree Git directory, including for linked worktrees. A rebase
// may also leave CHERRY_PICK_HEAD, but must be managed by rebase itself.
async fn operation(path: &Path) -> Result<Option<&'static str>> {
    let out = run(path, &["rev-parse", "--absolute-git-dir"]).await?;
    let dir = Path::new(utf8(&out.stdout)?.trim_end_matches('\n'));
    for (marker, name) in [
        ("rebase-merge", "rebase"),
        ("rebase-apply/applying", "am"),
        ("rebase-apply", "rebase"),
        ("MERGE_HEAD", "merge"),
        ("CHERRY_PICK_HEAD", "cherry-pick"),
        ("REVERT_HEAD", "revert"),
        ("sequencer", "sequence"),
    ] {
        if fs::try_exists(dir.join(marker)).await? {
            return Ok(Some(name));
        }
    }
    Ok(None)
}

fn recoverable(name: &str) -> bool {
    matches!(name, "cherry-pick" | "revert" | "merge" | "rebase")
}

pub async fn refs(path: &Path) -> Result<Refs> {
    let out = run(
        path,
        &[
            "for-each-ref",
            "--format=%(refname)%00%(symref)",
            "refs/heads/",
            "refs/remotes/",
            "refs/tags/",
        ],
    )
    .await?;
    let mut local = Vec::new();
    let mut remote = Vec::new();
    let mut tags = Vec::new();
    for line in utf8(&out.stdout)?.lines() {
        let (name, symbolic) = line.split_once('\0').ok_or_else(malformed)?;
        if let Some(name) = name.strip_prefix("refs/heads/") {
            local.push(name.into());
        } else if let Some(name) = name.strip_prefix("refs/remotes/") {
            if symbolic.is_empty() && !name.ends_with("/HEAD") {
                remote.push(name.into());
            }
        } else if let Some(name) = name.strip_prefix("refs/tags/") {
            tags.push(name.into());
        }
    }
    Ok(Refs {
        local,
        remote,
        tags,
        stashes: stashes(path).await?,
        operation: operation(path)
            .await?
            .filter(|op| recoverable(op))
            .map(str::to_owned),
    })
}

async fn verify_stash(path: &Path, id: &str, selector: Option<&str>) -> Result<Stash> {
    stashes(path)
        .await?
        .into_iter()
        .find(|s| s.id == id && selector.is_none_or(|name| s.selector == name))
        .ok_or_else(|| {
            SvnError::Git("Stash changed or no longer exists. Refresh the stash list.".into())
        })
}

pub async fn stash_diff(path: &Path, id: &str) -> Result<DiffResult> {
    let stash = verify_stash(path, id, None).await?;
    let out = run(
        path,
        &[
            "-c",
            "core.quotepath=false",
            "stash",
            "show",
            "--patch",
            "--include-untracked",
            "--no-ext-diff",
            "--no-textconv",
            "--no-color",
            id,
        ],
    )
    .await?;
    let patch = String::from_utf8_lossy(&out.stdout).into_owned();
    Ok(DiffResult {
        path: stash.selector,
        is_binary: patch.lines().any(|line| line.starts_with("Binary files ")),
        is_image: false,
        is_unchanged: patch.is_empty(),
        unified_diff: patch,
        plain_content: None,
        base_image_data_url: None,
        working_image_data_url: None,
    })
}

async fn stash_action(
    path: &Path,
    action: ManageAction,
    id: &str,
    selector: &str,
) -> Result<String> {
    verify_stash(path, id, Some(selector)).await?;
    if action != ManageAction::StashDrop {
        // Apply by immutable ID. On conflicts, never drop the entry. Even on
        // success the reflog may have shifted while Git was applying changes.
        let applied = run_logged(path, &["stash", "apply", id]).await?;
        if action == ManageAction::StashApply {
            return Ok(output_message(&applied));
        }
        verify_stash(path, id, Some(selector))
            .await
            .map_err(|err| SvnError::Git(format!("Stash applied but not dropped. {err}")))?;
    }
    let dropped = run_logged(path, &["stash", "drop", &format!("refs/{selector}")]).await?;
    Ok(output_message(&dropped))
}

async fn validate_branch(path: &Path, name: &str) -> Result<()> {
    if name.is_empty() || name.starts_with('-') || matches!(name, "HEAD" | "@") {
        return Err(SvnError::Git("Invalid branch name".into()));
    }
    run(path, &["check-ref-format", &format!("refs/heads/{name}")]).await?;
    Ok(())
}

async fn validate_commit(path: &Path, id: &str, reject_merge: bool) -> Result<()> {
    if !matches!(id.len(), 40 | 64) || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(SvnError::Git("Expected a full Git commit ID".into()));
    }
    let out = run(path, &["rev-list", "-1", "--parents", id, "--"]).await?;
    let mut fields = utf8(&out.stdout)?.split_whitespace();
    if fields.next() != Some(id) {
        return Err(SvnError::Git("Expected a full Git commit ID".into()));
    }
    if reject_merge && fields.count() > 1 {
        return Err(SvnError::Git(
            "Cannot cherry-pick or revert a merge commit".into(),
        ));
    }
    Ok(())
}

async fn integration_target(path: &Path, target: &str) -> Result<String> {
    let head = run(path, &["symbolic-ref", "--quiet", "HEAD"])
        .await
        .map_err(|_| SvnError::Git("Switch to a local branch first".into()))?;
    let branch = utf8(&head.stdout)?.trim_end_matches('\n');
    if !branch.starts_with("refs/heads/") || target == branch {
        return Err(SvnError::Git(
            "Select a different branch to integrate".into(),
        ));
    }
    if !target.starts_with("refs/heads/") && !target.starts_with("refs/remotes/") {
        return Err(SvnError::Git(
            "Expected a full local or remote branch ref".into(),
        ));
    }
    run(path, &["check-ref-format", target]).await?;
    let out = run(
        path,
        &[
            "for-each-ref",
            "--format=%(refname)%00%(symref)%00%(objecttype)%00%(objectname)",
            "--",
            target,
        ],
    )
    .await?;
    // Match exactly (for-each-ref also matches descendants) and pin the tip
    // so Git cannot resolve a different revision after the collision check.
    let tip = utf8(&out.stdout)?
        .lines()
        .find_map(|line| {
            let mut fields = line.split('\0');
            match (fields.next(), fields.next(), fields.next()) {
                (Some(name), Some(""), Some("commit")) if name == target => fields.next(),
                _ => None,
            }
        })
        .ok_or_else(|| SvnError::Git("Expected a non-symbolic branch ref".into()))?;

    // Rebase and non-fast-forward merges can overwrite ignored files even
    // with merge's --no-overwrite-ignore. Check added paths and their parents.
    let added = run(
        path,
        &[
            "diff",
            "--no-relative",
            "--no-ext-diff",
            "--no-renames",
            "--diff-filter=A",
            "--name-only",
            "-z",
            "HEAD",
            tip,
            "--",
        ],
    )
    .await?;
    let root = super::root(path).await?.ok_or_else(malformed)?;
    for file in utf8(&added.stdout)?.split_terminator('\0') {
        if super::working_file(&root, file).await?.is_some() {
            return Err(SvnError::Git(format!(
                "Move the untracked or ignored file first: {file}"
            )));
        }
    }
    Ok(tip.to_owned())
}

pub async fn manage(
    path: &Path,
    action: ManageAction,
    target: Option<&str>,
    value: Option<&str>,
    expected_head: Option<&str>,
) -> Result<String> {
    use ManageAction::*;
    // Serialize checks and writes across app windows, particularly stash drops
    // where the Git CLI only accepts a positional selector.
    static WRITER: Mutex<()> = Mutex::const_new(());
    let _guard = WRITER.lock().await;
    let target = target.unwrap_or_default();
    let value = value.unwrap_or_default();
    let history = matches!(
        action,
        CheckoutCommit | CherryPick | Revert | ResetSoft | ResetMixed
    );
    let integration = matches!(action, Merge | Rebase);
    let recovery = matches!(action, ContinueOperation | AbortOperation);
    let current = status(path).await?;
    if (history || integration || recovery || expected_head.is_some())
        && (expected_head.is_none() || current.head.as_deref() != expected_head)
    {
        return Err(SvnError::Git(
            "Expected HEAD is missing or stale. Refresh the repository.".into(),
        ));
    }
    let active = operation(path).await?;
    if recovery {
        if !recoverable(target) || active != Some(target) {
            return Err(SvnError::Git("No matching operation in progress".into()));
        }
        let flag = if action == ContinueOperation {
            "--continue"
        } else {
            "--abort"
        };
        return Ok(output_message(&run_logged(path, &[target, flag]).await?));
    }
    if let Some(name) = active {
        return Err(SvnError::Git(format!("Finish the current {name} first")));
    }
    if (history || integration || matches!(action, StashApply | StashPop))
        && current.files.iter().any(|file| file.index != "?")
    {
        return Err(SvnError::Git(
            "Commit or stash tracked changes first".into(),
        ));
    }
    if history {
        validate_commit(path, target, matches!(action, CherryPick | Revert)).await?;
    }
    let out = match action {
        RenameBranch | DeleteBranch => {
            validate_branch(path, target).await?;
            if action == RenameBranch {
                validate_branch(path, value).await?;
                run_logged(path, &["branch", "-m", "--", target, value]).await?
            } else {
                run_logged(path, &["branch", "-d", "--", target]).await?
            }
        }
        TrackBranch => {
            validate_branch(path, value).await?;
            if !refs(path).await?.remote.iter().any(|name| name == target) {
                return Err(SvnError::Git("Expected a remote branch".into()));
            }
            run_logged(
                path,
                &[
                    "switch",
                    "--no-overwrite-ignore",
                    "-c",
                    value,
                    "--track",
                    "--",
                    &format!("refs/remotes/{target}"),
                ],
            )
            .await?
        }
        StashSave => {
            // Git uses its own pathspec magic to clean files after stashing
            // untracked changes. No caller-supplied paths go to this command.
            let mut args = vec!["--no-literal-pathspecs", "stash", "push"];
            match target {
                "all" => args.push("--include-untracked"),
                "tracked" => (),
                _ => return Err(SvnError::Git("Choose tracked or all changes".into())),
            }
            if !value.trim().is_empty() {
                args.extend(["-m", value]);
            }
            run_logged(path, &args).await?
        }
        StashApply | StashPop | StashDrop => {
            return stash_action(path, action, target, value).await
        }
        CheckoutCommit => {
            run_logged(
                path,
                &["switch", "--no-overwrite-ignore", "--detach", "--", target],
            )
            .await?
        }
        Merge | Rebase => {
            let mut args = match (action, value) {
                (Merge, "" | "no-ff") => vec!["merge", "--no-edit", "--no-overwrite-ignore"],
                (Rebase, "") => vec!["-c", "rebase.updateRefs=false", "rebase"],
                _ => return Err(SvnError::Git("Invalid merge or rebase option".into())),
            };
            if value == "no-ff" {
                args.push("--no-ff");
            }
            let tip = integration_target(path, target).await?;
            args.extend(["--no-autostash", "--", &tip]);
            run_logged(path, &args).await?
        }
        CherryPick => run_logged(path, &["cherry-pick", "--no-edit", target]).await?,
        Revert => run_logged(path, &["revert", "--no-edit", target]).await?,
        ResetSoft => run_logged(path, &["reset", "--soft", target, "--"]).await?,
        ResetMixed => run_logged(path, &["reset", "--mixed", target, "--"]).await?,
        ContinueOperation | AbortOperation => unreachable!(),
    };
    Ok(output_message(&out))
}
