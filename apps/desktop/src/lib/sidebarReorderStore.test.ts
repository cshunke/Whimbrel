import { createPinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/tauri";
import { useWorkspaceStore } from "@/stores/workspace";

function setupStore() {
  const store = useWorkspaceStore(createPinia());
  store.config.workingCopies = [
    {
      kind: "svn",
      id: "wc-1",
      name: "one",
      path: "/tmp/one",
      url: "file:///tmp/repo",
      repoRoot: "file:///tmp/repo",
      revision: 1,
      group: "G1",
    },
    {
      kind: "svn",
      id: "wc-2",
      name: "two",
      path: "/tmp/two",
      url: "file:///tmp/repo",
      repoRoot: "file:///tmp/repo",
      revision: 1,
      group: "G1",
    },
  ];
  store.config.repositories = [
    { id: "repo-1", name: "one", url: "file:///tmp/repo-1", group: null },
    { id: "repo-2", name: "two", url: "file:///tmp/repo-2", group: null },
  ];
  return store;
}

beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem: () => null });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("sidebar reorder store actions", () => {
  it("applies the reordered workspace config returned by the backend", async () => {
    const store = setupStore();
    const updated = {
      ...store.config,
      workingCopies: [...store.config.workingCopies].reverse(),
    };
    const spy = vi.spyOn(api, "reorderWorkingCopy").mockResolvedValue(updated);

    await store.reorderWorkingCopy("wc-1", "G2", "wc-2");

    expect(spy).toHaveBeenCalledWith("wc-1", "G2", "wc-2");
    expect(store.config.workingCopies.map((wc) => wc.id)).toEqual(["wc-2", "wc-1"]);
  });

  it("applies the reordered group config returned by the backend", async () => {
    const store = setupStore();
    store.config.wcGroups = ["G1", "G2"];
    const updated = { ...store.config, wcGroups: ["G2", "G1"] };
    const spy = vi.spyOn(api, "reorderGroup").mockResolvedValue(updated);

    await store.reorderGroup("wc", "G2", "G1");

    expect(spy).toHaveBeenCalledWith("wc", "G2", "G1");
    expect(store.config.wcGroups).toEqual(["G2", "G1"]);
  });

  it("applies the reordered repository config returned by the backend", async () => {
    const store = setupStore();
    const updated = {
      ...store.config,
      repositories: [...store.config.repositories].reverse(),
    };
    const spy = vi.spyOn(api, "reorderRepository").mockResolvedValue(updated);

    await store.reorderRepository("repo-1", null, "repo-2");

    expect(spy).toHaveBeenCalledWith("repo-1", null, "repo-2");
    expect(store.config.repositories.map((repo) => repo.id)).toEqual(["repo-2", "repo-1"]);
  });
});
