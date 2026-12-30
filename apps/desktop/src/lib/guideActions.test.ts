import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/tauri";
import {
  GUIDE_ACTIONS,
  GUIDE_ACTION_IDS,
  canRunGuideAction,
  executeGuideAction,
  guideActionIdsForVcs,
  guideActionLabel,
  isGuideActionAllowed,
} from "@/lib/guideActions";
import { getAppLocale, setAppLocale } from "@/lib/i18n";
import { useWorkspaceStore } from "@/stores/workspace";

function setupSvn() {
  const pinia = createPinia();
  setActivePinia(pinia);
  const ws = useWorkspaceStore(pinia);
  ws.config.workingCopies = [
    {
      kind: "svn",
      id: "wc-1",
      name: "demo",
      path: "/tmp/demo",
      url: "file:///tmp/repo",
      repoRoot: "file:///tmp/repo",
      revision: 2,
    },
  ];
  ws.config.settings.ai.model = "test-model";
  ws.activeWcId = "wc-1";
  ws.activeTab = "changes";
  return ws;
}

describe("Guide action whitelist and execution", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.spyOn(api, "svnStatus").mockResolvedValue([]);
    vi.spyOn(api, "getTranscript").mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("maps whitelisted ids to existing Operations/Tools and rejects unknown ids", () => {
    expect(isGuideActionAllowed("open-commit-dialog")).toBe(true);
    expect(isGuideActionAllowed("update-workspace")).toBe(true);
    expect(isGuideActionAllowed("revert-checked-files")).toBe(true);
    expect(isGuideActionAllowed("open-ai-settings")).toBe(true);
    expect(isGuideActionAllowed("not-a-real-action")).toBe(false);
    expect(GUIDE_ACTIONS["open-commit-dialog"].tool).toBe("draft_commit");
    expect(GUIDE_ACTIONS["update-workspace"].tool).toBe("update_working_copy");
    expect(GUIDE_ACTIONS["open-branch-dialog"].tool).toBe("open_branch_dialog");
    expect(GUIDE_ACTIONS["open-repo-view"].vcs).toBe("svn");
  });

  it("labels the action button with the action that will run", () => {
    const previous = getAppLocale();
    setAppLocale("en-US");
    try {
      expect(guideActionLabel("update-workspace")).toBe("Update working copy");
      expect(guideActionLabel("open-commit-dialog")).toBe("Open Commit dialog");
      expect(guideActionLabel("open-ai-settings")).toBe("AI Settings");
      expect(guideActionLabel("open-changes-view")).toBe("Working Copy");
      expect(guideActionLabel("not-a-real-action")).toBe("");
    } finally {
      setAppLocale(previous);
    }
  });

  it("runs non-write UI operations without a confirmation dialog", async () => {
    const ws = setupSvn();
    ws.activeTab = "log";

    const handled = await executeGuideAction(ws, "open-changes-view");
    expect(handled).toBe(true);
    expect(ws.activeTab).toBe("changes");
    expect(ws.confirmDialog).toBeNull();

    await executeGuideAction(ws, "open-ai-settings");
    expect(ws.showSettingsModal).toBe(true);
    expect(ws.settingsTab).toBe("ai");
    expect(ws.confirmDialog).toBeNull();
  });

  it("routes write Operations through the existing confirmation flow", async () => {
    const update = vi.spyOn(api, "svnUpdateTask").mockResolvedValue("Updated");
    const ws = setupSvn();

    const first = await executeGuideAction(ws, "update-workspace");
    expect(first).toBe(true);
    expect(ws.confirmDialog).not.toBeNull();
    expect(ws.confirmDialog?.danger).toBe(false);
    expect(update).not.toHaveBeenCalled();

    // Cancelling the confirmation leaves the Workspace untouched.
    ws.confirmDialog = null;
    expect(update).not.toHaveBeenCalled();

    await executeGuideAction(ws, "update-workspace");
    const dlg = ws.confirmDialog!;
    await dlg.onConfirm();
    await vi.waitFor(() => {
      expect(update).toHaveBeenCalledTimes(1);
      expect(update.mock.calls[0][1]).toBe("/tmp/demo");
    });
  });

  it("uses the danger-confirmation path for destructive actions", async () => {
    const revert = vi.spyOn(api, "svnRevert").mockResolvedValue("Reverted");
    const ws = setupSvn();
    ws.checkedPaths = new Set(["a.txt"]);

    expect(canRunGuideAction(ws, "revert-checked-files")).toBe(true);
    await executeGuideAction(ws, "revert-checked-files");
    expect(ws.confirmDialog).not.toBeNull();
    expect(ws.confirmDialog?.danger).toBe(true);
    expect(revert).not.toHaveBeenCalled();

    ws.confirmDialog = null;
    expect(revert).not.toHaveBeenCalled();

    await executeGuideAction(ws, "revert-checked-files");
    const dlg = ws.confirmDialog!;
    await dlg.onConfirm();
    await vi.waitFor(() => {
      expect(revert).toHaveBeenCalledTimes(1);
      expect(revert).toHaveBeenCalledWith("/tmp/demo", ["a.txt"]);
    });
  });

  it("gates SVN-only actions and index ids out of Git Workspaces", async () => {
    const ws = setupSvn();
    ws.config.workingCopies[0].kind = "git";
    ws.checkedPaths = new Set(["a.txt"]);
    const gitIds = guideActionIdsForVcs(true);
    expect(gitIds).toContain("open-commit-dialog");
    expect(gitIds).not.toContain("update-workspace");
    expect(gitIds).not.toContain("cleanup-workspace");
    expect(gitIds).not.toContain("open-branch-dialog");
    expect(gitIds).not.toContain("revert-checked-files");
    expect(gitIds).not.toContain("open-repo-view");
    const svnIds = guideActionIdsForVcs(false);
    expect(svnIds).toContain("update-workspace");
    expect(svnIds).toContain("revert-checked-files");

    for (const id of [
      "update-workspace",
      "cleanup-workspace",
      "open-branch-dialog",
      "revert-checked-files",
      "open-repo-view",
    ]) {
      expect(canRunGuideAction(ws, id), id).toBe(false);
      expect(await executeGuideAction(ws, id), id).toBe(false);
    }
    expect(ws.confirmDialog).toBeNull();
  });

  it("refuses unavailable actions without side effects", async () => {
    const ws = setupSvn();
    ws.checkedPaths = new Set();
    expect(canRunGuideAction(ws, "revert-checked-files")).toBe(false);

    const revert = vi.spyOn(api, "svnRevert");
    const handled = await executeGuideAction(ws, "revert-checked-files");
    expect(handled).toBe(false);
    expect(ws.confirmDialog).toBeNull();
    expect(revert).not.toHaveBeenCalled();

    const unknown = await executeGuideAction(ws, "delete-everything");
    expect(unknown).toBe(false);

    ws.config.workingCopies[0].kind = "git";
    expect(canRunGuideAction(ws, "open-repo-view")).toBe(false);
  });
});
