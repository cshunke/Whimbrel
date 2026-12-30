import { invoke } from "@tauri-apps/api/core";
import type { DiffResult } from "@/types/svn";

export interface GitFile {
  path: string;
  previousPath?: string | null;
  index: string;
  worktree: string;
  conflicted: boolean;
}

export interface GitStatus {
  branch: string | null;
  head: string | null;
  ahead: number;
  behind: number;
  upstream: string | null;
  files: GitFile[];
}

export interface GitConflict {
  base: string | null;
  ours: string | null;
  theirs: string | null;
  working: string | null;
  binary: boolean;
  token: string;
}

export interface GitResolution {
  token: string;
  choice: "ours" | "theirs" | "edited" | "working";
  content?: string;
}

export interface GitGlobalConfig {
  userName: string;
  userEmail: string;
}

export interface GitRemote {
  name: string;
  fetchUrl: string;
  pushUrl: string;
}

export interface GitWorktree {
  path: string;
  head: string | null;
  branch: string | null;
  isMain: boolean;
  isBare: boolean;
  locked: boolean;
  prunable: boolean;
}

export interface GitStash {
  id: string;
  selector: string;
  subject: string;
  date: string;
}

export interface GitRefs {
  local: string[];
  remote: string[];
  tags: string[];
  stashes: GitStash[];
  operation: "merge" | "rebase" | "cherry-pick" | "revert" | null;
}

export type GitManageRequest =
  | { action: "merge" | "rebase"; target: string; expectedHead: string; value?: "no-ff" }
  | { action: "renameBranch" | "trackBranch"; target: string; value: string }
  | { action: "deleteBranch"; target: string }
  | { action: "stashSave"; target: "all" | "tracked"; value: string }
  | { action: "stashApply" | "stashPop" | "stashDrop"; target: string; value: string }
  | { action: "checkoutCommit" | "cherryPick" | "revert" | "resetSoft" | "resetMixed"; target: string; expectedHead?: string }
  | { action: "continueOperation" | "abortOperation"; target: NonNullable<GitRefs["operation"]>; expectedHead?: string };

export type GitRebaseAction = "pick" | "reword" | "squash" | "fixup" | "drop";

export interface GitRebaseCommit {
  id: string;
  parents: string[];
  subject: string;
  originalMessage: string;
}

export interface GitRebaseTodoItem {
  id: string;
  action: GitRebaseAction;
  message?: string | null;
}

export interface GitCommit {
  id: string;
  parents: string[];
  refs: string;
  subject: string;
  body?: string;
  author: string;
  date: string;
}

export interface GitBlameLine {
  line: number;
  commit: string;
  author: string;
  text: string;
}

export type GitDiffTarget =
  | { source: "staged" | "working"; file: string; previousPath?: string | null }
  | { source: "commit"; file: string; commit: string };

export type GitAction =
  | { action: "stage" | "unstage" | "discard"; files: string[] }
  | { action: "commit" | "amend" | "switch" | "createBranch"; value: string }
  | { action: "fetch" | "pull" | "push" };

export type GitProvider = "github" | "gitlab" | "gitee";

export interface GitAuthProviderInfo {
  provider: GitProvider | null;
  oauthAvailable: boolean;
  tokenUrl: string | null;
}

export interface GitOAuthStart {
  provider: GitProvider;
  userCode: string | null;
  verificationUri: string;
  intervalSeconds: number;
  expiresInSeconds: number;
}

export interface GitOAuthPoll {
  status: "pending" | "slow_down" | "authorized" | "expired" | "denied";
  username: string | null;
}

export const git = {
  version: () => invoke<string>("git_version"),
  binaryPath: () => invoke<string>("get_git_binary_path"),
  saveCredentials: (hostKey: string, username: string, password: string) =>
    invoke<void>("git_save_credentials", { hostKey, username, password }),
  deleteCredentials: (hostKey: string) =>
    invoke<void>("git_delete_credentials", { hostKey }),
  authProvider: (hostKey: string) =>
    invoke<GitAuthProviderInfo>("git_auth_provider", { hostKey }),
  oauthStart: (hostKey: string) => invoke<GitOAuthStart>("git_oauth_start", { hostKey }),
  oauthPoll: (hostKey: string) => invoke<GitOAuthPoll>("git_oauth_poll", { hostKey }),
  oauthCancel: (hostKey: string) => invoke<void>("git_oauth_cancel", { hostKey }),
  globalConfig: () => invoke<GitGlobalConfig>("git_global_config"),
  setGlobalConfig: (userName: string, userEmail: string) =>
    invoke<GitGlobalConfig>("set_git_global_config", { userName, userEmail }),
  applyHunk: (path: string, file: string, staged: boolean, patch: string, hunk: number) =>
    invoke<void>("git_apply_hunk", { path, file, staged, patch, hunk }),
  conflict: (path: string, file: string) => invoke<GitConflict>("git_conflict", { path, file }),
  resolveConflict: (path: string, file: string, request: GitResolution) =>
    invoke<void>("git_resolve_conflict", { path, file, ...request }),
  status: (path: string) => invoke<GitStatus>("git_status", { path }),
  refs: (path: string) => invoke<GitRefs>("git_refs", { path }),
  remotes: (path: string) => invoke<GitRemote[]>("git_remotes", { path }),
  manageRemote: (path: string, op: "add" | "remove" | "setUrl", name: string, url?: string) =>
    invoke<string>("git_remote_manage", { path, op, name, url }),
  manageTag: (path: string, op: "create" | "delete" | "push", name: string, commit?: string, message?: string) =>
    invoke<string>("git_tag_manage", { path, op, name, commit, message }),
  worktrees: (path: string) => invoke<GitWorktree[]>("git_worktrees", { path }),
  manageWorktree: (
    path: string,
    op: "add" | "remove",
    worktreePath: string,
    branch?: string,
    createBranch?: boolean
  ) => invoke<string>("git_worktree_manage", { path, op, worktreePath, branch, createBranch }),
  manage: (path: string, request: GitManageRequest) =>
    invoke<string>("git_manage", { path, ...request }),
  rebasePlan: (path: string, base: string, expectedHead: string) =>
    invoke<GitRebaseCommit[]>("git_rebase_plan", { path, base, expectedHead }),
  interactiveRebase: (
    path: string,
    base: string,
    expectedHead: string,
    plan: GitRebaseTodoItem[]
  ) => invoke<string>("git_interactive_rebase", { path, base, expectedHead, plan }),
  stashDiff: (path: string, id: string) => invoke<DiffResult>("git_stash_diff", { path, id }),
  diff: (path: string, target: GitDiffTarget, ignoreWhitespace: boolean) =>
    invoke<DiffResult>("git_diff", { path, ...target, ignoreWhitespace }),
  history: (
    path: string,
    allBranches: boolean,
    refName?: string,
    filePath?: string,
    limit?: number,
    skip?: number,
    search?: string,
    searchMode?: "message" | "author" | "code"
  ) =>
    invoke<GitCommit[]>("git_history", {
      path,
      allBranches,
      refName,
      filePath,
      limit,
      skip,
      search,
      searchMode,
    }),
  commitFiles: (path: string, commit: string) =>
    invoke<string[]>("git_commit_files", { path, commit }),
  blame: (path: string, file: string) => invoke<GitBlameLine[]>("git_blame", { path, file }),
  action: (path: string, request: GitAction) => invoke<string>("git_action", { path, ...request }),
};
