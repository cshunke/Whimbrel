use super::*;

#[tauri::command]
pub async fn open_external_diff(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
    repo_key: Option<String>,
    username: Option<String>,
) -> CmdResult<()> {
    let tool = state
        .store
        .load()?
        .settings
        .external_diff_tool
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| SerializableError {
            code: "NO_DIFF_TOOL".into(),
            message: "No external diff tool configured. Set one in Settings → Diff & Tools.".into(),
            url: None,
        })?;

    let creds = resolve_creds(repo_key.clone(), username.clone()).await?;
    let base_bytes = match SvnOps::new(&state.runner)
        .cat_base(Path::new(&wc_path), &rel_path, creds.as_ref())
        .await
    {
        Ok(bytes) => bytes,
        // Added/unversioned files have no BASE revision; diff them against an empty file.
        Err(err)
            if matches!(
                &err,
                SvnError::CommandFailed { stderr, .. }
                    if stderr.contains("E195012") || stderr.contains("E160013")
            ) =>
        {
            Vec::new()
        }
        Err(err) => return Err(err.into()),
    };

    let working_full = whimbrel_core::path_safety::safe_wc_join(Path::new(&wc_path), &rel_path)
        .map_err(|e| SerializableError {
            code: "INVALID_PATH".into(),
            message: e.to_string(),
            url: None,
        })?;
    let file_name = Path::new(&rel_path)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".into());
    let diff_root = std::env::temp_dir().join("whimbrel-diff");
    let cleanup_root = diff_root.clone();
    let _ = tokio::task::spawn_blocking(move || cleanup_old_diff_dirs(&cleanup_root)).await;
    let tmp_dir = diff_root.join(Uuid::new_v4().to_string());
    tokio::fs::create_dir_all(&tmp_dir).await.map_err(|e| SerializableError {
        code: "IO".into(),
        message: e.to_string(),
        url: None,
    })?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp_dir, std::fs::Permissions::from_mode(0o700));
    }
    let base_tmp = tmp_dir.join(format!("BASE-{file_name}"));
    tokio::fs::write(&base_tmp, base_bytes).await.map_err(|e| SerializableError {
        code: "IO".into(),
        message: e.to_string(),
        url: None,
    })?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&base_tmp, std::fs::Permissions::from_mode(0o600));
    }

    let argv = split_command_line(&tool);
    let program = argv.first().cloned().unwrap_or_else(|| "opendiff".to_string());
    let mut args: Vec<String> = argv.into_iter().skip(1).collect();
    args.push(base_tmp.to_string_lossy().into_owned());
    args.push(working_full.to_string_lossy().into_owned());
    let cmd = platform::command_line(&program, &args, None);
    if let Err(e) = platform::spawn_detached(cmd) {
        let _ = std::fs::remove_dir_all(&tmp_dir);
        return Err(SerializableError {
            code: "DIFF_TOOL_FAILED".into(),
            message: format!("Failed to launch `{tool}`: {e}"),
            url: None,
        });
    }
    Ok(())
}

#[tauri::command]
pub fn open_external_url(url: String) -> CmdResult<()> {
    platform::open_url(&url).map_err(|e| SerializableError {
        code: "OPEN_FAILED".into(),
        message: format!("Failed to open URL: {e}"),
        url: None,
    })
}

#[tauri::command]
pub fn reveal_in_finder(path: String) -> CmdResult<()> {
    platform::reveal(&path).map_err(|e| SerializableError {
        code: "OPEN_FAILED".into(),
        message: e.to_string(),
        url: None,
    })
}

#[tauri::command]
pub fn open_in_terminal(state: State<'_, AppState>, path: String) -> CmdResult<()> {
    let configured = state
        .store
        .load()?
        .settings
        .terminal_app
        .filter(|s| !s.trim().is_empty());

    if let Some(template) = configured {
        let argv = split_command_line(&template);
        let program = argv.first().cloned().unwrap_or_else(|| "open".to_string());
        let mut args: Vec<String> = Vec::new();
        let mut used_path = false;
        for token in argv.into_iter().skip(1) {
            if token.contains("{path}") {
                used_path = true;
                args.push(token.replace("{path}", &path));
            } else {
                args.push(token);
            }
        }
        if !used_path {
            args.push(path.clone());
        }
        let cmd = platform::command_line(&program, &args, None);
        platform::spawn_detached(cmd).map_err(|e| SerializableError {
            code: "OPEN_TERMINAL_FAILED".into(),
            message: format!("Failed to launch terminal `{template}`: {e}"),
            url: None,
        })?;
        return Ok(());
    }

    platform::open_terminal(&path).map_err(|e| SerializableError {
        code: "OPEN_TERMINAL_FAILED".into(),
        message: format!("Failed to launch terminal: {e}"),
        url: None,
    })
}

#[tauri::command]
pub fn open_in_editor(
    state: State<'_, AppState>,
    file_path: String,
    line: Option<u32>,
) -> CmdResult<()> {
    let is_dir = Path::new(&file_path).is_dir();
    let configured = state.store.load()?.settings.editor_command;

    if let Some(cmd_line) = configured.filter(|s| !s.trim().is_empty()) {
        let argv = split_command_line(&cmd_line);
        let program = argv.first().cloned().unwrap_or_else(|| "code".to_string());
        let mut args: Vec<String> = Vec::new();
        let mut used_file = false;
        if is_dir {
            for arg in argv.into_iter().skip(1) {
                if arg == "-g" || arg == "--goto" {
                    continue;
                }
                if arg.contains("{file}") {
                    used_file = true;
                    let prefix = arg.split("{file}").next().unwrap_or("");
                    args.push(format!("{prefix}{file_path}"));
                } else if arg.contains("{line}") || arg.contains("{col}") {
                    continue;
                } else {
                    args.push(arg);
                }
            }
            if !used_file {
                args.push(file_path.clone());
            }
        } else {
            for arg in argv.into_iter().skip(1) {
                match arg.as_str() {
                    "{file}" => {
                        used_file = true;
                        args.push(file_path.clone());
                    }
                    "{line}" => {
                        args.push(line.unwrap_or(1).to_string());
                    }
                    "{col}" => {
                        args.push("1".to_string());
                    }
                    _ => {
                        if arg.contains("{file}") {
                            used_file = true;
                            let replaced = arg
                                .replace("{file}", &file_path)
                                .replace("{line}", &line.unwrap_or(1).to_string())
                                .replace("{col}", "1");
                            args.push(replaced);
                        } else {
                            args.push(arg);
                        }
                    }
                }
            }
            if !used_file {
                args.push(file_path.clone());
            }
        }
        let cmd = platform::command_line(&program, &args, None);
        platform::spawn_detached(cmd).map_err(|e| SerializableError {
            code: "EDITOR_OPEN_FAILED".into(),
            message: format!("Failed to launch editor `{cmd_line}`: {e}"),
            url: None,
        })?;
        return Ok(());
    }

    // Auto-detect common editors (including absolute paths since GUI apps have a minimal PATH)
    for (bin, kind) in platform::editor_candidates() {
        let bin = bin.as_str();
        if Path::new(bin).is_absolute() && !Path::new(bin).exists() {
            continue;
        }
        if !platform::program_exists(bin) {
            continue;
        }
        let mut args: Vec<String> = Vec::new();
        if is_dir {
            args.push(file_path.clone());
        } else if kind == "vscode" {
            if let Some(ln) = line {
                args.push("-g".into());
                args.push(format!("{file_path}:{ln}:1"));
            } else {
                args.push(file_path.clone());
            }
        } else if let Some(ln) = line {
            args.push(format!("{file_path}:{ln}"));
        } else {
            args.push(file_path.clone());
        }
        let cmd = platform::command_line(bin, &args, None);
        if platform::spawn_detached(cmd).is_ok() {
            return Ok(());
        }
    }

    // Fallback: installed macOS editor apps
    #[cfg(target_os = "macos")]
    {
        let apps = ["Visual Studio Code", "Cursor", "Zed", "Sublime Text"];
        let home = std::env::var("HOME").unwrap_or_default();
        for app in apps {
            let system_app = format!("/Applications/{app}.app");
            let home_app = format!("{home}/Applications/{app}.app");
            if Path::new(&system_app).exists() || Path::new(&home_app).exists() {
                let cmd = platform::command_line(
                    "open",
                    &["-a".into(), app.into(), file_path.clone()],
                    None,
                );
                if platform::spawn_detached(cmd).is_ok() {
                    return Ok(());
                }
            }
        }
    }

    if is_dir {
        return Err(SerializableError {
            code: "EDITOR_NOT_FOUND".into(),
            message: "No editor found. Set one in Settings → Diff & Tools.".into(),
            url: None,
        });
    }

    // Fallback: system default app for a single file
    platform::open_path(&file_path).map_err(|e| SerializableError {
        code: "OPEN_FAILED".into(),
        message: e.to_string(),
        url: None,
    })
}

#[tauri::command]
pub fn open_external_merge(
    state: State<'_, AppState>,
    wc_path: String,
    rel_path: String,
) -> CmdResult<()> {
    let tool = state
        .store
        .load()?
        .settings
        .external_merge_tool
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| SerializableError {
            code: "NO_MERGE_TOOL".into(),
            message: "No external merge tool configured. Set one in Settings → Diff & Tools."
                .into(),
            url: None,
        })?;

    let merged = whimbrel_core::path_safety::safe_wc_join(Path::new(&wc_path), &rel_path)
        .map_err(|e| SerializableError {
            code: "INVALID_PATH".into(),
            message: e.to_string(),
            url: None,
        })?;
    let merged_str = merged.to_string_lossy().to_string();
    let local = format!("{merged_str}.mine");
    let parent = merged.parent().unwrap_or(Path::new(&wc_path));
    let file_name = merged
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "file".into());
    let prefix = format!("{file_name}.r");
    let mut rev_files: Vec<(u32, String)> = std::fs::read_dir(parent)
        .ok()
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            let rev = name.strip_prefix(&prefix)?.parse::<u32>().ok()?;
            Some((rev, e.path().to_string_lossy().to_string()))
        })
        .collect();
    rev_files.sort_by_key(|(rev, _)| *rev);
    let base = rev_files
        .first()
        .map(|(_, p)| p.clone())
        .unwrap_or_else(|| merged_str.clone());
    let remote = rev_files
        .get(1)
        .map(|(_, p)| p.clone())
        .unwrap_or_else(|| base.clone());

    let has_placeholder = ["{merged}", "{local}", "{base}", "{remote}"]
        .iter()
        .any(|p| tool.contains(p));

    let argv = split_command_line(&tool);
    let program = argv.first().cloned().unwrap_or_else(|| "opendiff".to_string());
    let mut args: Vec<String> = Vec::new();
    if has_placeholder {
        for arg in argv.into_iter().skip(1) {
            args.push(
                arg.replace("{merged}", &merged_str)
                    .replace("{local}", &local)
                    .replace("{base}", &base)
                    .replace("{remote}", &remote),
            );
        }
    } else {
        args.extend(argv.into_iter().skip(1));
        args.push(local.clone());
        args.push(base.clone());
        args.push(remote.clone());
        args.push(merged_str.clone());
    }
    let cmd = platform::command_line(&program, &args, None);
    platform::spawn_detached(cmd).map_err(|e| SerializableError {
        code: "MERGE_TOOL_FAILED".into(),
        message: format!("Failed to launch `{tool}`: {e}"),
        url: None,
    })?;
    Ok(())
}
