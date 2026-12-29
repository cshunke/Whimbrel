import { api } from "@/lib/tauri";
import { t } from "@/lib/i18n";
import { runGitAssistantTool } from "./assistantAdapters/git";
import { runSvnAssistantTool } from "./assistantAdapters/svn";
import {
  clip,
  type AssistantToolResult,
  type ConfirmDetails,
  type WorkspaceStoreLike,
} from "./assistantAdapters/types";

export type { AssistantToolResult, ConfirmDetails, WorkspaceStoreLike };
export { clip };

export function safeParseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function errorText(e: unknown): string {
  if (typeof e === "string") return e;
  if (typeof e === "object" && e && "message" in e) {
    return String((e as { message: unknown }).message);
  }
  return String(e);
}

export function toolLabel(name: string): string {
    switch (name) {
      case "get_working_copy_status":
        return t("aiToolStatus");
      case "get_file_diff":
        return t("aiToolDiff");
      case "read_repo_file":
        return t("aiToolReadFile");
      case "search_in_repo":
        return t("aiToolSearchRepo");
      case "git_list_refs":
        return t("aiToolGitRefs");
      case "git_stage_files":
        return t("aiToolGitStage");
      case "git_unstage_files":
        return t("aiToolGitUnstage");
      case "get_log":
        return t("aiToolLog");
      case "get_blame":
        return t("aiToolBlame");
      case "get_properties":
        return t("aiToolProps");
      case "get_wc_health":
        return t("aiToolHealth");
      case "list_shelves":
        return t("aiToolShelves");
      case "list_remote":
        return t("aiToolRemote");
      case "switch_tab":
        return t("aiToolSwitchTab");
      case "open_file":
        return t("aiToolOpenFile");
      case "open_revision":
        return t("aiToolOpenRev");
      case "update_working_copy":
        return t("aiToolUpdate");
      case "cleanup_working_copy":
        return t("aiToolCleanup");
      case "commit_changes":
        return t("aiToolCommit");
      case "revert_files":
        return t("aiToolRevert");
      case "resolve_conflict":
        return t("aiToolResolve");
      case "add_ignore":
        return t("aiToolIgnore");
      case "add_files":
        return t("aiToolAddFiles");
      case "delete_files":
        return t("aiToolDeleteFiles");
      case "draft_commit":
        return t("aiToolDraftCommit");
      case "open_branch_dialog":
        return t("aiToolBranchDialog");
      default:
        return name;
    }
  }


export function hygieneLabel(rule: string): string {
    switch (rule) {
      case "conflict-marker":
        return t("hygieneConflictMarker");
      case "trailing-whitespace":
        return t("hygieneTrailingWs");
      case "mixed-line-endings":
        return t("hygieneMixedEol");
      case "no-final-newline":
        return t("hygieneNoNewline");
      case "secret":
        return t("hygieneSecret");
      case "debug-print":
        return t("hygieneDebug");
      case "large-file":
        return t("hygieneLargeFile");
      default:
        return rule;
    }
  }

export async function executeAssistantTool(
  ws: WorkspaceStoreLike,
  name: string,
  args: Record<string, unknown>,
  details?: ConfirmDetails
): Promise<AssistantToolResult> {
  const wc = ws.activeWc;
  const requireWc = () => {
    if (!wc) throw new Error("No active workspace is selected.");
    return wc;
  };

  if (name === "read_repo_file") {
    const cur = requireWc();
    const path = typeof args.path === "string" ? args.path.trim() : "";
    if (!path) throw new Error("path is required.");
    const startLine = typeof args.startLine === "number" ? Math.max(1, Math.round(args.startLine)) : 1;
    const endLine = typeof args.endLine === "number" ? Math.max(startLine, Math.round(args.endLine)) : startLine + 119;
    const content = await api.readRepoFile(cur.path, path, startLine, endLine);
    return { content: clip(content), summary: `${t("aiToolReadFile")}: ${path}` };
  }
  if (name === "search_in_repo") {
    const cur = requireWc();
    const query = typeof args.query === "string" ? args.query.trim() : "";
    if (!query) throw new Error("query is required.");
    const maxResults = typeof args.maxResults === "number" ? Math.round(args.maxResults) : 40;
    const content = await api.searchInRepo(cur.path, query, maxResults);
    return { content: clip(content), summary: `${t("aiToolSearchRepo")}: ${query}` };
  }

  if (ws.isGit) {
    return await runGitAssistantTool(ws, requireWc(), name, args);
  }
  return await runSvnAssistantTool(ws, requireWc, name, args, details);
}
