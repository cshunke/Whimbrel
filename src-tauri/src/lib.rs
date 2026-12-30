mod ai_commands;
mod commands;
mod git_commands;
mod platform;
mod watcher;

use commands::AppState;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use whimbrel_core::{git, ConfigStore, SvnRunner};
use watcher::WcWatcher;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if let Some(code) = whimbrel_core::git::run_askpass_if_requested() {
        std::process::exit(code);
    }
    let store = ConfigStore::new().expect("failed to initialize Whimbrel config store");
    let loaded_settings = store.load().map(|cfg| cfg.settings).unwrap_or_default();
    let runner = SvnRunner::new(loaded_settings.svn_binary.clone());
    runner.configure(
        loaded_settings.svn_binary,
        loaded_settings.trust_server_cert,
        loaded_settings.global_ignores,
    );
    git::configure(
        loaded_settings.git_binary,
        loaded_settings.git_pull_mode,
        loaded_settings.git_auto_prune,
    );
    git::configure_signing(
        loaded_settings.git_sign_commits,
        loaded_settings.git_signing_format,
        loaded_settings.git_signing_key,
    );
    git::set_askpass_helper(std::env::current_exe().ok());
    let transcript_runner = runner.clone();
    git::set_transcript_sink(Arc::new(move |entry| {
        transcript_runner.record_transcript(entry);
    }));
    let state = AppState {
        runner,
        store,
        watcher: WcWatcher::default(),
        tasks: Arc::new(Mutex::new(HashMap::new())),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            git_commands::git_version,
            git_commands::git_save_credentials,
            git_commands::git_delete_credentials,
            git_commands::git_auth_provider,
            git_commands::git_oauth_start,
            git_commands::git_oauth_poll,
            git_commands::git_oauth_cancel,
            git_commands::get_git_binary_path,
            git_commands::git_global_config,
            git_commands::set_git_global_config,
            git_commands::git_status,
            git_commands::git_diff,
            git_commands::git_apply_hunk,
            git_commands::git_conflict,
            git_commands::git_resolve_conflict,
            git_commands::git_history,
            git_commands::git_commit_files,
            git_commands::git_blame,
            git_commands::git_refs,
            git_commands::git_remotes,
            git_commands::git_remote_manage,
            git_commands::git_tag_manage,
            git_commands::git_worktrees,
            git_commands::git_worktree_manage,
            git_commands::git_stash_diff,
            git_commands::git_manage,
            git_commands::git_rebase_plan,
            git_commands::git_interactive_rebase,
            git_commands::git_action,
            commands::svn_version,
            commands::get_svn_binary_path,
            commands::load_workspace,
            commands::update_settings,
            commands::add_working_copy,
            commands::remove_working_copy,
            commands::add_repository,
            commands::remove_repository,
            commands::add_group,
            commands::rename_group,
            commands::delete_group,
            commands::set_working_copy_group,
            commands::set_repository_group,
            commands::reorder_working_copy,
            commands::reorder_repository,
            commands::reorder_group,
            commands::save_credentials,
            commands::delete_credentials,
            commands::watch_working_copy,
            commands::svn_info,
            commands::svn_status,
            commands::svn_diff_file,
            commands::open_external_diff,
            commands::svn_diff_revision,
            commands::svn_update,
            commands::svn_commit,
            commands::svn_revert,
            commands::svn_add,
            commands::svn_delete,
            commands::svn_cleanup,
            commands::svn_resolve,
            commands::svn_conflict_detail,
            commands::svn_apply_conflict_merge,
            commands::svn_read_working_file,
            commands::svn_lock,
            commands::svn_unlock,
            commands::svn_changelist_add,
            commands::svn_changelist_remove,
            commands::svn_log,
            commands::svn_add_ignore,
            commands::svn_list_props,
            commands::svn_set_prop,
            commands::svn_del_prop,
            commands::svn_create_patch,
            commands::svn_apply_patch,
            ai_commands::save_ai_api_key,
            ai_commands::has_ai_api_key,
            ai_commands::test_ai_connection,
            ai_commands::list_ai_models,
            commands::get_config_path,
            commands::export_workspace_config,
            commands::import_workspace_config,
            ai_commands::generate_commit_message,
            ai_commands::review_ai_diff,
            ai_commands::summarize_ai_revision,
            ai_commands::summarize_ai_git_commit,
            ai_commands::suggest_ai_conflict,
            ai_commands::ai_merge_svn_conflict,
            ai_commands::guide_ask,
            commands::svn_list,
            commands::svn_checkout,
            commands::svn_blame,
            commands::svn_switch,
            commands::svn_merge,
            commands::svn_copy_branch,
            commands::svn_mkdir_remote,
            commands::get_transcript,
            commands::clear_transcript,
            commands::reveal_in_finder,
            commands::open_external_url,
            commands::open_in_terminal,
            commands::svn_reverse_merge,
            commands::svn_diff_range,
            commands::svn_update_task,
            commands::svn_checkout_task,
            commands::svn_commit_task,
            commands::svn_merge_task,
            commands::cancel_task,
            commands::svn_delete_remote,
            commands::svn_move_remote,
            commands::svn_import_remote,
            commands::svn_export,
            commands::svn_relocate,
            commands::svn_blame_opts,
            commands::svn_revision_info,
            commands::svn_health,
            commands::check_commit_hygiene,
            commands::open_external_merge,
            commands::list_shelves,
            commands::save_shelf,
            commands::restore_shelf,
            commands::delete_shelf,
            ai_commands::ai_chat_with_tools,
            ai_commands::ai_chat_with_tools_stream,
            ai_commands::ai_merge_git_conflict,
            ai_commands::ai_plan_git_split,
            ai_commands::read_repo_file,
            ai_commands::search_in_repo,
            commands::open_in_editor,
            commands::set_app_icon,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Whimbrel");
}
