import { createPinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/tauri";
import { useWorkspaceStore } from "@/stores/workspace";
import type { StatusEntry } from "@/types/svn";

function setupStore() {
  const store = useWorkspaceStore(createPinia());
  store.config.workingCopies = [
    {
      kind: "svn",
      id: "wc-svn-1",
      name: "svn-one",
      path: "/tmp/svn-1",
      url: "file:///tmp/repo-svn",
      repoRoot: "file:///tmp/repo-svn",
      revision: 1,
    },
    {
      kind: "git",
      id: "wc-git",
      name: "git-one",
      path: "/tmp/git",
      url: "file:///tmp/repo-git",
      repoRoot: "file:///tmp/repo-git",
      revision: 1,
    },
  ];
  store.config.repositories = [
    { id: "repo-1", name: "bookmark", url: "file:///tmp/repo-svn" },
  ];
  return store;
}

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

function seedTransientFilterState(store: ReturnType<typeof setupStore>) {
  store.searchQuery = "needle";
  store.logSearch = "author";
  store.statusFilter = "conflicted";
  store.statusChangelistFilter = "review";
  store.statusViewMode = "tree";
}

describe("workspace filter isolation", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.spyOn(api, "watchWorkingCopy").mockResolvedValue(undefined);
    vi.spyOn(api, "svnStatus").mockResolvedValue([]);
    vi.spyOn(api, "svnInfo").mockRejectedValue(new Error("unused"));
    vi.spyOn(api, "svnList").mockResolvedValue([]);
    vi.spyOn(api, "getTranscript").mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("resets file search, log search, status filter, and changelist filter when switching Workspaces", async () => {
    const store = setupStore();
    seedTransientFilterState(store);

    await store.selectWorkingCopy("wc-git");

    expect(store.searchQuery).toBe("");
    expect(store.logSearch).toBe("");
    expect(store.statusFilter).toBe("changed");
    expect(store.statusChangelistFilter).toBeNull();
    expect(store.statusViewMode).toBe("tree");
  });

  it("resets the same shared filter state when switching to a repository bookmark", async () => {
    const store = setupStore();
    seedTransientFilterState(store);

    await store.selectRepository("repo-1");

    expect(store.searchQuery).toBe("");
    expect(store.logSearch).toBe("");
    expect(store.statusFilter).toBe("changed");
    expect(store.statusChangelistFilter).toBeNull();
    expect(store.statusViewMode).toBe("tree");
  });
});

describe("status empty state and clear filters", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("flags hidden raw entries as no matches and restores the full list when filters clear", () => {
    const store = setupStore();
    store.statusEntries = [
      entry({ path: "src/a.txt", itemStatus: "modified" }),
      entry({ path: "src/b.txt", itemStatus: "added" }),
    ];
    store.searchQuery = "a";
    store.statusFilter = "conflicted";
    store.statusChangelistFilter = "review";

    expect(store.filteredStatus).toHaveLength(0);
    expect(store.statusNoMatches).toBe(true);

    store.clearStatusFilters();

    expect(store.searchQuery).toBe("");
    expect(store.statusFilter).toBe("changed");
    expect(store.statusChangelistFilter).toBeNull();
    expect(store.filteredStatus.map((e) => e.path)).toEqual(["src/a.txt", "src/b.txt"]);
    expect(store.statusNoMatches).toBe(false);
  });

  it("keeps a clean workspace out of the no-matches state even when normal entries were loaded", () => {
    const store = setupStore();
    store.statusEntries = [entry({ path: "src/clean.txt", itemStatus: "normal" })];

    expect(store.filteredStatus).toHaveLength(0);
    expect(store.statusNoMatches).toBe(false);
  });
});
