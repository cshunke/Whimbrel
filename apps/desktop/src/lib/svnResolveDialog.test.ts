import { createPinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/tauri";
import { setAppLocale } from "@/lib/i18n";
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

function side(content: string | null): ConflictSide {
  return content === null
    ? { available: false, content: null, reason: "missing", reasonCode: "missing" }
    : { available: true, content, reason: null, reasonCode: null };
}

function makeDetail(path: string, overrides: Partial<ConflictDetail> = {}): ConflictDetail {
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
    ...overrides,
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
    {
      kind: "svn",
      id: "wc-2",
      name: "other",
      path: "/tmp/other",
      url: "file:///tmp/repo",
      repoRoot: "file:///tmp/repo",
      revision: 2,
    },
    {
      kind: "git",
      id: "wc-git",
      name: "git",
      path: "/tmp/git",
      url: "file:///tmp/repo-git",
      repoRoot: "file:///tmp/repo-git",
      revision: 1,
    },
  ];
  store.activeWcId = "wc-1";
  return store;
}

const noopDiff = {
  path: "src/text.txt",
  unifiedDiff: "",
  isBinary: false,
  isImage: false,
  isUnchanged: true,
  plainContent: "",
};

beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem: () => null });
  vi.spyOn(api, "svnStatus").mockResolvedValue([]);
  vi.spyOn(api, "svnInfo").mockRejectedValue(new Error("unused"));
  vi.spyOn(api, "svnDiffFile").mockResolvedValue(noopDiff);
  vi.spyOn(api, "getTranscript").mockResolvedValue([]);
  vi.spyOn(api, "watchWorkingCopy").mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Resolve Conflicts dialog store contract", () => {
  it("opens with every conflicted entry in status order, ignores view filters, and selects the preferred path", async () => {
    const status = vi.spyOn(api, "svnStatus").mockResolvedValue([
      entry({ path: "src/text.txt", itemStatus: "conflicted" }),
      entry({
        path: "src/props.txt",
        itemStatus: "normal",
        propsStatus: "conflicted",
        changelist: "other",
      }),
      entry({ path: "src/tree.txt", itemStatus: "normal", treeConflicted: true }),
      entry({ path: "src/mod.txt", itemStatus: "modified" }),
    ]);
    const detail = vi
      .spyOn(api, "svnConflictDetail")
      .mockImplementation(async (_wc, relPath) => makeDetail(relPath));
    const store = setupSvnStore();
    store.searchQuery = "needle";
    store.statusFilter = "unversioned";
    store.statusChangelistFilter = "mine";

    await store.openResolveConflicts("src/props.txt");

    expect(status).toHaveBeenCalled();
    expect(store.showResolveConflictDialog).toBe(true);
    expect(store.resolveConflictEntries.map((e) => e.path)).toEqual([
      "src/text.txt",
      "src/props.txt",
      "src/tree.txt",
    ]);
    expect(store.resolveConflictPath).toBe("src/props.txt");
    expect(detail).toHaveBeenCalledWith(
      "/tmp/demo",
      "src/props.txt",
      "file:///tmp/repo",
      undefined
    );
    expect(store.resolveConflictDetail?.path).toBe("src/props.txt");
    expect(store.resolveConflictDetailLoading).toBe(false);
    expect(store.resolveConflictDetailError).toBeNull();
  });

  it("falls back to the first unresolved conflict when no preferred conflicted path is available", async () => {
    vi.spyOn(api, "svnStatus").mockResolvedValue([
      entry({ path: "src/a.txt", itemStatus: "conflicted" }),
      entry({ path: "src/b.txt", itemStatus: "conflicted" }),
    ]);
    const detail = vi
      .spyOn(api, "svnConflictDetail")
      .mockImplementation(async (_wc, relPath) => makeDetail(relPath));
    const store = setupSvnStore();

    await store.openResolveConflicts("src/modified-only.txt");

    expect(store.resolveConflictPath).toBe("src/a.txt");
    expect(detail).toHaveBeenCalledTimes(1);
    expect(detail).toHaveBeenCalledWith("/tmp/demo", "src/a.txt", "file:///tmp/repo", undefined);
  });

  it("exposes loading and success states while conflict detail loads", async () => {
    vi.spyOn(api, "svnStatus").mockResolvedValue([
      entry({ path: "src/text.txt", itemStatus: "conflicted" }),
    ]);
    let resolveDetail!: (detail: ConflictDetail) => void;
    const detail = vi.spyOn(api, "svnConflictDetail").mockReturnValue(
      new Promise<ConflictDetail>((resolve) => {
        resolveDetail = resolve;
      })
    );
    const store = setupSvnStore();

    const opening = store.openResolveConflicts();
    await vi.waitFor(() => expect(detail).toHaveBeenCalled());
    expect(store.resolveConflictPath).toBe("src/text.txt");
    expect(store.resolveConflictDetailLoading).toBe(true);
    expect(store.resolveConflictDetail).toBeNull();

    resolveDetail(makeDetail("src/text.txt"));
    await opening;

    expect(store.resolveConflictDetailLoading).toBe(false);
    expect(store.resolveConflictDetail?.path).toBe("src/text.txt");
  });

  it("keeps the selection and exposes an inline error when detail fails", async () => {
    vi.spyOn(api, "svnStatus").mockResolvedValue([
      entry({ path: "src/text.txt", itemStatus: "conflicted" }),
    ]);
    vi.spyOn(api, "svnConflictDetail").mockRejectedValue({
      code: "COMMAND_FAILED",
      message: "detail broke",
    });
    const store = setupSvnStore();

    await store.openResolveConflicts();

    expect(store.showResolveConflictDialog).toBe(true);
    expect(store.resolveConflictPath).toBe("src/text.txt");
    expect(store.resolveConflictDetail).toBeNull();
    expect(store.resolveConflictDetailLoading).toBe(false);
    expect(store.resolveConflictDetailError).toContain("detail broke");
  });

  it("closes without calling resolve and clears dialog state", async () => {
    vi.spyOn(api, "svnStatus").mockResolvedValue([
      entry({ path: "src/text.txt", itemStatus: "conflicted" }),
    ]);
    vi.spyOn(api, "svnConflictDetail").mockImplementation(async (_wc, relPath) =>
      makeDetail(relPath)
    );
    const resolve = vi.spyOn(api, "svnResolve").mockResolvedValue("Resolved");
    const store = setupSvnStore();
    await store.openResolveConflicts();
    store.resolveConflictComparison = "working";

    store.closeResolveConflicts();

    expect(store.showResolveConflictDialog).toBe(false);
    expect(store.resolveConflictPath).toBeNull();
    expect(store.resolveConflictDetail).toBeNull();
    expect(store.resolveConflictDetailError).toBeNull();
    expect(store.resolveConflictDetailLoading).toBe(false);
    expect(store.resolveConflictComparison).toBe("mine-vs-theirs");
    expect(resolve).not.toHaveBeenCalled();
  });

  it("closes the dialog when switching Workspace or selecting a repository", async () => {
    vi.spyOn(api, "svnStatus").mockResolvedValue([
      entry({ path: "src/text.txt", itemStatus: "conflicted" }),
    ]);
    vi.spyOn(api, "svnConflictDetail").mockImplementation(async (_wc, relPath) =>
      makeDetail(relPath)
    );
    const store = setupSvnStore();
    store.config.repositories = [
      { id: "repo-1", name: "bookmark", url: "file:///tmp/repo" },
    ];
    vi.spyOn(api, "svnList").mockResolvedValue([]);

    await store.openResolveConflicts();
    await store.selectWorkingCopy("wc-2");
    expect(store.showResolveConflictDialog).toBe(false);
    expect(store.resolveConflictPath).toBeNull();

    await store.openResolveConflicts();
    expect(store.showResolveConflictDialog).toBe(true);
    await store.selectRepository("repo-1");
    expect(store.showResolveConflictDialog).toBe(false);
    expect(store.resolveConflictDetail).toBeNull();
  });

  it("does not open for Git workspaces", async () => {
    const detail = vi.spyOn(api, "svnConflictDetail");
    const store = setupSvnStore();
    store.activeWcId = "wc-git";

    await store.openResolveConflicts();

    expect(store.showResolveConflictDialog).toBe(false);
    expect(detail).not.toHaveBeenCalled();
  });
});

function textEntry(path: string): StatusEntry {
  return entry({ path, itemStatus: "conflicted" });
}

describe("Resolve Conflicts dialog resolution actions", () => {
  const overwritingModes = [
    "mine-full",
    "theirs-full",
    "base",
    "mine-conflict",
    "theirs-conflict",
  ] as const;
  const copyChecks: Record<(typeof overwritingModes)[number], RegExp> = {
    "mine-full": /pre-conflict|mine/i,
    "theirs-full": /remote|theirs/i,
    base: /ancestor|base/i,
    "mine-conflict": /conflict blocks/i,
    "theirs-conflict": /conflict blocks/i,
  };

  beforeEach(() => {
    setAppLocale("en-US");
  });

  it.each(overwritingModes)(
    "confirms with danger and mode-specific copy before %s, resolves only the selected path, and advances",
    async (mode) => {
      const status = vi
        .spyOn(api, "svnStatus")
        .mockResolvedValueOnce([textEntry("src/a.txt"), textEntry("src/b.txt")])
        .mockResolvedValue([textEntry("src/b.txt")]);
      vi.spyOn(api, "svnConflictDetail").mockImplementation(async (_wc, relPath) =>
        makeDetail(relPath)
      );
      const resolve = vi.spyOn(api, "svnResolve").mockResolvedValue("Resolved");
      const store = setupSvnStore();

      await store.openResolveConflicts();
      expect(store.resolveConflictDetail?.path).toBe("src/a.txt");

      await store.resolveConflictWithMode(mode);
      expect(resolve).not.toHaveBeenCalled();
      const dialog = store.confirmDialog;
      expect(dialog).not.toBeNull();
      expect(dialog?.danger).toBe(true);
      expect(dialog?.description).toContain("src/a.txt");
      expect(dialog?.title).toMatch(copyChecks[mode]);

      // Cancelling leaves the file and dialog state untouched.
      store.confirmDialog = null;
      expect(resolve).not.toHaveBeenCalled();
      expect(store.resolveConflictPath).toBe("src/a.txt");
      expect(store.resolveConflictDetail?.path).toBe("src/a.txt");

      await store.resolveConflictWithMode(mode);
      const confirmed = store.confirmDialog!;
      store.confirmDialog = null;
      await confirmed.onConfirm();
      expect(resolve).toHaveBeenCalledTimes(1);
      expect(resolve).toHaveBeenCalledWith("/tmp/demo", ["src/a.txt"], mode);
      expect(status.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(store.resolveConflictPath).toBe("src/b.txt");
      expect(store.resolveConflictDetail?.path).toBe("src/b.txt");
    }
  );

  it("warns through the existing marker confirmation before working resolve", async () => {
    vi.spyOn(api, "svnStatus")
      .mockResolvedValueOnce([textEntry("src/a.txt")])
      .mockResolvedValue([]);
    vi.spyOn(api, "svnConflictDetail").mockImplementation(async (_wc, relPath) =>
      makeDetail(relPath)
    );
    const hygiene = vi.spyOn(api, "checkCommitHygiene").mockResolvedValue([
      { path: "src/a.txt", rule: "conflict-marker", line: 7, detail: null },
    ]);
    const resolve = vi.spyOn(api, "svnResolve").mockResolvedValue("Resolved");
    const store = setupSvnStore();
    await store.openResolveConflicts();

    await store.resolveConflictWithMode("working");
    expect(hygiene).toHaveBeenCalledWith("/tmp/demo", ["src/a.txt"]);
    expect(resolve).not.toHaveBeenCalled();
    const dialog = store.confirmDialog;
    expect(dialog?.danger).toBe(true);
    expect(dialog?.description).toContain("src/a.txt:7");

    store.confirmDialog = null;
    await store.resolveConflictWithMode("working");
    const confirmed = store.confirmDialog!;
    store.confirmDialog = null;
    await confirmed.onConfirm();
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith("/tmp/demo", ["src/a.txt"], "working");
  });

  it("resolves working directly without markers and shows the all-resolved state after the last conflict", async () => {
    vi.spyOn(api, "svnStatus")
      .mockResolvedValueOnce([textEntry("src/a.txt")])
      .mockResolvedValue([]);
    vi.spyOn(api, "svnConflictDetail").mockImplementation(async (_wc, relPath) =>
      makeDetail(relPath)
    );
    const hygiene = vi.spyOn(api, "checkCommitHygiene").mockResolvedValue([]);
    const resolve = vi.spyOn(api, "svnResolve").mockResolvedValue("Resolved");
    const store = setupSvnStore();
    await store.openResolveConflicts();

    await store.resolveConflictWithMode("working");

    expect(hygiene).toHaveBeenCalledWith("/tmp/demo", ["src/a.txt"]);
    expect(store.confirmDialog).toBeNull();
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith("/tmp/demo", ["src/a.txt"], "working");
    expect(store.resolveConflictEntries).toEqual([]);
    expect(store.resolveConflictPath).toBeNull();
    expect(store.resolveConflictDetail).toBeNull();
    expect(store.resolveConflictDetailLoading).toBe(false);
    expect(store.showResolveConflictDialog).toBe(true);
  });

  it("keeps the selection and exposes the error inline when resolve fails", async () => {
    vi.spyOn(api, "svnStatus").mockResolvedValue([textEntry("src/a.txt")]);
    vi.spyOn(api, "svnConflictDetail").mockImplementation(async (_wc, relPath) =>
      makeDetail(relPath)
    );
    vi.spyOn(api, "svnResolve").mockRejectedValue({
      code: "COMMAND_FAILED",
      message: "resolve failed",
    });
    const store = setupSvnStore();
    await store.openResolveConflicts();

    await store.resolveConflictWithMode("base");
    const confirmed = store.confirmDialog!;
    store.confirmDialog = null;
    await confirmed.onConfirm();

    expect(store.resolveConflictDetailError).toContain("resolve failed");
    expect(store.resolveConflictPath).toBe("src/a.txt");
    expect(store.resolveConflictDetail?.path).toBe("src/a.txt");
    expect(store.resolveConflictResolving).toBe(false);
    expect(store.showResolveConflictDialog).toBe(true);
  });
});

describe("Resolve Conflicts dialog non-text conflicts", () => {
  beforeEach(() => {
    setAppLocale("en-US");
  });

  it("gates non-text conflicts to whole-path modes and resolves them with danger confirmation", async () => {
    const propertyEntry = entry({
      path: "p.txt",
      itemStatus: "normal",
      propsStatus: "conflicted",
    });
    const status = vi
      .spyOn(api, "svnStatus")
      .mockResolvedValueOnce([propertyEntry])
      .mockResolvedValue([]);
    vi.spyOn(api, "svnConflictDetail").mockResolvedValue(
      makeDetail("p.txt", {
        isTextConflict: false,
        isPropertyConflict: true,
        mine: side(null),
        base: side(null),
        theirs: side(null),
        working: side("x\n"),
        propertyDescription: "testprop: mine vs theirs",
      })
    );
    const resolve = vi.spyOn(api, "svnResolve").mockResolvedValue("Resolved");
    const store = setupSvnStore();
    await store.openResolveConflicts();
    expect(store.resolveConflictDetail?.path).toBe("p.txt");

    for (const mode of ["base", "mine-conflict", "theirs-conflict"] as const) {
      await store.resolveConflictWithMode(mode);
      expect(store.confirmDialog).toBeNull();
      expect(resolve).not.toHaveBeenCalled();
      expect(store.resolveConflictDetailError).toBeTruthy();
    }

    await store.resolveConflictWithMode("mine-full");
    expect(store.confirmDialog?.danger).toBe(true);
    const dialog = store.confirmDialog!;
    store.confirmDialog = null;
    await dialog.onConfirm();

    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith("/tmp/demo", ["p.txt"], "mine-full");
    expect(store.resolveConflictDetailError).toBeNull();
    expect(status.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(store.resolveConflictEntries).toEqual([]);
    expect(store.resolveConflictPath).toBeNull();
    expect(store.showResolveConflictDialog).toBe(true);
  });
});

describe("Manual merge draft apply", () => {
  beforeEach(() => {
    setAppLocale("en-US");
  });

  it("requires danger confirmation before applying, resolves the selected path, and advances to the next conflict", async () => {
    const status = vi
      .spyOn(api, "svnStatus")
      .mockResolvedValueOnce([textEntry("src/a.txt"), textEntry("src/b.txt")])
      .mockResolvedValue([textEntry("src/b.txt")]);
    vi.spyOn(api, "svnConflictDetail").mockImplementation(async (_wc, relPath) =>
      makeDetail(relPath)
    );
    const apply = vi.spyOn(api, "svnApplyConflictMerge").mockResolvedValue(undefined);
    const store = setupSvnStore();
    await store.openResolveConflicts();
    expect(store.resolveConflictDetail?.path).toBe("src/a.txt");

    await store.applyManualConflictMerge("resolved content\n");
    expect(apply).not.toHaveBeenCalled();
    const dialog = store.confirmDialog;
    expect(dialog).not.toBeNull();
    expect(dialog?.danger).toBe(true);
    expect(dialog?.description).toContain("src/a.txt");
    expect(dialog?.title).toContain("Manual");

    // Cancelling leaves the file and selection untouched.
    store.confirmDialog = null;
    expect(apply).not.toHaveBeenCalled();
    expect(store.resolveConflictPath).toBe("src/a.txt");

    await store.applyManualConflictMerge("resolved content\n");
    const confirmed = store.confirmDialog!;
    store.confirmDialog = null;
    await confirmed.onConfirm();

    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith("/tmp/demo", "src/a.txt", "resolved content\n");
    expect(status.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(store.resolveConflictPath).toBe("src/b.txt");
    expect(store.resolveConflictDetail?.path).toBe("src/b.txt");
  });

  it("reaches the all-resolved empty state after applying the last manual draft", async () => {
    vi.spyOn(api, "svnStatus")
      .mockResolvedValueOnce([textEntry("src/a.txt")])
      .mockResolvedValue([]);
    vi.spyOn(api, "svnConflictDetail").mockImplementation(async (_wc, relPath) =>
      makeDetail(relPath)
    );
    const apply = vi.spyOn(api, "svnApplyConflictMerge").mockResolvedValue(undefined);
    const store = setupSvnStore();
    await store.openResolveConflicts();

    await store.applyManualConflictMerge("done\n");
    const dialog = store.confirmDialog!;
    store.confirmDialog = null;
    await dialog.onConfirm();

    expect(apply).toHaveBeenCalledWith("/tmp/demo", "src/a.txt", "done\n");
    expect(store.resolveConflictEntries).toEqual([]);
    expect(store.resolveConflictPath).toBeNull();
    expect(store.resolveConflictDetail).toBeNull();
    expect(store.showResolveConflictDialog).toBe(true);
  });

  it("keeps the selection and exposes the error inline when applying fails", async () => {
    vi.spyOn(api, "svnStatus").mockResolvedValue([textEntry("src/a.txt")]);
    vi.spyOn(api, "svnConflictDetail").mockImplementation(async (_wc, relPath) =>
      makeDetail(relPath)
    );
    vi.spyOn(api, "svnApplyConflictMerge").mockRejectedValue({
      code: "COMMAND_FAILED",
      message: "apply failed",
    });
    const store = setupSvnStore();
    await store.openResolveConflicts();

    await store.applyManualConflictMerge("broken\n");
    const dialog = store.confirmDialog!;
    store.confirmDialog = null;
    await dialog.onConfirm();

    expect(store.resolveConflictDetailError).toContain("apply failed");
    expect(store.resolveConflictPath).toBe("src/a.txt");
    expect(store.resolveConflictDetail?.path).toBe("src/a.txt");
    expect(store.resolveConflictResolving).toBe(false);
    expect(store.showResolveConflictDialog).toBe(true);
  });

  it("ignores late apply results after the dialog is closed", async () => {
    const status = vi.spyOn(api, "svnStatus").mockResolvedValue([textEntry("src/a.txt")]);
    vi.spyOn(api, "svnConflictDetail").mockImplementation(async (_wc, relPath) =>
      makeDetail(relPath)
    );
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    vi.spyOn(api, "svnApplyConflictMerge").mockReturnValue(gate);
    const store = setupSvnStore();
    await store.openResolveConflicts();
    const callsAfterOpen = status.mock.calls.length;

    await store.applyManualConflictMerge("draft\n");
    const dialog = store.confirmDialog!;
    store.confirmDialog = null;
    const pending = dialog.onConfirm();
    expect(store.resolveConflictResolving).toBe(true);

    store.closeResolveConflicts();
    finish();
    await pending;

    expect(store.showResolveConflictDialog).toBe(false);
    expect(store.resolveConflictPath).toBeNull();
    expect(store.resolveConflictResolving).toBe(false);
    expect(status.mock.calls.length).toBe(callsAfterOpen);
  });
});
