import { createPinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/tauri";
import { readCommitDraft } from "@/lib/commitDraft";
import { memoryStorage } from "@/lib/testStorage";
import { useWorkspaceStore } from "@/stores/workspace";
import type { ConflictDetail, ConflictSide, StatusEntry } from "@/types/svn";

function entry(overrides: Partial<StatusEntry> & { path: string }): StatusEntry {
  return {
    itemStatus: "modified",
    propsStatus: "none",
    copied: false,
    treeConflicted: false,
    changelist: null,
    lock: null,
    isDir: false,
    ...overrides,
  };
}

function side(content: string): ConflictSide {
  return { available: true, content, reason: null, reasonCode: null };
}

function makeDetail(path: string): ConflictDetail {
  return {
    path,
    isTextConflict: true,
    isPropertyConflict: false,
    isTreeConflict: false,
    isBinaryConflict: false,
    mine: side("MINE\n"),
    base: side("BASE\n"),
    theirs: side("THEIRS\n"),
    working: side("<<<<<<< .mine\nMINE\n=======\nTHEIRS\n>>>>>>> .r2\n"),
    propertyDescription: null,
    treeConflict: null,
  };
}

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

const noopDiff = {
  path: "src/a.txt",
  unifiedDiff: "",
  isBinary: false,
  isImage: false,
  isUnchanged: true,
  plainContent: "",
};

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
  vi.spyOn(api, "watchWorkingCopy").mockResolvedValue(undefined);
  vi.spyOn(api, "svnStatus").mockResolvedValue([]);
  vi.spyOn(api, "svnInfo").mockRejectedValue(new Error("unused"));
  vi.spyOn(api, "svnDiffFile").mockResolvedValue(noopDiff);
  vi.spyOn(api, "getTranscript").mockResolvedValue([]);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("SVN commit dialog conflict guard", () => {
  it.each([
    ["text", { itemStatus: "conflicted" }],
    ["property", { itemStatus: "modified", propsStatus: "conflicted" }],
    ["tree", { itemStatus: "modified", treeConflicted: true }],
  ] as Array<[string, Partial<StatusEntry>]>)(
    "blocks submit without committing when a selected path is %s conflicted",
    async (_label, conflictFields) => {
      const store = setupSvnStore();
      store.statusEntries = [
        entry({ path: "src/a.txt", ...conflictFields }),
        entry({ path: "src/ok.txt", itemStatus: "modified" }),
      ];
      const commit = vi.spyOn(api, "svnCommitTask").mockResolvedValue("Committed");

      const ok = await store.commitFiles(["src/a.txt", "src/ok.txt"], "message");

      expect(ok).toBe(false);
      expect(commit).not.toHaveBeenCalled();
      expect(store.commitConflictPaths).toEqual(["src/a.txt"]);
      expect(store.svnCommitInProgress).toBe(false);
    }
  );

  it("commits normally when no selected path is conflicted", async () => {
    const store = setupSvnStore();
    store.statusEntries = [entry({ path: "src/ok.txt", itemStatus: "modified" })];
    const commit = vi.spyOn(api, "svnCommitTask").mockResolvedValue("Committed");
    vi.spyOn(api, "loadWorkspace").mockResolvedValue(store.config);

    const ok = await store.commitFiles(["src/ok.txt"], "message");

    expect(ok).toBe(true);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(store.commitConflictPaths).toEqual([]);
  });

  it("preserves the Commit Draft, closes the commit dialog, switches to Working Copy view, and opens Resolve Conflicts focused on the first conflicted path", async () => {
    const store = setupSvnStore();
    store.activeTab = "log";
    store.showCommitModal = true;
    store.statusEntries = [
      entry({ path: "src/a.txt", itemStatus: "conflicted" }),
      entry({ path: "src/b.txt", itemStatus: "conflicted" }),
    ];
    store.saveCommitDraft({ message: "draft survives", unversioned: ["new.txt"] });
    const commit = vi.spyOn(api, "svnCommitTask").mockResolvedValue("Committed");

    const ok = await store.commitFiles(["src/a.txt", "src/b.txt"], "draft survives");
    expect(ok).toBe(false);
    expect(commit).not.toHaveBeenCalled();
    expect(store.commitConflictPaths).toEqual(["src/a.txt", "src/b.txt"]);

    const status = vi.spyOn(api, "svnStatus").mockResolvedValue([
      entry({ path: "src/a.txt", itemStatus: "conflicted" }),
      entry({ path: "src/b.txt", itemStatus: "conflicted" }),
    ]);
    const detail = vi
      .spyOn(api, "svnConflictDetail")
      .mockImplementation(async (_wc, relPath) => makeDetail(relPath));

    await store.resolveCommitConflicts();

    expect(commit).not.toHaveBeenCalled();
    expect(store.showCommitModal).toBe(false);
    expect(store.activeTab).toBe("changes");
    expect(store.showResolveConflictDialog).toBe(true);
    expect(store.resolveConflictPath).toBe("src/a.txt");
    expect(store.commitConflictPaths).toEqual([]);
    expect(status).toHaveBeenCalled();
    expect(detail).toHaveBeenCalledWith("/tmp/demo", "src/a.txt", "file:///tmp/repo", undefined);
    expect(readCommitDraft("wc-1")).toEqual({
      message: "draft survives",
      unversioned: ["new.txt"],
    });
  });

  it("clears the commit conflict warning when closing the commit dialog", async () => {
    const store = setupSvnStore();
    store.showCommitModal = true;
    store.statusEntries = [entry({ path: "src/a.txt", itemStatus: "conflicted" })];
    await store.commitFiles(["src/a.txt"], "message");
    expect(store.commitConflictPaths).toEqual(["src/a.txt"]);

    expect(store.closeCommitModal()).toBe(true);

    expect(store.commitConflictPaths).toEqual([]);
  });
});
