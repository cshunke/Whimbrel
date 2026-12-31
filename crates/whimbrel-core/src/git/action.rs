use super::*;

async fn file_action(path: &Path, action: Action, files: &[String]) -> Result<Output> {
    if files.is_empty() {
        return Err(SvnError::Git("Select at least one file".into()));
    }
    let mut args = match action {
        Action::Stage => vec!["add", "-A", "--"],
        // With no explicit tree, path-limited reset also handles an unborn HEAD.
        Action::Unstage => vec!["reset", "-q", "--"],
        Action::Discard => vec!["restore", "--worktree", "--"],
        _ => unreachable!(),
    };
    // Status paths are always relative to the worktree root, even in a subdirectory.
    let root = root(path)
        .await?
        .ok_or_else(|| SvnError::Git("Select a Git working tree".into()))?;
    let current = status(&root).await?;
    for file in files {
        validate_file(file)?;
        let item = current
            .files
            .iter()
            .find(|item| &item.path == file)
            .ok_or_else(|| SvnError::Git(format!("File is no longer changed: {file}")))?;
        if matches!(action, Action::Discard)
            && (item.conflicted || matches!(item.worktree.as_str(), "?" | "." | "R" | "C"))
        {
            return Err(SvnError::Git(format!(
                "Cannot restore {file} from the index"
            )));
        }
        if matches!(action, Action::Discard) {
            working_file(&root, file).await?;
        }
        if matches!(action, Action::Unstage) && item.index == "R"
            || matches!(action, Action::Stage) && item.worktree == "R"
        {
            args.push(item.previous_path.as_deref().ok_or_else(malformed)?);
        }
        args.push(file);
    }
    run_logged(&root, &args).await
}

pub async fn action(
    path: &Path,
    action: Action,
    files: &[String],
    value: Option<&str>,
) -> Result<String> {
    let value = value.unwrap_or_default();
    let (pull_mode, auto_prune) = runtime_config()
        .read()
        .map(|c| (c.pull_mode.clone(), c.auto_prune))
        .unwrap_or_else(|_| ("ff-only".into(), false));
    let out = match action {
        Action::Stage | Action::Unstage | Action::Discard => {
            file_action(path, action, files).await?
        }
        Action::Commit if value.trim().is_empty() => {
            return Err(SvnError::Git("Enter a commit message".into()))
        }
        Action::Commit => run_logged(path, &["commit", "-m", value]).await?,
        Action::Amend if value.trim().is_empty() => {
            run_logged(path, &["commit", "--amend", "--no-edit"]).await?
        }
        Action::Amend => run_logged(path, &["commit", "--amend", "-m", value]).await?,
        Action::Fetch => {
            if auto_prune {
                run_logged(path, &["fetch", "--prune"]).await?
            } else {
                run_logged(path, &["fetch"]).await?
            }
        }
        Action::Pull => match pull_mode.as_str() {
            "rebase" => run_logged(path, &["pull", "--rebase"]).await?,
            "merge" => run_logged(path, &["pull", "--no-rebase"]).await?,
            _ => run_logged(path, &["pull", "--ff-only"]).await?,
        },
        Action::Push => {
            let current = status(path).await?;
            let remote = default_remote(path).await?;
            if current.upstream.is_some() {
                run_logged(path, &["push"]).await?
            } else {
                let branch = current
                    .branch
                    .ok_or_else(|| SvnError::Git("Switch to a branch before pushing".into()))?;
                let remote = remote.as_deref().unwrap_or("origin");
                run_logged(
                    path,
                    &[
                        "push",
                        "--set-upstream",
                        remote,
                        &format!("refs/heads/{branch}"),
                    ],
                )
                .await?
            }
        }
        Action::Switch | Action::CreateBranch => {
            if value.starts_with('-') || value.is_empty() || value == "HEAD" || value == "@" {
                return Err(SvnError::Git("Invalid branch name".into()));
            }
            run(path, &["check-ref-format", &format!("refs/heads/{value}")]).await?;
            if matches!(action, Action::Switch) {
                run_logged(path, &["switch", "--no-guess", "--", value]).await?
            } else {
                run_logged(path, &["switch", "-c", value]).await?
            }
        }
    };
    Ok(output_message(&out))
}
