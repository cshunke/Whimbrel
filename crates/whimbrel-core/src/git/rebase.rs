use super::management::{
    git_dir, is_ancestor, operation, portability_path, quoted_editor_path, validate_commit,
    RebaseCommit, RebaseTodoItem, WRITER,
};
use super::{malformed, output_message, run, run_logged_env, status, utf8};
use crate::{Result, SvnError};
use std::collections::HashSet;
use std::path::Path;
use tokio::fs;

async fn rebase_plan_unlocked(
    path: &Path,
    base: &str,
    expected_head: &str,
) -> Result<Vec<RebaseCommit>> {
    let current = status(path).await?;
    if current.head.as_deref() != Some(expected_head) {
        return Err(SvnError::Git(
            "Expected HEAD is missing or stale. Refresh the repository.".into(),
        ));
    }
    if let Some(name) = operation(path).await? {
        return Err(SvnError::Git(format!("Finish the current {name} first")));
    }
    if current.files.iter().any(|file| file.index != "?") {
        return Err(SvnError::Git(
            "Commit or stash tracked changes first".into(),
        ));
    }
    validate_commit(path, base, false).await?;
    if !is_ancestor(path, base, expected_head).await? {
        return Err(SvnError::Git(
            "Selected base is not an ancestor of HEAD".into(),
        ));
    }
    let range = format!("{base}..{expected_head}");
    let out = run(
        path,
        &[
            "log",
            "-z",
            "--reverse",
            "--no-show-signature",
            "--format=%H%x00%P%x00%B",
            &range,
            "--",
        ],
    )
    .await?;
    let fields: Vec<&str> = utf8(&out.stdout)?.split_terminator('\0').collect();
    if !fields.len().is_multiple_of(3) {
        return Err(malformed());
    }
    let mut commits = Vec::new();
    for chunk in fields.chunks(3) {
        let parents: Vec<String> = chunk[1]
            .split_whitespace()
            .map(str::to_owned)
            .collect();
        if parents.len() > 1 {
            return Err(SvnError::Git(
                "Interactive rebase does not support merge commits in the selected range".into(),
            ));
        }
        let message = chunk[2];
        commits.push(RebaseCommit {
            id: chunk[0].to_string(),
            parents,
            subject: message.lines().next().unwrap_or("").to_string(),
            original_message: message.to_string(),
        });
    }
    Ok(commits)
}

pub async fn rebase_plan(
    path: &Path,
    base: &str,
    expected_head: &str,
) -> Result<Vec<RebaseCommit>> {
    let _guard = WRITER.lock().await;
    rebase_plan_unlocked(path, base, expected_head).await
}

fn validate_rebase_plan(commits: &[RebaseCommit], plan: &[RebaseTodoItem]) -> Result<()> {
    if plan.len() != commits.len() {
        return Err(SvnError::Git(
            "Rebase plan must include every commit in the range".into(),
        ));
    }
    let commit_ids: HashSet<&str> = commits.iter().map(|commit| commit.id.as_str()).collect();
    let mut seen: HashSet<&str> = HashSet::new();
    let mut kept = 0usize;
    let mut has_previous = false;
    for item in plan {
        if !commit_ids.contains(item.id.as_str()) || !seen.insert(item.id.as_str()) {
            return Err(SvnError::Git(
                "Rebase plan contains an unknown or duplicate commit".into(),
            ));
        }
        let action = item.action.as_str();
        if !matches!(action, "pick" | "reword" | "squash" | "fixup" | "drop") {
            return Err(SvnError::Git("Invalid rebase action".into()));
        }
        if action == "drop" {
            continue;
        }
        if matches!(action, "squash" | "fixup") && !has_previous {
            return Err(SvnError::Git(
                "Squash or fixup needs a previous kept commit".into(),
            ));
        }
        if matches!(action, "reword" | "squash") {
            let message = item.message.as_deref().unwrap_or("");
            if message.trim().is_empty() {
                return Err(SvnError::Git("Commit message cannot be empty".into()));
            }
            if message.contains('\0') {
                return Err(SvnError::Git("Commit message cannot contain NUL".into()));
            }
        }
        kept += 1;
        has_previous = true;
    }
    if kept == 0 {
        return Err(SvnError::Git("At least one commit must be kept".into()));
    }
    Ok(())
}

pub async fn interactive_rebase(
    path: &Path,
    base: &str,
    expected_head: &str,
    plan: &[RebaseTodoItem],
) -> Result<String> {
    let _guard = WRITER.lock().await;
    let commits = rebase_plan_unlocked(path, base, expected_head).await?;
    validate_rebase_plan(&commits, plan)?;

    let plan_dir = git_dir(path).await?.join("whimbrel-rebase-plan");
    if fs::try_exists(&plan_dir).await? {
        fs::remove_dir_all(&plan_dir).await?;
    }
    let messages_dir = plan_dir.join("messages");
    fs::create_dir_all(&messages_dir).await?;
    let seq_script = plan_dir.join("seq.sh");
    let msg_script = plan_dir.join("msg.sh");
    fs::write(
        &seq_script,
        "#!/bin/sh\ncat \"$WHIMBREL_SEQUENCE_TODO\" > \"$1\"\n",
    )
    .await?;
    fs::write(
        &msg_script,
        "#!/bin/sh\nn=$(cat \"$WHIMBREL_REBASE_STATE_DIR/msgnum\" 2>/dev/null)\nif [ -n \"$n\" ] && [ -f \"$WHIMBREL_MESSAGES_DIR/$n\" ]; then\n  cat \"$WHIMBREL_MESSAGES_DIR/$n\" > \"$1\"\nfi\n",
    )
    .await?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        for script in [&seq_script, &msg_script] {
            let mut perms = fs::metadata(script).await?.permissions();
            perms.set_mode(0o755);
            fs::set_permissions(script, perms).await?;
        }
    }

    let mut todo = String::new();
    for item in plan {
        todo.push_str(&format!("{} {}\n", item.action, item.id));
    }
    let todo_path = plan_dir.join("todo");
    fs::write(&todo_path, todo).await?;

    let message_content = |message: &str| {
        if message.ends_with('\n') {
            message.to_string()
        } else {
            format!("{message}\n")
        }
    };
    let mut group_end: Option<usize> = None;
    let mut group_squash_message: Option<&str> = None;
    for (index, item) in plan.iter().enumerate() {
        match item.action.as_str() {
            "drop" => {}
            "squash" => {
                group_end = Some(index);
                group_squash_message = item.message.as_deref();
            }
            "fixup" => {
                group_end = Some(index);
            }
            "reword" => {
                if let (Some(end), Some(message)) = (group_end, group_squash_message.take()) {
                    fs::write(
                        messages_dir.join((end + 1).to_string()),
                        message_content(message),
                    )
                    .await?;
                }
                group_end = Some(index);
                fs::write(
                    messages_dir.join((index + 1).to_string()),
                    message_content(item.message.as_deref().unwrap_or("")),
                )
                .await?;
            }
            _ => {
                if let (Some(end), Some(message)) = (group_end, group_squash_message.take()) {
                    fs::write(
                        messages_dir.join((end + 1).to_string()),
                        message_content(message),
                    )
                    .await?;
                }
                group_end = Some(index);
            }
        }
    }
    if let (Some(end), Some(message)) = (group_end, group_squash_message) {
        fs::write(
            messages_dir.join((end + 1).to_string()),
            message_content(message),
        )
        .await?;
    }

    let seq_editor = quoted_editor_path(&seq_script);
    let msg_editor = quoted_editor_path(&msg_script);
    let todo_env = portability_path(&todo_path);
    let messages_env = portability_path(&messages_dir);
    let state_env = portability_path(&git_dir(path).await?.join("rebase-merge"));
    let envs = [
        ("GIT_SEQUENCE_EDITOR", seq_editor.as_str()),
        ("GIT_EDITOR", msg_editor.as_str()),
        ("WHIMBREL_SEQUENCE_TODO", todo_env.as_str()),
        ("WHIMBREL_MESSAGES_DIR", messages_env.as_str()),
        ("WHIMBREL_REBASE_STATE_DIR", state_env.as_str()),
    ];
    let result = run_logged_env(
        path,
        &[
            "-c",
            "rebase.updateRefs=false",
            "-c",
            "rebase.backend=merge",
            "rebase",
            "-i",
            "--no-autostash",
            "--",
            base,
        ],
        &envs,
    )
    .await;
    match result {
        Ok(out) => {
            let _ = fs::remove_dir_all(&plan_dir).await;
            Ok(output_message(&out))
        }
        Err(err) => {
            if operation(path).await.ok().flatten() != Some("rebase") {
                let _ = fs::remove_dir_all(&plan_dir).await;
            }
            Err(err)
        }
    }
}
