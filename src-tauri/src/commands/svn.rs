use super::*;

#[tauri::command]
pub async fn svn_info(
    state: State<'_, AppState>,
    target: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<SvnInfo> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .info(&target, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_status(
    state: State<'_, AppState>,
    wc_path: String,
    show_all: bool,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<Vec<StatusEntry>> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .status(Path::new(&wc_path), show_all, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_diff_file(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    item_status: Option<String>,
    ignore_whitespace: Option<bool>,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<DiffResult> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    let ignore_ws = ignore_whitespace.unwrap_or_else(|| {
        state
            .store
            .load()
            .map(|c| c.settings.diff_ignore_whitespace)
            .unwrap_or(false)
    });
    SvnOps::new(&state.runner)
        .diff_working_file(
            Path::new(&wc_path),
            &rel_path,
            item_status.as_deref(),
            ignore_ws,
            creds.as_ref(),
        )
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_diff_revision(
    state: State<'_, AppState>,
    target: String,
    revision: i64,
    path_filter: Option<String>,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<DiffResult> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .diff_revision(&target, revision, path_filter.as_deref(), creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_update(
    state: State<'_, AppState>,
    wc_path: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .update(Path::new(&wc_path), creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_commit(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
    message: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    let out = SvnOps::new(&state.runner)
        .commit(Path::new(&wc_path), &paths, &message, creds.as_ref())
        .await?;
    let _ = state.store.push_commit_message(&message);
    Ok(out)
}

#[tauri::command]
pub async fn svn_revert(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .revert(Path::new(&wc_path), &paths)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_add(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .add(Path::new(&wc_path), &paths)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_delete(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
    force: bool,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .delete(Path::new(&wc_path), &paths, force)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_cleanup(state: State<'_, AppState>, wc_path: String) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .cleanup(Path::new(&wc_path))
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_resolve(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
    accept: String,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .resolve(Path::new(&wc_path), &paths, &accept)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_conflict_detail(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<ConflictDetail> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .conflict_detail(Path::new(&wc_path), &rel_path, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_read_working_file(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .read_working_file_text(Path::new(&wc_path), &rel_path)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_apply_conflict_merge(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    content: String,
) -> CmdResult<()> {
    SvnOps::new(&state.runner)
        .apply_conflict_merge(Path::new(&wc_path), &rel_path, &content)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_lock(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
    message: Option<String>,
    steal: bool,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .lock(
            Path::new(&wc_path),
            &paths,
            message.as_deref(),
            steal,
            creds.as_ref(),
        )
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_unlock(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
    force: bool,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .unlock(Path::new(&wc_path), &paths, force, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_changelist_add(
    state: State<'_, AppState>,
    wc_path: String,
    name: String,
    paths: Vec<String>,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .changelist_add(Path::new(&wc_path), &name, &paths)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_changelist_remove(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .changelist_remove(Path::new(&wc_path), &paths)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_log(
    state: State<'_, AppState>,
    target: String,
    limit: u32,
    search: Option<String>,
    start_rev: Option<i64>,
    file_path: Option<String>,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<Vec<LogEntry>> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .log(
            &target,
            limit,
            search.as_deref(),
            start_rev,
            file_path.as_deref(),
            creds.as_ref(),
        )
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_add_ignore(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    by_extension: bool,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .add_ignore(Path::new(&wc_path), &rel_path, by_extension)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_list_props(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
) -> CmdResult<Vec<SvnProperty>> {
    SvnOps::new(&state.runner)
        .list_props(Path::new(&wc_path), &rel_path)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_set_prop(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    name: String,
    value: String,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .set_prop(Path::new(&wc_path), &rel_path, &name, &value)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_del_prop(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    name: String,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .del_prop(Path::new(&wc_path), &rel_path, &name)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_create_patch(
    state: State<'_, AppState>,
    wc_path: String,
    paths: Vec<String>,
    dest_file: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    let patch = SvnOps::new(&state.runner)
        .create_patch(Path::new(&wc_path), &paths, creds.as_ref())
        .await?;
    tokio::fs::write(&dest_file, &patch).await.map_err(|e| SerializableError {
        code: "IO".into(),
        message: e.to_string(),
        url: None,
    })?;
    Ok(dest_file)
}

#[tauri::command]
pub async fn svn_apply_patch(
    state: State<'_, AppState>,
    wc_path: String,
    patch_file: String,
    dry_run: bool,
) -> CmdResult<String> {
    SvnOps::new(&state.runner)
        .apply_patch(Path::new(&wc_path), Path::new(&patch_file), dry_run)
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_list(
    state: State<'_, AppState>,
    url: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<Vec<RepoListEntry>> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .list(&url, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_checkout(
    state: State<'_, AppState>,
    url: String,
    dest: String,
    repo_key: Option<String>,
    username: Option<String>,
    group: Option<String>,
) -> CmdResult<WorkspaceConfig> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    let ops = SvnOps::new(&state.runner);
    ops.checkout(&url, Path::new(&dest), creds.as_ref()).await?;
    let info = ops.info(&dest, creds.as_ref()).await?;
    let name = Path::new(&dest)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| dest.clone());
    let clean_group = group.filter(|s| !s.trim().is_empty()).map(|s| s.trim().to_string());
    if let Some(ref g) = clean_group {
        let _ = state.store.add_group("wc", g);
    }
    let wc = WorkingCopy {
        kind: VcsKind::Svn,
        id: Uuid::new_v4().to_string(),
        name,
        path: dest,
        url: info.url,
        repo_root: info.repo_root,
        revision: info.revision,
        username,
        group: clean_group,
    };
    state.store.upsert_working_copy(wc).map_err(Into::into)
}

#[tauri::command]
pub async fn svn_blame(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<Vec<BlameLine>> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .blame(Path::new(&wc_path), &rel_path, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_switch(
    state: State<'_, AppState>,
    wc_path: String,
    target_url: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .switch(Path::new(&wc_path), &target_url, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_merge(
    state: State<'_, AppState>,
    wc_path: String,
    source_url: String,
    revision_range: Option<String>,
    dry_run: bool,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .merge(
            Path::new(&wc_path),
            &source_url,
            revision_range.as_deref(),
            dry_run,
            creds.as_ref(),
        )
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_copy_branch(
    state: State<'_, AppState>,
    src_url: String,
    dst_url: String,
    message: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .copy_branch_or_tag(&src_url, &dst_url, &message, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_mkdir_remote(
    state: State<'_, AppState>,
    url: String,
    message: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .mkdir_remote(&url, &message, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_reverse_merge(
    state: State<'_, AppState>,
    wc_path: String,
    revision: i64,
    path_filter: Option<String>,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .reverse_merge(
            Path::new(&wc_path),
            revision,
            path_filter.as_deref(),
            creds.as_ref(),
        )
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_diff_range(
    state: State<'_, AppState>,
    target: String,
    from_rev: i64,
    to_rev: i64,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .diff_range(&target, from_rev, to_rev, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_delete_remote(
    state: State<'_, AppState>,
    url: String,
    message: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .delete_remote(&url, &message, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_move_remote(
    state: State<'_, AppState>,
    src_url: String,
    dst_url: String,
    message: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .move_remote(&src_url, &dst_url, &message, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_import_remote(
    state: State<'_, AppState>,
    local_path: String,
    dst_url: String,
    message: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .import_remote(Path::new(&local_path), &dst_url, &message, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_export(
    state: State<'_, AppState>,
    target: String,
    dest: String,
    revision: Option<i64>,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<String> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .export(&target, Path::new(&dest), revision, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_relocate(
    state: State<'_, AppState>,
    wc_path: String,
    from_url: String,
    to_url: String,
) -> CmdResult<String> {
    let out = SvnOps::new(&state.runner)
        .relocate(Path::new(&wc_path), &from_url, &to_url)
        .await?;
    let previous_root = state
        .store
        .load()
        .ok()
        .and_then(|cfg| {
            cfg.working_copies
                .iter()
                .find(|w| w.path == wc_path)
                .map(|w| (w.repo_root.clone(), w.username.clone()))
        });
    if let Ok(info) = SvnOps::new(&state.runner).info(&wc_path, None).await {
        // Atomically update only this working copy so concurrent config edits aren't lost.
        let _ = state.store.mutate(|cfg| {
            if let Some(wc) = cfg.working_copies.iter_mut().find(|w| w.path == wc_path) {
                wc.url = info.url.clone();
                wc.repo_root = info.repo_root.clone();
                wc.revision = info.revision;
            }
        });
        if let Some((old_root, username)) = previous_root {
            if old_root != info.repo_root {
                let usernames: Vec<String> = [
                    username,
                    Some(info.last_changed_author.clone()),
                ]
                .into_iter()
                .flatten()
                .filter(|u| !u.trim().is_empty())
                .collect();
                let new_root = info.repo_root.clone();
                let _ = tokio::task::spawn_blocking(move || {
                    for user in usernames {
                        if let Ok(Some(creds)) = keychain::load_credentials(&old_root, &user) {
                            if keychain::save_credentials(&new_root, &creds).is_ok() {
                                let _ = keychain::delete_credentials(&old_root, &user);
                            }
                        }
                    }
                })
                .await;
            }
        }
    }
    Ok(out)
}

#[tauri::command]
pub async fn svn_blame_opts(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    revision: Option<i64>,
    ignore_whitespace: bool,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<Vec<BlameLine>> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .blame_opts(
            Path::new(&wc_path),
            &rel_path,
            revision,
            ignore_whitespace,
            creds.as_ref(),
        )
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_revision_info(
    state: State<'_, AppState>,
    target: String,
    revision: i64,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<LogEntry> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .revision_info(&target, revision, creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub async fn svn_health(
    state: State<'_, AppState>,
    wc_path: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<WcHealth> {
    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    SvnOps::new(&state.runner)
        .health(Path::new(&wc_path), creds.as_ref())
        .await
        .map_err(Into::into)
}

#[tauri::command]
pub fn check_commit_hygiene(wc_path: String, paths: Vec<String>) -> CmdResult<Vec<HygieneIssue>> {
    Ok(checks::analyze_paths(Path::new(&wc_path), &paths))
}
