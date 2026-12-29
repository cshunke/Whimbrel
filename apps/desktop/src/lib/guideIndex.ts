import type { GuideEntry } from "./guideTypes";
import { GUIDE_COMMAND_ENTRIES } from "./guideCommands";

/**
 * Curated Kestrel feature index (single source of truth for Guide).
 * Update this file alongside user-facing views, controls, Operations, and errors.
 */
const BASE_GUIDE_INDEX: GuideEntry[] = [
  // ---------------------------------------------------------------------------
  // Core concepts (always injected into Guide context)
  // ---------------------------------------------------------------------------
  {
    id: "concept-workspace",
    kind: "concept",
    name: "Workspace",
    what: "A local Git working tree or Subversion working copy opened in Kestrel.",
    where: "Sidebar under Workspaces; the active Workspace drives every view and Operation.",
    effect: "Selecting a Workspace switches the views and the set of available Operations.",
    contexts: ["all"],
    keywords: ["workspace", "workspaces", "工作区", "工作副本", "项目"],
  },
  {
    id: "concept-operation",
    kind: "concept",
    name: "Operation",
    what: "A task Kestrel performs on a Workspace, such as Update, Commit, Switch, Merge, or Shelve.",
    where: "Toolbar, command palette, context menus, dialogs, and the command transcript.",
    effect: "Runs the corresponding SVN or Git action against the active Workspace, usually after confirmation.",
    contexts: ["all"],
    keywords: ["operation", "操作", "命令"],
  },
  {
    id: "concept-ai-moment",
    kind: "concept",
    name: "AI Moment",
    what: "A point in a Workspace workflow where AI produces a result you can accept with one confirmation.",
    where: "SVN text conflict row (AI Merge) and Guide entry points across the app.",
    effect: "AI prepares a result (preview or explanation); nothing is written until you confirm.",
    contexts: ["all"],
    keywords: ["ai", "ai moment", "智能", "AI 时刻"],
  },
  {
    id: "concept-guide",
    kind: "concept",
    name: "Guide",
    what: "An in-place AI explanation of a Kestrel view, control, Operation, error, or transcript command.",
    where: "Look for the 'What is this? / How to…' help button on views, Operations, errors, empty states, and transcript commands.",
    effect: "Answers only from this curated feature index and says it does not know when no entry covers the question.",
    contexts: ["all"],
    keywords: ["guide", "指南", "帮助", "这是什么", "怎么做"],
  },
  {
    id: "concept-commit-draft",
    kind: "concept",
    name: "Commit Draft",
    what: "A Workspace's unsent commit message and, for SVN, its selected unversioned files.",
    where: "Commit dialog.",
    effect: "Persists across closing the dialog, switching Workspaces, and restarting Kestrel; clears after a successful commit.",
    contexts: ["all", "svn-commit", "git-commit"],
    keywords: ["draft", "commit draft", "草稿", "提交草稿"],
  },

  // ---------------------------------------------------------------------------
  // Views
  // ---------------------------------------------------------------------------
  {
    id: "view-svn-changes",
    kind: "view",
    name: "Working Copy view",
    what: "The SVN view listing local changes in the active working copy and showing the selected file's diff.",
    where: "First tab in the titlebar view switcher for SVN workspaces.",
    effect: "Shows changed, conflicted, unversioned, and locked files; selecting a file loads its diff; checkboxes feed Commit and batch Operations.",
    cli: ["svn status", "svn diff"],
    contexts: ["svn-changes"],
    keywords: ["working copy view", "changes", "工作副本", "改动"],
  },
  {
    id: "view-svn-log",
    kind: "view",
    name: "Log view",
    what: "The SVN revision history view with search, per-revision diffs, range comparison, and AI summaries.",
    where: "Log tab in the titlebar view switcher for SVN workspaces.",
    effect: "Loads repository history for the working copy or a file; selecting a revision shows its diff.",
    cli: ["svn log -v", "svn diff -c <rev>"],
    contexts: ["svn-log"],
    keywords: ["log", "history", "日志", "提交记录"],
  },
  {
    id: "view-svn-blame",
    kind: "view",
    name: "Blame view",
    what: "The SVN line-by-line attribution view for a versioned file.",
    where: "Blame tab in the titlebar view switcher, or the hover row action on a file in Working Copy.",
    effect: "Shows each line's revision, author, date, and content for the selected file.",
    cli: ["svn blame"],
    contexts: ["svn-blame"],
    keywords: ["blame", "annotate", "追溯", "作者"],
  },
  {
    id: "view-svn-repo",
    kind: "view",
    name: "Repository view",
    what: "The SVN repository browser for listing and acting on remote repository URLs and bookmarks.",
    where: "Repository tab in the titlebar view switcher for SVN workspaces.",
    effect: "Lists remote directories, lets you browse, create folders, import, export, delete, rename, or check out.",
    cli: ["svn list", "svn mkdir", "svn import", "svn export"],
    contexts: ["svn-repo"],
    keywords: ["repository", "repo browser", "仓库", "浏览"],
  },
  {
    id: "view-git-changes",
    kind: "view",
    name: "Changes view",
    what: "The Git view listing unstaged and staged changes and showing the selected diff.",
    where: "Changes tab in the titlebar view switcher for Git workspaces.",
    effect: "Stage, unstage, discard, open conflict editor, or open the Git commit dialog for staged files.",
    cli: ["git status", "git diff", "git add", "git restore"],
    contexts: ["git-changes"],
    keywords: ["changes", "git", "改动", "暂存"],
  },
  {
    id: "view-git-history",
    kind: "view",
    name: "History view",
    what: "The Git commit history view with search, commit details, and graph/AI summaries.",
    where: "History tab in the titlebar view switcher for Git workspaces.",
    effect: "Loads commits; selecting a commit shows its changed files and diff.",
    cli: ["git log"],
    contexts: ["git-history"],
    keywords: ["history", "log", "git", "历史", "提交记录"],
  },
  {
    id: "view-git-blame",
    kind: "view",
    name: "Git Blame view",
    what: "The Git line-by-line attribution view for a tracked file.",
    where: "Blame tab in the titlebar view switcher for Git workspaces.",
    effect: "Shows each line's commit, author, date, and content.",
    cli: ["git blame"],
    contexts: ["git-blame"],
    keywords: ["blame", "annotate", "追溯"],
  },
  {
    id: "view-transcript",
    kind: "view",
    name: "Command Transcript",
    what: "A drawer recording every svn/git CLI command Kestrel ran, with exit status, output, and duration.",
    where: "Terminal icon in the titlebar; opens automatically on error if that setting is enabled.",
    effect: "Helps inspect what Kestrel executed; each command can be explained by Guide.",
    contexts: ["transcript", "transcript-command"],
    keywords: ["transcript", "command", "terminal", "命令日志", "命令"],
  },

  {
    id: "control-tab-changes",
    kind: "control",
    name: "Working Copy / Changes tab",
    what: "The titlebar tab that shows the active Workspace's change list and diff.",
    where: "First tab in the titlebar view switcher.",
    effect: "Switches to the changes view for the active Git or SVN Workspace.",
    contexts: ["toolbar", "svn-changes", "svn-log", "svn-blame", "svn-repo", "git-changes", "git-history", "git-blame"],
    action: "open-changes-view",
    keywords: ["working copy tab", "changes tab", "工作副本", "改动"],
  },
  {
    id: "control-tab-log",
    kind: "control",
    name: "Log / History tab",
    what: "The titlebar tab that shows SVN log revisions or Git commit history.",
    where: "Second tab in the titlebar view switcher.",
    effect: "Switches to Log view for SVN or History view for Git and loads history.",
    contexts: ["toolbar", "svn-changes", "svn-log", "svn-blame", "svn-repo", "git-changes", "git-history", "git-blame"],
    action: "open-log-view",
    keywords: ["log tab", "history tab", "日志", "历史"],
  },
  {
    id: "control-tab-blame",
    kind: "control",
    name: "Blame tab",
    what: "The titlebar tab that shows line-by-line attribution for a selected file.",
    where: "Third tab in the titlebar view switcher.",
    effect: "Switches to Blame view for the active Git or SVN Workspace.",
    contexts: ["toolbar", "svn-changes", "svn-log", "svn-blame", "svn-repo", "git-changes", "git-history", "git-blame"],
    action: "open-blame-view",
    keywords: ["blame tab", "追溯"],
  },
  {
    id: "control-tab-repo",
    kind: "control",
    name: "Repository tab",
    what: "The SVN-only titlebar tab that browses remote repository URLs and bookmarks.",
    where: "Fourth tab in the titlebar view switcher for SVN workspaces.",
    effect: "Switches to Repository view and lists the selected URL or active working copy URL.",
    contexts: ["toolbar", "svn-changes", "svn-log", "svn-blame", "svn-repo"],
    action: "open-repo-view",
    keywords: ["repository tab", "repo browser", "仓库"],
  },

  // ---------------------------------------------------------------------------
  // SVN Working Copy controls and Operations
  // ---------------------------------------------------------------------------
  {
    id: "control-svn-filters",
    kind: "control",
    name: "Status filters",
    what: "Filter pills (Changed, Conflicted, Unversioned, Locked, All) narrowing the SVN change list.",
    where: "Below the SVN Working Copy list header.",
    effect: "Only filters what is shown; it does not change any file or repository state.",
    contexts: ["svn-changes"],
    keywords: ["filter", "changed", "conflicted", "筛选", "过滤"],
  },
  {
    id: "control-svn-search",
    kind: "control",
    name: "Filter files input",
    what: "A text field filtering the SVN change list by path substring.",
    where: "List header in Working Copy view.",
    effect: "Only filters visible rows; no version-control action runs.",
    contexts: ["svn-changes"],
    keywords: ["search", "filter files", "搜索", "筛选文件"],
  },
  {
    id: "control-svn-view-mode",
    kind: "control",
    name: "Flat list / Directory tree",
    what: "Two display modes for the SVN change list.",
    where: "View-mode buttons in the Working Copy list header.",
    effect: "Flat list shows full paths in one list; Directory tree groups changes by directory.",
    contexts: ["svn-changes"],
    keywords: ["flat", "tree", "列表", "目录树"],
  },
  {
    id: "control-svn-checkbox",
    kind: "control",
    name: "File checkbox",
    what: "Selection checkbox on changed rows.",
    where: "Left side of each changed file row in Working Copy view.",
    effect: "Selects files for Commit, Revert, Lock, Changelist, Patch export, and other batch Operations.",
    contexts: ["svn-changes"],
    keywords: ["checkbox", "select", "勾选", "选择"],
  },
  {
    id: "control-svn-row-actions",
    kind: "control",
    name: "Row hover actions",
    what: "Quick per-file buttons shown when hovering a row in Working Copy view.",
    where: "Right side of a file row on hover.",
    effect: "Add, Revert, Blame, Lock/Unlock, Show in File Manager, or SVN Delete for that file; some require confirmation.",
    cli: ["svn add", "svn revert", "svn blame", "svn lock", "svn unlock", "svn delete"],
    contexts: ["svn-changes"],
    keywords: ["hover", "row actions", "行操作"],
  },
  {
    id: "control-svn-resolve-buttons",
    kind: "control",
    name: "Mine / Theirs / Resolved conflict buttons",
    what: "Manual conflict resolution buttons on a conflicted file row.",
    where: "Under the file name in Working Copy view when the file is conflicted.",
    effect: "Mine and Theirs ask for danger confirmation before overwriting the file; Resolved marks the working file resolved (and warns if markers remain).",
    cli: ["svn resolve --accept mine-full", "svn resolve --accept theirs-full", "svn resolve --accept working"],
    operation: "operation-resolve",
    contexts: ["svn-changes", "conflict-row"],
    keywords: ["mine", "theirs", "resolved", "冲突", "解决冲突"],
  },
  {
    id: "control-svn-ai-merge",
    kind: "control",
    name: "AI Merge",
    what: "AI whole-file merge for an SVN text content conflict, built from the .mine/.rOLD/.rNEW artifacts plus the marked-up working file.",
    where: "Conflicted-file row in Working Copy view, replacing the old AI Suggest action.",
    effect: "Shows a diff preview against the current conflicted file; confirming writes the merge and runs svn resolve --accept working; cancelling leaves everything untouched.",
    cli: ["svn resolve --accept working"],
    operation: "operation-resolve",
    contexts: ["svn-changes", "conflict-row"],
    keywords: ["ai merge", "ai 合并", "conflict", "冲突"],
  },
  {
    id: "operation-resolve",
    kind: "operation",
    name: "Resolve conflict",
    what: "Mark an SVN conflict resolved using Mine, Theirs, Resolved, AI Merge, or an external merge tool.",
    where: "Conflicted file row in Working Copy view.",
    effect: "Runs svn resolve with the chosen accept mode; the file stops showing as conflicted and can be committed.",
    cli: ["svn resolve --accept <mode> -- <path>"],
    contexts: ["svn-changes", "conflict-row"],
    keywords: ["resolve", "conflict", "解决冲突"],
  },
  {
    id: "op-update",
    kind: "operation",
    name: "Update",
    what: "Sync the active SVN working copy with its repository (or fetch Git remotes in Git workspaces).",
    where: "Update button in the titlebar toolbar.",
    effect: "Runs svn update (or git fetch/pull depending on Git mode); may create conflicts that then appear in the change list.",
    cli: ["svn update"],
    action: "update-workspace",
    contexts: ["toolbar", "svn-changes", "svn-log", "svn-blame", "svn-repo", "empty-state", "error"],
    keywords: ["update", "sync", "更新"],
  },
  {
    id: "op-commit",
    kind: "operation",
    name: "Commit",
    what: "Open the Commit dialog to commit selected SVN changes or staged Git changes.",
    where: "Commit button in the titlebar toolbar.",
    effect: "Opens the Commit dialog; nothing is committed until you confirm in that dialog.",
    cli: ["svn commit", "git commit"],
    action: "open-commit-dialog",
    contexts: ["toolbar", "svn-changes", "svn-log", "svn-blame", "svn-repo", "svn-commit", "git-commit", "empty-state", "error"],
    keywords: ["commit", "提交"],
  },
  {
    id: "op-cleanup",
    kind: "operation",
    name: "Cleanup",
    what: "Run svn cleanup to recover a locked or interrupted SVN working copy.",
    where: "Branch menu in the titlebar (SVN) and command palette.",
    effect: "Removes stale working-copy locks; requires confirmation.",
    cli: ["svn cleanup"],
    action: "cleanup-workspace",
    contexts: ["toolbar", "svn-changes", "svn-log", "svn-blame", "svn-repo", "error"],
    keywords: ["cleanup", "locked", "清理", "锁定"],
  },
  {
    id: "op-branch-merge",
    kind: "operation",
    name: "Switch / Merge / Branch",
    what: "The SVN dialog for switching a working copy, merging remote changes, or creating branches and tags.",
    where: "Branch menu in the titlebar (SVN).",
    effect: "Opens the dialog with Switch, Merge, and Branch / Tag modes; operations run from the dialog.",
    cli: ["svn switch", "svn merge", "svn copy"],
    action: "open-branch-dialog",
    contexts: ["toolbar", "branch-merge", "svn-changes", "svn-log", "svn-blame", "svn-repo"],
    keywords: ["branch", "merge", "switch", "tag", "分支", "合并", "切换"],
  },
  {
    id: "op-revert",
    kind: "operation",
    name: "Revert",
    what: "Discard local changes in selected files and restore them from BASE.",
    where: "Row hover action or context menu in Working Copy view; batch action for checked files.",
    effect: "After danger confirmation, runs svn revert on the paths; local edits are lost.",
    cli: ["svn revert"],
    action: "revert-checked-files",
    contexts: ["svn-changes", "error"],
    keywords: ["revert", "discard", "还原", "撤销改动"],
  },
  {
    id: "op-add",
    kind: "operation",
    name: "Add to SVN",
    what: "Put an unversioned file or directory under version control.",
    where: "Plus button on an unversioned row in Working Copy view.",
    effect: "Runs svn add; the file becomes versioned and can be committed.",
    cli: ["svn add"],
    contexts: ["svn-changes", "empty-state"],
    keywords: ["add", "unversioned", "添加", "未版本化"],
  },
  {
    id: "op-delete",
    kind: "operation",
    name: "SVN Delete",
    what: "Remove a versioned file or directory from the working copy and schedule the deletion for commit.",
    where: "Trash button in the row hover actions of Working Copy view.",
    effect: "Runs svn delete after confirmation; the deletion is committed later.",
    cli: ["svn delete"],
    contexts: ["svn-changes"],
    keywords: ["delete", "remove", "删除"],
  },
  {
    id: "op-lock",
    kind: "operation",
    name: "Lock / Unlock",
    what: "Acquire or release an SVN lock on a versioned file.",
    where: "Lock icon in row hover actions of Working Copy view.",
    effect: "Runs svn lock or svn unlock; lock ownership is shown on the row.",
    cli: ["svn lock", "svn unlock"],
    contexts: ["svn-changes"],
    keywords: ["lock", "unlock", "锁定", "解锁"],
  },
  {
    id: "op-changelist",
    kind: "operation",
    name: "Assign Changelist",
    what: "Group changed files into an SVN changelist such as ignore-on-commit.",
    where: "Context menu and list controls in Working Copy view.",
    effect: "Runs svn changelist; the list can be filtered by changelist name.",
    cli: ["svn changelist"],
    contexts: ["svn-changes"],
    keywords: ["changelist", "变更列表"],
  },
  {
    id: "op-patch",
    kind: "operation",
    name: "Create / Apply Patch",
    what: "Export selected changes as a patch file or apply a patch file to the working copy.",
    where: "Working Copy view toolbar / context menu.",
    effect: "Runs svn diff or svn patch; applying a patch can modify working files.",
    cli: ["svn diff", "svn patch"],
    contexts: ["svn-changes"],
    keywords: ["patch", "diff", "补丁"],
  },
  {
    id: "op-properties",
    kind: "operation",
    name: "Properties",
    what: "View and edit SVN properties such as svn:ignore, svn:eol-style, or svn:externals for a path.",
    where: "Context menu in Working Copy view.",
    effect: "Opens the Properties dialog; saving changes runs svn propset or svn propdel.",
    cli: ["svn proplist", "svn propset", "svn propdel"],
    contexts: ["svn-changes"],
    keywords: ["properties", "svn:ignore", "属性"],
  },
  {
    id: "op-shelves",
    kind: "operation",
    name: "Shelves",
    what: "Save local changes as a named shelf and restore them later.",
    where: "Branch menu in the titlebar (SVN).",
    effect: "Saves or restores local patches without committing; restoring changes working files.",
    cli: ["svn diff", "svn patch"],
    contexts: ["toolbar", "svn-changes", "svn-log", "svn-blame", "svn-repo"],
    keywords: ["shelf", "stash", "暂存", "搁置"],
  },
  {
    id: "op-health",
    kind: "operation",
    name: "Health Check",
    what: "Inspect the working copy for mixed revisions, modifications, conflicts, and lock issues.",
    where: "Branch menu in the titlebar (SVN).",
    effect: "Opens the Health dialog with diagnostics; read-only.",
    cli: ["svn status", "svnversion"],
    contexts: ["toolbar", "svn-changes", "error"],
    keywords: ["health", "check", "健康检查"],
  },

  // ---------------------------------------------------------------------------
  // Git controls and Operations
  // ---------------------------------------------------------------------------
  {
    id: "control-git-stage",
    kind: "control",
    name: "Stage / Unstage",
    what: "Move file changes (or a hunk) between Unstaged and Staged groups in the Git Changes view.",
    where: "Action buttons on file rows and hunk headers in Changes view.",
    effect: "Updates the Git index only; no commit is created until you commit.",
    cli: ["git add", "git restore --staged"],
    contexts: ["git-changes"],
    keywords: ["stage", "unstage", "index", "暂存", "取消暂存"],
  },
  {
    id: "control-git-discard",
    kind: "control",
    name: "Discard",
    what: "Discard unstaged Git changes for a file.",
    where: "File row actions in Git Changes view.",
    effect: "After danger confirmation, restores the file from the index; local edits are lost.",
    cli: ["git restore"],
    contexts: ["git-changes", "error"],
    keywords: ["discard", "restore", "丢弃"],
  },
  {
    id: "control-git-commit",
    kind: "control",
    name: "Git Commit dialog",
    what: "The Git dialog for committing staged changes with a message and optional AI-split groups.",
    where: "Commit action in Git Changes view or the Git commit shortcut.",
    effect: "Creates a Git commit from staged files; nothing commits until you confirm in the dialog.",
    cli: ["git commit"],
    action: "open-commit-dialog",
    contexts: ["git-changes", "git-commit", "git-history"],
    keywords: ["git commit", "提交", "暂存提交"],
  },
  {
    id: "control-git-conflict",
    kind: "control",
    name: "Git conflict editor",
    what: "The three-pane editor (Ours / Result / Theirs) for resolving a Git conflict, including AI Merge.",
    where: "Opens from a conflicted file row in Git Changes view or during a merge/rebase.",
    effect: "Lets you take sides, edit the result, or AI Merge; resolving saves/stages or deletes the file.",
    cli: ["git add", "git rm", "git checkout --ours", "git checkout --theirs"],
    operation: "operation-resolve",
    contexts: ["git-changes", "conflict-row"],
    keywords: ["git conflict", "merge", "rebase", "冲突"],
  },
  {
    id: "op-git-fetch",
    kind: "operation",
    name: "Fetch",
    what: "Download remote Git objects and update remote-tracking refs without changing your working tree.",
    where: "Git toolbar / refs panel.",
    effect: "Runs git fetch; local branches and working files are unchanged.",
    cli: ["git fetch"],
    contexts: ["toolbar", "git-changes", "git-history", "git-blame"],
    keywords: ["fetch", "remote", "拉取"],
  },
  {
    id: "op-git-pull",
    kind: "operation",
    name: "Pull",
    what: "Fetch and integrate remote changes into the current Git branch using the configured pull mode.",
    where: "Git toolbar / refs panel.",
    effect: "Runs git pull (fast-forward only, merge, or rebase depending on settings); may change working files or create conflicts.",
    cli: ["git pull"],
    contexts: ["toolbar", "git-changes", "git-history", "error"],
    keywords: ["pull", "拉取", "更新"],
  },
  {
    id: "op-git-push",
    kind: "operation",
    name: "Push",
    what: "Upload local Git commits to the remote branch.",
    where: "Git toolbar / refs panel.",
    effect: "Runs git push after confirmation; remote branch history changes.",
    cli: ["git push"],
    contexts: ["toolbar", "git-changes", "git-history"],
    keywords: ["push", "推送"],
  },
  {
    id: "op-git-branch",
    kind: "operation",
    name: "Git branches, tags, stashes, and worktrees",
    what: "Manage local/remote branches, tags, stashes, and worktrees from the Git refs panel.",
    where: "Git refs panel beside the Git workspace views.",
    effect: "Creates, switches, merges, deletes, or stashes according to the chosen action.",
    cli: ["git branch", "git tag", "git stash", "git worktree"],
    contexts: ["git-changes", "git-history", "git-blame", "toolbar"],
    keywords: ["branch", "tag", "stash", "worktree", "分支", "标签"],
  },
  {
    id: "op-git-merge-rebase",
    kind: "operation",
    name: "Git Merge / Rebase",
    what: "Integrate another branch into the current Git branch with merge or rebase.",
    where: "Git refs panel row actions.",
    effect: "Runs git merge or git rebase; conflicts open in the Git conflict editor.",
    cli: ["git merge", "git rebase"],
    contexts: ["git-changes", "git-history", "conflict-row"],
    keywords: ["merge", "rebase", "合并", "变基"],
  },

  {
    id: "control-git-history-search",
    kind: "control",
    name: "History search",
    what: "The search field and scope controls (current branch / all branches) in Git History view.",
    where: "Top toolbar of the Git History view.",
    effect: "Filters loaded commits by author, hash, or subject and controls whether all branches are searched.",
    cli: ["git log --grep", "git log --author"],
    contexts: ["git-history"],
    keywords: ["history search", "git log", "搜索", "历史搜索"],
  },
  {
    id: "control-git-refs-panel",
    kind: "control",
    name: "Git refs panel",
    what: "The sidebar panel listing local branches, remote branches, tags, stashes, remotes, and worktrees.",
    where: "Lower half of the sidebar in a Git Workspace.",
    effect: "Select a ref to filter History or run branch/tag/stash/remote/worktree Operations from its menu.",
    cli: ["git branch", "git tag", "git stash", "git remote", "git worktree"],
    contexts: ["git-changes", "git-history", "git-blame", "toolbar"],
    keywords: ["refs", "branches", "tags", "stashes", "分支", "标签"],
  },
  {
    id: "control-git-blame-input",
    kind: "control",
    name: "Git Blame path input",
    what: "The path field and Blame button that load line-by-line attribution for a tracked file.",
    where: "Top of the Git Blame view.",
    effect: "Loads git blame for the entered repository-relative path.",
    cli: ["git blame"],
    contexts: ["git-blame"],
    keywords: ["git blame", "path", "追溯"],
  },
  {
    id: "control-svn-log-search",
    kind: "control",
    name: "Log search and filters",
    what: "The search field, author/date filters, compare-range and AI summary controls in SVN Log view.",
    where: "Top toolbar of the SVN Log view.",
    effect: "Filters displayed revisions; comparing or summarizing runs read-only queries.",
    cli: ["svn log", "svn diff -r"],
    contexts: ["svn-log"],
    keywords: ["log search", "filter", "日志搜索", "筛选"],
  },
  {
    id: "control-svn-blame-ignore-ws",
    kind: "control",
    name: "Blame revision, ignore whitespace, and open in editor controls",
    what: "The Blame view toolbar controls for viewing a specific revision, ignoring whitespace, and opening the file.",
    where: "Top toolbar of the SVN Blame view.",
    effect: "Reloads blame for the chosen revision or whitespace mode; opening the editor launches your configured editor.",
    cli: ["svn blame -r <rev>", "svn blame -x -w"],
    contexts: ["svn-blame"],
    keywords: ["blame", "revision", "whitespace", "追溯"],
  },
  {
    id: "control-svn-repo-toolbar",
    kind: "control",
    name: "Repository URL bar and remote actions",
    what: "The URL input, Go up, New folder, Import, Export, View log, and Checkout actions in Repository view.",
    where: "Top bar of the SVN Repository view.",
    effect: "Browses remote URLs and runs remote SVN Operations after confirmation where applicable.",
    cli: ["svn list", "svn mkdir", "svn import", "svn export"],
    contexts: ["svn-repo"],
    keywords: ["repository", "url", "remote", "仓库", "远端"],
  },

  // ---------------------------------------------------------------------------
  // Dialogs and shared UI
  // ---------------------------------------------------------------------------
  {
    id: "view-commit-dialog-svn",
    kind: "view",
    name: "SVN Commit dialog",
    what: "The dialog showing files to commit, recent messages, commit message, and unversioned file choices.",
    where: "Opens from the Commit button in the toolbar.",
    effect: "Commits selected changed files (and checked unversioned files) to the repository.",
    cli: ["svn commit"],
    operation: "op-commit",
    contexts: ["svn-commit"],
    keywords: ["commit dialog", "提交窗口"],
  },
  {
    id: "view-settings-ai",
    kind: "view",
    name: "Settings → AI",
    what: "AI settings for endpoint, model, API key, language, and prompt customization.",
    where: "Settings dialog, AI tab.",
    effect: "Saving changes updates AI behavior; API keys are stored in the system credential store.",
    contexts: ["settings", "error"],
    action: "open-ai-settings",
    keywords: ["ai settings", "api key", "model", "设置", "模型"],
  },
  {
    id: "control-toolbar-ai-assistant",
    kind: "control",
    name: "AI Assistant button",
    what: "Opens the optional AI Assistant chat panel for open-ended questions and Assistant Tools.",
    where: "Sparkles icon in the titlebar toolbar (shortcut ⌘⇧A / Ctrl+Shift+A).",
    effect: "Opens the chat panel; it is no longer the primary AI surface and does not host Guide answers.",
    contexts: ["toolbar"],
    keywords: ["assistant", "chat", "ai", "助手", "对话"],
  },
  {
    id: "control-transcript",
    kind: "control",
    name: "Transcript button",
    what: "Toggles the Command Transcript drawer.",
    where: "Terminal icon in the titlebar toolbar.",
    effect: "Shows recorded svn/git commands with status, output, and duration.",
    contexts: ["toolbar"],
    keywords: ["transcript", "command log", "命令日志"],
  },

  // ---------------------------------------------------------------------------
  // Common errors and empty states
  // ---------------------------------------------------------------------------
  {
    id: "error-auth-required",
    kind: "error",
    name: "Authentication required",
    what: "The SVN repository rejected the request and needs credentials.",
    where: "Error message or auth dialog when running an SVN Operation.",
    effect: "Kestrel opens the Account dialog to enter or update the repository credentials, then retries.",
    cli: ["svn --username <user>"],
    contexts: ["error", "svn-changes", "svn-log", "svn-repo"],
    keywords: ["auth", "credentials", "login", "密码", "认证"],
  },
  {
    id: "error-wc-locked",
    kind: "error",
    name: "Working copy is locked",
    what: "An interrupted SVN Operation left working-copy locks behind.",
    where: "Error message when an Operation fails with a locked working copy.",
    effect: "Run Cleanup to remove the locks, then retry the Operation.",
    cli: ["svn cleanup"],
    action: "cleanup-workspace",
    operation: "op-cleanup",
    contexts: ["error", "svn-changes"],
    keywords: ["locked", "cleanup", "锁定", "清理"],
  },
  {
    id: "error-ai-not-configured",
    kind: "error",
    name: "AI model not configured",
    what: "An AI action was attempted before choosing an AI model in Settings → AI.",
    where: "Message when opening an AI action without configuration.",
    effect: "Opens Settings → AI so you can set the endpoint and model.",
    contexts: ["error", "settings"],
    action: "open-ai-settings",
    keywords: ["ai model", "not configured", "未配置", "模型"],
  },
  {
    id: "error-ai-request-failed",
    kind: "error",
    name: "AI request failed",
    what: "The configured AI endpoint returned an error or could not be reached.",
    where: "AI result modal, Guide panel, or toast error.",
    effect: "Check the endpoint, model, API key, and network/proxy in Settings → AI, then retry.",
    contexts: ["error", "settings"],
    action: "open-ai-settings",
    keywords: ["ai error", "request failed", "网络", "接口"],
  },
  {
    id: "error-conflict-markers",
    kind: "error",
    name: "Conflict markers remain",
    what: "The file still contains unresolved conflict markers so it cannot be committed.",
    where: "Warning when resolving as working or committing.",
    effect: "Resolve the conflict with Mine, Theirs, Resolved, AI Merge, or external merge, or remove the markers manually.",
    cli: ["svn resolve --accept working"],
    operation: "operation-resolve",
    contexts: ["error", "conflict-row"],
    keywords: ["conflict marker", "markers", "冲突标记"],
  },
  {
    id: "error-ai-merge-rejected",
    kind: "error",
    name: "AI merge output rejected",
    what: "The AI merge result was empty, still contained conflict markers, or was too large to generate safely.",
    where: "AI Merge preview error state.",
    effect: "Nothing is written to the working file; resolve manually or retry with a smaller/cleaner file.",
    contexts: ["error", "conflict-row"],
    keywords: ["ai merge", "too large", "empty", "冲突过大"],
  },
  {
    id: "empty-svn-clean",
    kind: "error",
    name: "Working copy is clean",
    what: "There are no local changes in the SVN working copy to display.",
    where: "Working Copy view when the change list is empty.",
    effect: "Nothing to commit or revert; use Update to fetch new changes or switch tabs to inspect history.",
    cli: ["svn status"],
    contexts: ["empty-state", "svn-changes"],
    keywords: ["clean", "no changes", "无改动"],
  },
  {
    id: "empty-svn-no-matches",
    kind: "error",
    name: "No changes match the current search or filters",
    what: "The working copy has changes, but the current search text or filter pills hide them all.",
    where: "Working Copy view empty state.",
    effect: "Clear filters or change the search text to see the changes again.",
    contexts: ["empty-state", "svn-changes"],
    keywords: ["no matches", "filter", "没有匹配"],
  },
  {
    id: "empty-log",
    kind: "error",
    name: "No log entries found",
    what: "The log query returned no revisions for the current target, search text, or filter.",
    where: "Log view and Git History view empty state.",
    effect: "Clear the search or change the target/file to load history again.",
    cli: ["svn log", "git log"],
    contexts: ["empty-state", "svn-log", "git-history"],
    keywords: ["no log", "empty", "无提交记录"],
  },
  {
    id: "empty-git-clean",
    kind: "error",
    name: "No Git changes",
    what: "The Git working tree has no unstaged or staged changes.",
    where: "Git Changes view empty state.",
    effect: "Nothing to commit; inspect History or fetch/pull from the remote.",
    cli: ["git status"],
    contexts: ["empty-state", "git-changes"],
    keywords: ["clean", "no changes", "无改动"],
  },
  {
    id: "empty-blame",
    kind: "error",
    name: "No file selected for Blame",
    what: "The Blame view has no tracked file to annotate yet.",
    where: "Blame view empty state.",
    effect: "Select a versioned file from Working Copy or Changes (or enter a Git path) and open Blame.",
    cli: ["svn blame", "git blame"],
    contexts: ["empty-state", "svn-blame", "git-blame"],
    keywords: ["blame", "empty", "未选择文件"],
  },
  {
    id: "empty-repo",
    kind: "error",
    name: "Repository browser empty",
    what: "No repository URL or bookmark is selected for browsing.",
    where: "Repository view empty state.",
    effect: "Enter a repository URL above or pick a bookmark from the sidebar to list its contents.",
    contexts: ["empty-state", "svn-repo"],
    keywords: ["repo", "empty", "仓库"],
  },
  {
    id: "empty-transcript",
    kind: "error",
    name: "No commands in transcript",
    what: "No svn/git command has been recorded yet in this session.",
    where: "Command Transcript drawer empty state.",
    effect: "Run any Operation (Update, Commit, Refresh, etc.) to see commands recorded here.",
    contexts: ["empty-state", "transcript"],
    keywords: ["transcript", "empty", "暂无命令"],
  },
];

export const GUIDE_INDEX: GuideEntry[] = [...BASE_GUIDE_INDEX, ...GUIDE_COMMAND_ENTRIES];

export { findGuideCommandEntry } from "./guideCommands";

export function findGuideEntry(id: string): GuideEntry | undefined {
  return GUIDE_INDEX.find((entry) => entry.id === id);
}

/** Map the active workspace tab to a VCS-agnostic Guide context id. */
export function activeGuideView(isGit: boolean, tab: string): string {
  if (isGit) {
    if (tab === "history") return "git-history";
    if (tab === "blame") return "git-blame";
    return "git-changes";
  }
  if (tab === "log") return "svn-log";
  if (tab === "blame") return "svn-blame";
  if (tab === "repo") return "svn-repo";
  return "svn-changes";
}

export interface GuideSelectionContext {
  view?: string | null;
  dialog?: string | null;
  control?: string | null;
  surface?: string | null;
  commandEntryId?: string | null;
}

/**
 * Trim the feature index to the current interface: universal concepts, the active
 * view/dialog/surface, the selected control, and its related Operation.
 */
export function selectGuideEntries(
  context: GuideSelectionContext,
  index: GuideEntry[] = GUIDE_INDEX
): GuideEntry[] {
  const active = new Set(
    [context.view, context.dialog, context.surface].filter(
      (value): value is string => Boolean(value)
    )
  );
  const selectedIds = new Set(
    [context.control, context.commandEntryId].filter(
      (value): value is string => Boolean(value)
    )
  );
  const selected = index.filter((entry) => selectedIds.has(entry.id));
  const relatedIds = new Set(
    selected
      .flatMap((entry) => [entry.operation, entry.action])
      .filter((value): value is string => Boolean(value))
  );
  return index.filter(
    (entry) =>
      entry.contexts.includes("all") ||
      selectedIds.has(entry.id) ||
      relatedIds.has(entry.id) ||
      entry.contexts.some((ctx) => active.has(ctx))
  );
}

export function formatGuideEntries(entries: GuideEntry[]): string {
  return entries
    .map((entry) => {
      const parts = [
        `[${entry.id}] (${entry.kind}) ${entry.name}`,
        `what: ${entry.what}`,
        `where: ${entry.where}`,
        `effect: ${entry.effect}`,
      ];
      if (entry.cli?.length) parts.push(`cli: ${entry.cli.join("; ")}`);
      if (entry.operation) parts.push(`operation: ${entry.operation}`);
      if (entry.action) parts.push(`action: ${entry.action}`);
      return `- ${parts.join(" | ")}`;
    })
    .join("\n");
}
