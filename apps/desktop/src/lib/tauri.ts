import { invoke } from "@tauri-apps/api/core";
import type {
  AppSettings,
  BlameLine,
  CommitSplitGroup,
  ConflictDetail,
  DiffResult,
  HygieneIssue,
  LogEntry,
  RepoListEntry,
  Shelf,
  StatusEntry,
  SvnInfo,
  SvnProperty,
  TranscriptEntry,
  WcHealth,
  WorkspaceConfig,
} from "@/types/svn";

export const api = {
  svnVersion: () => invoke<string>("svn_version"),
  getSvnBinaryPath: () => invoke<string>("get_svn_binary_path"),
  loadWorkspace: () => invoke<WorkspaceConfig>("load_workspace"),
  setAppIcon: (variant: "light" | "dark") => invoke<void>("set_app_icon", { variant }),
  updateSettings: (settings: AppSettings) =>
    invoke<WorkspaceConfig>("update_settings", { settings }),

  addWorkingCopy: (
    path: string,
    username?: string | null,
    group?: string | null,
    cloneUrl?: string,
    taskId?: string | null
  ) =>
    invoke<[WorkspaceConfig, string]>("add_working_copy", {
      cloneUrl: cloneUrl ?? null,
      path,
      username: username ?? null,
      group: group ?? null,
      taskId: taskId ?? null,
    }),
  removeWorkingCopy: (id: string) => invoke<WorkspaceConfig>("remove_working_copy", { id }),

  addRepository: (
    name: string,
    url: string,
    username?: string | null,
    group?: string | null
  ) =>
    invoke<WorkspaceConfig>("add_repository", {
      name,
      url,
      username: username ?? null,
      group: group ?? null,
    }),
  removeRepository: (id: string) => invoke<WorkspaceConfig>("remove_repository", { id }),

  addGroup: (kind: "wc" | "repo", name: string) =>
    invoke<WorkspaceConfig>("add_group", { kind, name }),
  renameGroup: (kind: "wc" | "repo", oldName: string, newName: string) =>
    invoke<WorkspaceConfig>("rename_group", { kind, oldName, newName }),
  deleteGroup: (kind: "wc" | "repo", name: string) =>
    invoke<WorkspaceConfig>("delete_group", { kind, name }),
  setWorkingCopyGroup: (id: string, group: string | null) =>
    invoke<WorkspaceConfig>("set_working_copy_group", { id, group }),
  setRepositoryGroup: (id: string, group: string | null) =>
    invoke<WorkspaceConfig>("set_repository_group", { id, group }),
  reorderWorkingCopy: (id: string, group: string | null, beforeId: string | null) =>
    invoke<WorkspaceConfig>("reorder_working_copy", { id, group, beforeId }),
  reorderRepository: (id: string, group: string | null, beforeId: string | null) =>
    invoke<WorkspaceConfig>("reorder_repository", { id, group, beforeId }),
  reorderGroup: (kind: "wc" | "repo", name: string, beforeName: string | null) =>
    invoke<WorkspaceConfig>("reorder_group", { kind, name, beforeName }),

  saveCredentials: (params: {
    repoKey: string;
    username: string;
    password: string;
    workingCopyId?: string | null;
    repoId?: string | null;
  }) => invoke<WorkspaceConfig>("save_credentials", params),

  deleteCredentials: (params: {
    repoKey: string;
    username: string;
    workingCopyId?: string | null;
    repoId?: string | null;
  }) => invoke<WorkspaceConfig>("delete_credentials", params),

  watchWorkingCopy: (path: string) => invoke<void>("watch_working_copy", { path }),

  svnInfo: (target: string, repoKey?: string | null, username?: string | null) =>
    invoke<SvnInfo>("svn_info", { target, repoKey: repoKey ?? null, username: username ?? null }),

  svnStatus: (
    wcPath: string,
    showAll: boolean,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<StatusEntry[]>("svn_status", {
      wcPath,
      showAll,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnDiffFile: (
    wcPath: string,
    relPath: string,
    itemStatus?: string | null,
    ignoreWhitespace?: boolean | null,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<DiffResult>("svn_diff_file", {
      wcPath,
      relPath,
      itemStatus: itemStatus ?? null,
      ignoreWhitespace: ignoreWhitespace ?? null,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  openExternalDiff: (
    wcPath: string,
    relPath: string,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<void>("open_external_diff", {
      wcPath,
      relPath,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnDiffRevision: (
    target: string,
    revision: number,
    pathFilter?: string | null,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<DiffResult>("svn_diff_revision", {
      target,
      revision,
      pathFilter: pathFilter ?? null,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnUpdate: (wcPath: string, repoKey?: string | null, username?: string | null) =>
    invoke<string>("svn_update", {
      wcPath,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnCommit: (
    wcPath: string,
    paths: string[],
    message: string,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("svn_commit", {
      wcPath,
      paths,
      message,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnRevert: (wcPath: string, paths: string[]) => invoke<string>("svn_revert", { wcPath, paths }),
  svnAdd: (wcPath: string, paths: string[]) => invoke<string>("svn_add", { wcPath, paths }),
  svnDelete: (wcPath: string, paths: string[], force = false) =>
    invoke<string>("svn_delete", { wcPath, paths, force }),
  svnCleanup: (wcPath: string) => invoke<string>("svn_cleanup", { wcPath }),
  svnResolve: (wcPath: string, paths: string[], accept: string) =>
    invoke<string>("svn_resolve", { wcPath, paths, accept }),
  svnConflictDetail: (
    wcPath: string,
    relPath: string,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<ConflictDetail>("svn_conflict_detail", {
      wcPath,
      relPath,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),
  svnApplyConflictMerge: (wcPath: string, relPath: string, content: string) =>
    invoke<void>("svn_apply_conflict_merge", { wcPath, relPath, content }),
  svnReadWorkingFile: (wcPath: string, relPath: string) =>
    invoke<string>("svn_read_working_file", { wcPath, relPath }),

  svnLock: (
    wcPath: string,
    paths: string[],
    message?: string | null,
    steal = false,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("svn_lock", {
      wcPath,
      paths,
      message: message ?? null,
      steal,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnUnlock: (
    wcPath: string,
    paths: string[],
    force = false,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("svn_unlock", {
      wcPath,
      paths,
      force,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnChangelistAdd: (wcPath: string, name: string, paths: string[]) =>
    invoke<string>("svn_changelist_add", { wcPath, name, paths }),
  svnChangelistRemove: (wcPath: string, paths: string[]) =>
    invoke<string>("svn_changelist_remove", { wcPath, paths }),

  svnLog: (
    target: string,
    limit: number,
    search?: string | null,
    startRev?: number | null,
    filePath?: string | null,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<LogEntry[]>("svn_log", {
      target,
      limit,
      search: search ?? null,
      startRev: startRev ?? null,
      filePath: filePath ?? null,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnAddIgnore: (wcPath: string, relPath: string, byExtension: boolean) =>
    invoke<string>("svn_add_ignore", { wcPath, relPath, byExtension }),

  svnListProps: (wcPath: string, relPath: string) =>
    invoke<SvnProperty[]>("svn_list_props", { wcPath, relPath }),

  svnSetProp: (wcPath: string, relPath: string, name: string, value: string) =>
    invoke<string>("svn_set_prop", { wcPath, relPath, name, value }),

  svnDelProp: (wcPath: string, relPath: string, name: string) =>
    invoke<string>("svn_del_prop", { wcPath, relPath, name }),

  svnCreatePatch: (
    wcPath: string,
    paths: string[],
    destFile: string,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("svn_create_patch", {
      wcPath,
      paths,
      destFile,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnApplyPatch: (wcPath: string, patchFile: string, dryRun = false) =>
    invoke<string>("svn_apply_patch", { wcPath, patchFile, dryRun }),

  saveAiApiKey: (apiKey: string) => invoke<void>("save_ai_api_key", { apiKey }),
  hasAiApiKey: () => invoke<boolean>("has_ai_api_key"),
  testAiConnection: () => invoke<string>("test_ai_connection"),
  listAiModels: () => invoke<string[]>("list_ai_models"),
  aiChatWithTools: (messages: unknown[], tools: unknown[]) =>
    invoke<{
      content: string | null;
      toolCalls: Array<{
        id: string;
        type: string;
        function: { name: string; arguments: string };
      }>;
    }>("ai_chat_with_tools", { messages, tools }),
  aiChatWithToolsStream: (requestId: string, messages: unknown[], tools: unknown[]) =>
    invoke<{
      content: string | null;
      toolCalls: Array<{
        id: string;
        type: string;
        function: { name: string; arguments: string };
      }>;
    }>("ai_chat_with_tools_stream", { requestId, messages, tools }),
  aiMergeGitConflict: (
    filePath: string,
    base: string | null,
    ours: string | null,
    theirs: string | null,
    working: string | null,
    locale: string
  ) =>
    invoke<string>("ai_merge_git_conflict", {
      filePath,
      base,
      ours,
      theirs,
      working,
      locale,
    }),
  aiPlanGitSplit: (wcPath: string, locale: string) =>
    invoke<CommitSplitGroup[]>("ai_plan_git_split", {
      wcPath,
      locale,
    }),
  readRepoFile: (wcPath: string, relPath: string, startLine?: number, endLine?: number) =>
    invoke<string>("read_repo_file", {
      wcPath,
      relPath,
      startLine: startLine ?? null,
      endLine: endLine ?? null,
    }),
  searchInRepo: (wcPath: string, query: string, maxResults?: number) =>
    invoke<string>("search_in_repo", {
      wcPath,
      query,
      maxResults: maxResults ?? null,
    }),
  getConfigPath: () => invoke<string>("get_config_path"),
  exportWorkspaceConfig: (destFile: string) =>
    invoke<void>("export_workspace_config", { destFile }),
  importWorkspaceConfig: (srcFile: string) =>
    invoke<WorkspaceConfig>("import_workspace_config", { srcFile }),
  generateCommitMessage: (
    wcPath: string,
    paths: string[],
    locale: string,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("generate_commit_message", {
      wcPath,
      paths,
      locale,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  reviewAiDiff: (
    wcPath: string,
    paths: string[],
    locale: string,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("review_ai_diff", {
      wcPath,
      paths,
      locale,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  summarizeAiRevision: (
    target: string,
    fromRev: number,
    toRev: number,
    locale: string,
    perspective?: string | null,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("summarize_ai_revision", {
      target,
      fromRev,
      toRev,
      locale,
      perspective: perspective ?? null,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  summarizeAiGitCommit: (
    wcPath: string,
    commit: string,
    locale: string,
    perspective?: string | null
  ) =>
    invoke<string>("summarize_ai_git_commit", {
      wcPath,
      commit,
      locale,
      perspective: perspective ?? null,
    }),

  suggestAiConflict: (wcPath: string, relPath: string, locale: string) =>
    invoke<string>("suggest_ai_conflict", {
      wcPath,
      relPath,
      locale,
    }),
  aiMergeSvnConflict: (wcPath: string, relPath: string, locale: string) =>
    invoke<string>("ai_merge_svn_conflict", {
      wcPath,
      relPath,
      locale,
    }),
  guideAsk: (systemPrompt: string, userPrompt: string) =>
    invoke<string>("guide_ask", {
      systemPrompt,
      userPrompt,
    }),

  svnList: (url: string, repoKey?: string | null, username?: string | null) =>
    invoke<RepoListEntry[]>("svn_list", {
      url,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnCheckout: (
    url: string,
    dest: string,
    repoKey?: string | null,
    username?: string | null,
    group?: string | null
  ) =>
    invoke<WorkspaceConfig>("svn_checkout", {
      url,
      dest,
      repoKey: repoKey ?? null,
      username: username ?? null,
      group: group ?? null,
    }),

  svnBlame: (
    wcPath: string,
    relPath: string,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<BlameLine[]>("svn_blame", {
      wcPath,
      relPath,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnSwitch: (
    wcPath: string,
    targetUrl: string,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("svn_switch", {
      wcPath,
      targetUrl,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnMerge: (
    wcPath: string,
    sourceUrl: string,
    revisionRange?: string | null,
    dryRun = false,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("svn_merge", {
      wcPath,
      sourceUrl,
      revisionRange: revisionRange ?? null,
      dryRun,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnCopyBranch: (
    srcUrl: string,
    dstUrl: string,
    message: string,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("svn_copy_branch", {
      srcUrl,
      dstUrl,
      message,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnMkdirRemote: (
    url: string,
    message: string,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("svn_mkdir_remote", {
      url,
      message,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),


  svnDiffRange: (
    target: string,
    fromRev: number,
    toRev: number,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("svn_diff_range", {
      target,
      fromRev,
      toRev,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnReverseMerge: (
    wcPath: string,
    revision: number,
    pathFilter?: string | null,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("svn_reverse_merge", {
      wcPath,
      revision,
      pathFilter: pathFilter ?? null,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnUpdateTask: (
    taskId: string,
    wcPath: string,
    repoKey?: string | null,
    username?: string | null,
    revision?: number | null
  ) =>
    invoke<string>("svn_update_task", {
      taskId,
      wcPath,
      repoKey: repoKey ?? null,
      username: username ?? null,
      revision: revision ?? null,
    }),

  svnCheckoutTask: (
    taskId: string,
    url: string,
    dest: string,
    repoKey?: string | null,
    username?: string | null,
    group?: string | null
  ) =>
    invoke<WorkspaceConfig>("svn_checkout_task", {
      taskId,
      url,
      dest,
      repoKey: repoKey ?? null,
      username: username ?? null,
      group: group ?? null,
    }),

  svnCommitTask: (
    taskId: string,
    wcPath: string,
    paths: string[],
    message: string,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("svn_commit_task", {
      taskId,
      wcPath,
      paths,
      message,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnMergeTask: (
    taskId: string,
    wcPath: string,
    sourceUrl: string,
    revisionRange?: string | null,
    dryRun = false,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("svn_merge_task", {
      taskId,
      wcPath,
      sourceUrl,
      revisionRange: revisionRange ?? null,
      dryRun,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  cancelTask: (taskId: string) => invoke<boolean>("cancel_task", { taskId }),

  svnDeleteRemote: (
    url: string,
    message: string,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("svn_delete_remote", {
      url,
      message,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnMoveRemote: (
    srcUrl: string,
    dstUrl: string,
    message: string,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("svn_move_remote", {
      srcUrl,
      dstUrl,
      message,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnImportRemote: (
    localPath: string,
    dstUrl: string,
    message: string,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("svn_import_remote", {
      localPath,
      dstUrl,
      message,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnExport: (
    target: string,
    dest: string,
    revision?: number | null,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<string>("svn_export", {
      target,
      dest,
      revision: revision ?? null,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnRelocate: (wcPath: string, fromUrl: string, toUrl: string) =>
    invoke<string>("svn_relocate", { wcPath, fromUrl, toUrl }),

  svnBlameOpts: (
    wcPath: string,
    relPath: string,
    revision?: number | null,
    ignoreWhitespace = false,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<BlameLine[]>("svn_blame_opts", {
      wcPath,
      relPath,
      revision: revision ?? null,
      ignoreWhitespace,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnRevisionInfo: (
    target: string,
    revision: number,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<LogEntry>("svn_revision_info", {
      target,
      revision,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  svnHealth: (wcPath: string, repoKey?: string | null, username?: string | null) =>
    invoke<WcHealth>("svn_health", {
      wcPath,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  checkCommitHygiene: (wcPath: string, paths: string[]) =>
    invoke<HygieneIssue[]>("check_commit_hygiene", { wcPath, paths }),

  openExternalMerge: (wcPath: string, relPath: string) =>
    invoke<void>("open_external_merge", { wcPath, relPath }),

  listShelves: (wcPath?: string | null) =>
    invoke<Shelf[]>("list_shelves", { wcPath: wcPath ?? null }),

  saveShelf: (
    wcPath: string,
    paths: string[],
    name: string,
    repoKey?: string | null,
    username?: string | null
  ) =>
    invoke<Shelf[]>("save_shelf", {
      wcPath,
      paths,
      name,
      repoKey: repoKey ?? null,
      username: username ?? null,
    }),

  restoreShelf: (wcPath: string, shelfId: string) =>
    invoke<string>("restore_shelf", { wcPath, shelfId }),

  deleteShelf: (shelfId: string) => invoke<void>("delete_shelf", { shelfId }),

  getTranscript: () => invoke<TranscriptEntry[]>("get_transcript"),
  clearTranscript: () => invoke<void>("clear_transcript"),
  revealInFinder: (path: string) => invoke<void>("reveal_in_finder", { path }),
  openExternalUrl: (url: string) => invoke<void>("open_external_url", { url }),
  openInTerminal: (path: string) => invoke<void>("open_in_terminal", { path }),
  openInEditor: (filePath: string, line?: number | null) =>
    invoke<void>("open_in_editor", {
      filePath,
      line: line ?? null,
    }),
};
