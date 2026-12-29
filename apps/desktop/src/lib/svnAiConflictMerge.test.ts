import { createPinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/tauri";
import { effectiveLocale } from "@/lib/i18n";
import { useWorkspaceStore } from "@/stores/workspace";

function setupSvnStore() {
  const store = useWorkspaceStore(createPinia());
  store.config.workingCopies = [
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
  store.config.settings.ai.model = "test-model";
  store.activeWcId = "wc-1";
  return store;
}

describe("SVN text conflict AI merge", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.spyOn(api, "svnStatus").mockResolvedValue([]);
    vi.spyOn(api, "getTranscript").mockResolvedValue([]);
    vi.spyOn(api, "svnReadWorkingFile").mockResolvedValue(
      "line 1\n<<<<<<< .mine\nMINE\n=======\nTHEIRS\n>>>>>>> .r2\nline 3\n"
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("requests a merge, previews it, and applies write + resolve only after danger confirmation", async () => {
    const merged = "line 1\nMERGED\nline 3\n";
    const aiMerge = vi.spyOn(api, "aiMergeSvnConflict").mockResolvedValue(merged);
    const apply = vi.spyOn(api, "svnApplyConflictMerge").mockResolvedValue(undefined);
    const status = vi.spyOn(api, "svnStatus").mockResolvedValue([]);
    const store = setupSvnStore();

    await store.requestAiConflictMerge("merge.txt");

    expect(aiMerge).toHaveBeenCalledWith("/tmp/demo", "merge.txt", effectiveLocale.value);
    expect(store.aiMergePreview).toMatchObject({
      path: "merge.txt",
      loading: false,
      merged,
      error: null,
    });
    expect(store.confirmDialog).toBeNull();
    expect(apply).not.toHaveBeenCalled();

    store.confirmAiConflictMerge();
    expect(store.confirmDialog?.danger).toBe(true);
    expect(store.confirmDialog?.title).toContain("merge.txt");
    expect(apply).not.toHaveBeenCalled();

    // Cancelling the danger confirmation leaves the working copy untouched.
    store.confirmDialog = null;
    expect(apply).not.toHaveBeenCalled();
    expect(store.aiMergePreview).not.toBeNull();

    // Confirming writes the merged content and lets the backend resolve with --accept working.
    store.confirmAiConflictMerge();
    const dlg = store.confirmDialog!;
    await dlg.onConfirm();
    await vi.waitFor(() => {
      expect(apply).toHaveBeenCalledTimes(1);
      expect(apply).toHaveBeenCalledWith("/tmp/demo", "merge.txt", merged);
      expect(store.aiMergePreview).toBeNull();
    });
    expect(status).toHaveBeenCalled();
  });

  it("closes the preview on cancel without touching the working copy", async () => {
    vi.spyOn(api, "aiMergeSvnConflict").mockResolvedValue("merged\n");
    const apply = vi.spyOn(api, "svnApplyConflictMerge").mockResolvedValue(undefined);
    const store = setupSvnStore();

    await store.requestAiConflictMerge("merge.txt");
    expect(store.aiMergePreview).not.toBeNull();
    store.closeAiConflictMerge();

    expect(store.aiMergePreview).toBeNull();
    expect(apply).not.toHaveBeenCalled();
    expect(store.confirmDialog).toBeNull();
  });

  it("surfaces merge errors in the preview and never applies or confirms", async () => {
    vi.spyOn(api, "aiMergeSvnConflict").mockRejectedValue(new Error("AI returned conflict markers"));
    const apply = vi.spyOn(api, "svnApplyConflictMerge").mockResolvedValue(undefined);
    const store = setupSvnStore();

    await store.requestAiConflictMerge("merge.txt");

    expect(store.aiMergePreview).toMatchObject({
      path: "merge.txt",
      loading: false,
      merged: "",
      error: "AI returned conflict markers",
    });
    store.confirmAiConflictMerge();
    expect(store.confirmDialog).toBeNull();
    expect(apply).not.toHaveBeenCalled();
  });

  it("does not start a merge when AI is not configured", async () => {
    const aiMerge = vi.spyOn(api, "aiMergeSvnConflict").mockResolvedValue("merged\n");
    const store = setupSvnStore();
    store.config.settings.ai.model = "";

    await store.requestAiConflictMerge("merge.txt");

    expect(aiMerge).not.toHaveBeenCalled();
    expect(store.aiMergePreview).toBeNull();
    expect(store.showSettingsModal).toBe(true);
  });
});
