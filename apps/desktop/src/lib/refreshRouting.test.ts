import { createPinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/tauri";
import { useWorkspaceStore } from "@/stores/workspace";

function setupStore() {
  const store = useWorkspaceStore(createPinia());
  store.config.workingCopies = [
    {
      kind: "svn",
      id: "wc-svn",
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
      url: "",
      repoRoot: "",
      revision: 0,
    },
  ];
  return store;
}

describe("active view refresh routing", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.spyOn(api, "watchWorkingCopy").mockResolvedValue(undefined);
    vi.spyOn(api, "svnStatus").mockResolvedValue([]);
    vi.spyOn(api, "svnInfo").mockRejectedValue(new Error("unused"));
    vi.spyOn(api, "getTranscript").mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("bumps the shared Git refresh key for an active Git workspace without loading SVN status", async () => {
    const store = setupStore();
    store.activeWcId = "wc-git";
    const before = store.gitRefreshKey;
    const svnStatus = vi.spyOn(api, "svnStatus");

    await store.refreshActiveView();

    expect(store.gitRefreshKey).toBe(before + 1);
    expect(svnStatus).not.toHaveBeenCalled();
  });

  it("loads SVN status for the active SVN workspace without touching the Git refresh key", async () => {
    const store = setupStore();
    store.activeWcId = "wc-svn";
    const before = store.gitRefreshKey;

    await store.refreshActiveView();

    expect(store.gitRefreshKey).toBe(before);
    expect(api.svnStatus).toHaveBeenCalledWith("/tmp/svn-1", false, "file:///tmp/repo-svn", undefined);
  });

  it("refreshes SVN status without waiting for watcher registration", async () => {
    const store = setupStore();
    vi.mocked(api.watchWorkingCopy).mockReturnValue(new Promise<void>(() => {}));

    await store.selectWorkingCopy("wc-svn");

    expect(api.watchWorkingCopy).toHaveBeenCalledWith("/tmp/svn-1");
    expect(api.svnStatus).toHaveBeenCalledWith("/tmp/svn-1", false, "file:///tmp/repo-svn", undefined);
  });

  it("registers the watcher for the selected Git workspace", async () => {
    const store = setupStore();

    await store.selectWorkingCopy("wc-git");

    expect(api.watchWorkingCopy).toHaveBeenCalledWith("/tmp/git");
  });
});
