export interface AssistantToolDef {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: {
      type: "object";
      properties: Record<string, unknown>;
      required?: string[];
    };
  };
}

function tool(
  name: string,
  description: string,
  properties: Record<string, unknown> = {},
  required: string[] = []
): AssistantToolDef {
  return {
    type: "function",
    function: {
      name,
      description,
      parameters: { type: "object", properties, required },
    },
  };
}

export const ASSISTANT_TOOLS: AssistantToolDef[] = [
  tool(
    "get_working_copy_status",
    "List local changes in the current working copy (modified, added, deleted, conflicted, unversioned, locks, changelists).",
    { query: { type: "string", description: "Optional substring filter on file path." } }
  ),
  tool(
    "get_file_diff",
    "Get the unified diff for a local changed file.",
    { path: { type: "string", description: "Working-copy relative path; defaults to the selected file." } }
  ),
  tool(
    "read_repo_file",
    "Read a line range from a text file in the current repository to inspect surrounding code and context.",
    {
      path: { type: "string", description: "Repository-relative file path." },
      startLine: { type: "integer", description: "1-based start line (default 1)." },
      endLine: { type: "integer", description: "1-based end line (default 120, max 250 lines per call)." },
    },
    ["path"]
  ),
  tool(
    "search_in_repo",
    "Search for a symbol, function name, or text across files in the current repository.",
    {
      query: { type: "string", description: "Case-insensitive search text or symbol name." },
      maxResults: { type: "integer", description: "Max matching lines to return (1-80, default 40)." },
    },
    ["query"]
  ),
  tool(
    "git_list_refs",
    "List local branches, remote branches, tags, stashes, and any active merge/rebase operation in a Git repository."
  ),
  tool(
    "git_stage_files",
    "Stage specific files in a Git repository.",
    { paths: { type: "array", items: { type: "string" }, description: "Repository-relative file paths to stage." } },
    ["paths"]
  ),
  tool(
    "git_unstage_files",
    "Unstage specific files in a Git repository.",
    { paths: { type: "array", items: { type: "string" }, description: "Repository-relative file paths to unstage." } },
    ["paths"]
  ),
  tool(
    "get_log",
    "Read recent SVN revision log entries.",
    {
      limit: { type: "integer", description: "How many revisions (1-50, default 10)." },
      path: { type: "string", description: "Optional file path to get its history." },
    }
  ),
  tool(
    "get_blame",
    "Get line-by-line blame for a file.",
    { path: { type: "string", description: "Working-copy relative path." } },
    ["path"]
  ),
  tool(
    "get_properties",
    "Get SVN properties (svn:ignore, svn:externals, etc.) for a path.",
    { path: { type: "string", description: "Working-copy relative path." } },
    ["path"]
  ),
  tool(
    "get_wc_health",
    "Run a working copy health check (revision, mixed revisions, conflicts, locks, counts)."
  ),
  tool(
    "list_shelves",
    "List locally saved shelves (stashed changes) for the current working copy."
  ),
  tool(
    "list_remote",
    "List entries of a remote SVN URL.",
    { url: { type: "string", description: "URL; defaults to current repository browser URL." } }
  ),
  tool(
    "switch_tab",
    "Switch the app view.",
    {
      tab: {
        type: "string",
        enum: ["changes", "log", "history", "blame", "repo"],
        description: "Target view.",
      },
    },
    ["tab"]
  ),
  tool(
    "open_file",
    "Open a local file in the Working Copy view and load its diff.",
    { path: { type: "string", description: "Working-copy relative path." } },
    ["path"]
  ),
  tool(
    "open_revision",
    "Open the Log view at a specific revision.",
    { revision: { type: "integer", description: "SVN revision number." } },
    ["revision"]
  ),
  tool(
    "add_files",
    "Add unversioned/new files to SVN (svn add; requires user confirmation).",
    { paths: { type: "array", items: { type: "string" } } },
    ["paths"]
  ),
  tool(
    "delete_files",
    "Delete versioned files from SVN working copy (requires user confirmation).",
    { paths: { type: "array", items: { type: "string" } } },
    ["paths"]
  ),
  tool(
    "draft_commit",
    "Open the Commit dialog prefilled with files and optional message so the user can review and commit.",
    {
      message: { type: "string", description: "Optional commit message to prefill." },
      paths: { type: "array", items: { type: "string" }, description: "Optional files to pre-check." },
    }
  ),
  tool(
    "open_branch_dialog",
    "Open the Switch / Merge / Branch dialog prefilled with a URL.",
    {
      mode: { type: "string", enum: ["switch", "merge", "branch"] },
      targetUrl: { type: "string", description: "Optional URL to prefill." },
    },
    ["mode"]
  ),
  tool(
    "update_working_copy",
    "Update the current working copy from the repository (requires user confirmation)."
  ),
  tool(
    "cleanup_working_copy",
    "Run svn cleanup on the current working copy (requires user confirmation)."
  ),
  tool(
    "commit_changes",
    "Commit local changes with a message (requires user confirmation).",
    {
      message: { type: "string", description: "Commit message." },
      paths: {
        type: "array",
        items: { type: "string" },
        description: "Optional paths; defaults to checked/changed tracked files.",
      },
    },
    ["message"]
  ),
  tool(
    "revert_files",
    "Revert local changes in files, discarding edits (requires user confirmation).",
    { paths: { type: "array", items: { type: "string" } } },
    ["paths"]
  ),
  tool(
    "resolve_conflict",
    "Resolve a conflicted file with mine-full, theirs-full, or working (requires user confirmation).",
    {
      path: { type: "string" },
      accept: { type: "string", enum: ["mine-full", "theirs-full", "working"] },
    },
    ["path", "accept"]
  ),
  tool(
    "add_ignore",
    "Add an ignore svn:ignore pattern for a file or its extension (requires user confirmation).",
    {
      path: { type: "string" },
      byExtension: { type: "boolean" },
    },
    ["path"]
  ),
];

export const GIT_TOOL_NAMES = new Set<string>([
  "get_working_copy_status",
  "get_file_diff",
  "read_repo_file",
  "search_in_repo",
  "get_log",
  "get_blame",
  "git_list_refs",
  "git_stage_files",
  "git_unstage_files",
  "list_shelves",
  "switch_tab",
  "draft_commit",
]);

export const SVN_ONLY_TOOL_NAMES = new Set<string>([
  "get_properties",
  "get_wc_health",
  "list_remote",
  "open_file",
  "open_revision",
  "add_files",
  "delete_files",
  "open_branch_dialog",
  "update_working_copy",
  "cleanup_working_copy",
  "commit_changes",
  "revert_files",
  "resolve_conflict",
  "add_ignore",
]);

export const GIT_ONLY_TOOL_NAMES = new Set<string>([
  "git_list_refs",
  "git_stage_files",
  "git_unstage_files",
]);

export function getAssistantTools(isGit: boolean): AssistantToolDef[] {
  return isGit
    ? ASSISTANT_TOOLS.filter((item) => GIT_TOOL_NAMES.has(item.function.name))
    : ASSISTANT_TOOLS.filter((item) => !GIT_ONLY_TOOL_NAMES.has(item.function.name));
}

export const CONFIRM_TOOLS = new Set<string>([
  "commit_changes",
  "revert_files",
  "resolve_conflict",
  "delete_files",
  "update_working_copy",
  "cleanup_working_copy",
  "add_files",
  "add_ignore",
]);

export const DANGER_TOOLS = new Set<string>([
  "revert_files",
  "commit_changes",
  "delete_files",
]);
