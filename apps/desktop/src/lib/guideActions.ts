import { CONFIRM_TOOLS, DANGER_TOOLS } from "@/lib/assistantTools";
import { executeAssistantTool, toolLabel } from "@/lib/assistantExecutor";
import type { WorkspaceStoreLike } from "@/lib/assistantAdapters/types";
import { t } from "@/lib/i18n";

export interface GuideActionDef {
  /** Existing Assistant Tool to run; existing confirmation sets decide gating. */
  tool?: string;
  /** Static arguments for the Assistant Tool. */
  args?: Record<string, unknown>;
  /** Derive arguments from the current Workspace state at execution time. */
  buildArgs?: (ws: WorkspaceStoreLike) => Record<string, unknown> | null;
  /** Existing UI-only action. */
  ui?: "open-ai-settings";
  vcs?: "svn" | "git";
}

export const GUIDE_ACTIONS: Record<string, GuideActionDef> = {
  "open-commit-dialog": {
    tool: "draft_commit",
  },
  "update-workspace": {
    vcs: "svn",
    tool: "update_working_copy",
  },
  "cleanup-workspace": {
    vcs: "svn",
    tool: "cleanup_working_copy",
  },
  "open-branch-dialog": {
    vcs: "svn",
    tool: "open_branch_dialog",
    args: { mode: "switch" },
  },
  "revert-checked-files": {
    vcs: "svn",
    tool: "revert_files",
    buildArgs: (ws) =>
      ws.checkedPaths.size > 0 ? { paths: Array.from(ws.checkedPaths) } : null,
  },
  "open-ai-settings": {
    ui: "open-ai-settings",
  },
  "open-changes-view": {
    tool: "switch_tab",
    args: { tab: "changes" },
  },
  "open-log-view": {
    tool: "switch_tab",
    args: { tab: "log" },
  },
  "open-blame-view": {
    tool: "switch_tab",
    args: { tab: "blame" },
  },
  "open-repo-view": {
    tool: "switch_tab",
    args: { tab: "repo" },
    vcs: "svn",
  },
};

export const GUIDE_ACTION_IDS: string[] = Object.keys(GUIDE_ACTIONS);

/** Human label for the "Do it" button so the user sees what will run. */
export function guideActionLabel(id: string | null | undefined): string {
  const action = getGuideAction(id);
  if (!action) return "";
  if (action.ui === "open-ai-settings") return t("aiOpenSettings");
  if (action.tool === "switch_tab") {
    const tab = action.args?.tab;
    if (tab === "changes") return t("tabChanges");
    if (tab === "log") return t("tabLog");
    if (tab === "blame") return t("tabBlame");
    if (tab === "repo") return t("tabRepo");
  }
  return action.tool ? toolLabel(action.tool) : t("guideDoIt");
}

/** Whitelisted action ids applicable to the active VCS. */
export function guideActionIdsForVcs(isGit: boolean): string[] {
  const vcs = isGit ? "git" : "svn";
  return GUIDE_ACTION_IDS.filter((id) => {
    const action = GUIDE_ACTIONS[id];
    return !action.vcs || action.vcs === vcs;
  });
}

export function isGuideActionAllowed(id: string | null | undefined): boolean {
  return Boolean(id && Object.prototype.hasOwnProperty.call(GUIDE_ACTIONS, id));
}

export function getGuideAction(id: string | null | undefined): GuideActionDef | null {
  if (!id || !Object.prototype.hasOwnProperty.call(GUIDE_ACTIONS, id)) return null;
  return GUIDE_ACTIONS[id];
}

/** Whether the whitelisted action can run against the current Workspace right now. */
export function canRunGuideAction(ws: WorkspaceStoreLike, id: string | null | undefined): boolean {
  const action = getGuideAction(id);
  if (!action) return false;
  if (action.ui === "open-ai-settings") return true;
  if (!action.tool || !ws.activeWc) return false;
  if (action.vcs && (ws.isGit ? "git" : "svn") !== action.vcs) return false;
  if (action.buildArgs && !action.buildArgs(ws)) return false;
  return true;
}

/**
 * Execute a whitelisted Guide action through existing UI Operations / Assistant Tools.
 * Every write action keeps the existing confirmation rules (including danger dialogs).
 */
export async function executeGuideAction(
  ws: WorkspaceStoreLike,
  id: string | null | undefined
): Promise<boolean> {
  const action = getGuideAction(id);
  if (!action) return false;
  if (action.vcs && (ws.isGit ? "git" : "svn") !== action.vcs) return false;
  if (action.ui) {
    if (action.ui === "open-ai-settings") {
      ws.openSettings("ai");
      return true;
    }
    return false;
  }
  if (!action.tool) return false;
  const args = action.buildArgs ? action.buildArgs(ws) : (action.args ?? {});
  if (!args) return false;
  const tool = action.tool;
  const run = async (): Promise<boolean> => {
    try {
      await executeAssistantTool(ws, tool, args);
      return true;
    } catch (e) {
      ws.handleError(e);
      return false;
    }
  };
  if (CONFIRM_TOOLS.has(tool)) {
    ws.askConfirm({
      title: `${t("aiAssistantConfirmTitle")} · ${toolLabel(tool)}`,
      description: t("guideActionConfirmDesc", { action: toolLabel(tool) }),
      confirmLabel: t("guideDoIt"),
      danger: DANGER_TOOLS.has(tool),
      onConfirm: run,
    });
    return true;
  }
  return await run();
}
