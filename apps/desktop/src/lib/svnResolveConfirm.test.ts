import { createPinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/tauri";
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
  store.activeWcId = "wc-1";
  return store;
}

describe("requestResolveFiles", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.spyOn(api, "svnStatus").mockResolvedValue([]);
    vi.spyOn(api, "getTranscript").mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(["mine-full", "theirs-full"] as const)(
    "requires danger confirmation before %s overwrites a conflicted file",
    async (accept) => {
      const svnResolve = vi.spyOn(api, "svnResolve").mockResolvedValue("Resolved");
      const store = setupSvnStore();
      await store.requestResolveFiles(["merge.txt"], accept);

      expect(svnResolve).not.toHaveBeenCalled();
      expect(store.confirmDialog).not.toBeNull();
      expect(store.confirmDialog?.danger).toBe(true);
      expect(store.confirmDialog?.description).toContain("merge.txt");

      // Cancelling keeps file untouched
      const dlg = store.confirmDialog!;
      store.confirmDialog = null;
      expect(svnResolve).not.toHaveBeenCalled();

      // Confirming resolves only the selected file with the chosen accept mode
      await dlg.onConfirm();
      await vi.waitFor(() => {
        expect(svnResolve).toHaveBeenCalledTimes(1);
        expect(svnResolve).toHaveBeenCalledWith("/tmp/demo", ["merge.txt"], accept);
      });
    }
  );

  it("warns before marking working as resolved when conflict markers remain", async () => {
    const svnResolve = vi.spyOn(api, "svnResolve").mockResolvedValue("Resolved");
    const checkHygiene = vi.spyOn(api, "checkCommitHygiene").mockResolvedValue([
      { path: "merge.txt", rule: "conflict-marker", line: 4, detail: null },
    ]);
    const store = setupSvnStore();

    await store.requestResolveFiles(["merge.txt"], "working");

    expect(checkHygiene).toHaveBeenCalledWith("/tmp/demo", ["merge.txt"]);
    expect(svnResolve).not.toHaveBeenCalled();
    expect(store.confirmDialog).not.toBeNull();
    expect(store.confirmDialog?.danger).toBe(true);
    expect(store.confirmDialog?.description).toContain("merge.txt:4");

    const dlg = store.confirmDialog!;
    store.confirmDialog = null;
    await dlg.onConfirm();
    await vi.waitFor(() => {
      expect(svnResolve).toHaveBeenCalledTimes(1);
      expect(svnResolve).toHaveBeenCalledWith("/tmp/demo", ["merge.txt"], "working");
    });
  });

  it("resolves working directly when no conflict markers remain", async () => {
    const svnResolve = vi.spyOn(api, "svnResolve").mockResolvedValue("Resolved");
    vi.spyOn(api, "checkCommitHygiene").mockResolvedValue([
      { path: "merge.txt", rule: "trailing-whitespace", line: 2, detail: "1 lines" },
    ]);
    const store = setupSvnStore();

    const ok = await store.requestResolveFiles(["merge.txt"], "working");

    expect(ok).toBe(true);
    expect(store.confirmDialog).toBeNull();
    expect(svnResolve).toHaveBeenCalledTimes(1);
    expect(svnResolve).toHaveBeenCalledWith("/tmp/demo", ["merge.txt"], "working");
  });
});
