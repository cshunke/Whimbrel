import { createPinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/tauri";
import { readCommitDraft } from "@/lib/commitDraft";
import { useWorkspaceStore } from "@/stores/workspace";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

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
  store.activeWcId = "wc-svn-1";
  return store;
}

let storage: ReturnType<typeof memoryStorage>;

describe("Commit Draft store integration", () => {
  beforeEach(() => {
    storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    vi.useFakeTimers();
    vi.spyOn(api, "watchWorkingCopy").mockResolvedValue(undefined);
    vi.spyOn(api, "svnStatus").mockResolvedValue([]);
    vi.spyOn(api, "getTranscript").mockResolvedValue([]);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("debounces saves and flushes them when loading", () => {
    const store = setupStore();

    store.saveCommitDraft({ message: "deploy notes", unversioned: ["new.txt"] });
    expect(storage.length).toBe(0);

    expect(store.loadCommitDraft()).toEqual({ message: "deploy notes", unversioned: ["new.txt"] });
    expect(storage.length).toBe(1);

    store.saveCommitDraft({ message: "deploy notes v2" });
    vi.runAllTimers();
    expect(store.loadCommitDraft().message).toBe("deploy notes v2");
  });

  it("isolates drafts between Workspaces", () => {
    const store = setupStore();

    store.saveCommitDraft({ message: "svn draft", unversioned: ["u.txt"] });
    store.flushCommitDraftSave();

    store.activeWcId = "wc-git";
    expect(store.loadCommitDraft()).toEqual({ message: "", unversioned: [] });

    store.saveCommitDraft({ message: "git draft" });
    store.flushCommitDraftSave();

    store.activeWcId = "wc-svn-1";
    expect(store.loadCommitDraft()).toEqual({ message: "svn draft", unversioned: ["u.txt"] });
  });

  it("gives one-shot assistant drafts precedence and consumes them", () => {
    const store = setupStore();
    store.saveCommitDraft({ message: "stored svn", unversioned: ["stored.txt"] });
    store.flushCommitDraftSave();

    store.commitDraftMessage = "AI message";
    store.commitDraftUnversioned = ["ai.txt"];
    expect(store.consumeCommitDraft()).toEqual({ message: "AI message", unversioned: ["ai.txt"] });
    expect(store.commitDraftMessage).toBeNull();
    expect(store.commitDraftUnversioned).toBeNull();

    expect(store.consumeCommitDraft()).toEqual({
      message: "stored svn",
      unversioned: ["stored.txt"],
    });
  });

  it("merges per-field one-shot SVN drafts with the stored draft", () => {
    const store = setupStore();
    store.saveCommitDraft({ message: "stored svn", unversioned: ["stored.txt"] });
    store.flushCommitDraftSave();

    store.commitDraftUnversioned = [];
    expect(store.consumeCommitDraft()).toEqual({ message: "stored svn", unversioned: [] });
    expect(store.commitDraftUnversioned).toBeNull();
  });

  it("gives one-shot Git drafts precedence and consumes them", () => {
    const store = setupStore();
    store.activeWcId = "wc-git";
    store.saveCommitDraft({ message: "stored git" });
    store.flushCommitDraftSave();

    store.gitCommitDraftMessage = "AI git message";
    expect(store.consumeCommitDraft()).toEqual({ message: "AI git message", unversioned: [] });
    expect(store.gitCommitDraftMessage).toBeNull();
    expect(store.consumeCommitDraft()).toEqual({ message: "stored git", unversioned: [] });
  });

  it("clears only the active Workspace draft and cancels pending saves", () => {
    const store = setupStore();
    store.saveCommitDraft({ message: "svn draft", unversioned: ["u.txt"] });
    store.flushCommitDraftSave();

    store.activeWcId = "wc-git";
    store.saveCommitDraft({ message: "git draft" });
    store.flushCommitDraftSave();

    store.activeWcId = "wc-svn-1";
    store.saveCommitDraft({ message: "pending edit" });
    store.clearCommitDraft();
    vi.runAllTimers();

    expect(store.loadCommitDraft()).toEqual({ message: "", unversioned: [] });
    store.activeWcId = "wc-git";
    expect(store.loadCommitDraft()).toEqual({ message: "git draft", unversioned: [] });
  });

  it("clears the stored draft when a Workspace is removed", async () => {
    const store = setupStore();
    store.saveCommitDraft({ message: "svn draft", unversioned: ["u.txt"] });
    store.flushCommitDraftSave();

    const gitWc = store.config.workingCopies[1];
    const removeSpy = vi
      .spyOn(api, "removeWorkingCopy")
      .mockResolvedValue({ ...store.config, workingCopies: [gitWc] });
    store.activeWcId = "wc-git";

    await store.removeWorkingCopy("wc-svn-1");

    expect(removeSpy).toHaveBeenCalledWith("wc-svn-1");
    expect(readCommitDraft("wc-svn-1")).toEqual({ message: "", unversioned: [] });
  });

  it("clears the Commit Draft after a successful SVN commit", async () => {
    const store = setupStore();
    store.saveCommitDraft({ message: "svn draft", unversioned: ["u.txt"] });
    store.flushCommitDraftSave();
    vi.spyOn(api, "svnCommitTask").mockResolvedValue("Committed");
    vi.spyOn(api, "loadWorkspace").mockResolvedValue(store.config);

    const ok = await store.commitFiles(["a.txt"], "svn draft");

    expect(ok).toBe(true);
    expect(readCommitDraft("wc-svn-1")).toEqual({ message: "", unversioned: [] });
  });

  it("keeps the Commit Draft after a failed SVN commit", async () => {
    const store = setupStore();
    store.saveCommitDraft({ message: "svn draft", unversioned: ["u.txt"] });
    store.flushCommitDraftSave();
    vi.spyOn(api, "svnCommitTask").mockRejectedValue(new Error("network down"));

    const ok = await store.commitFiles(["a.txt"], "svn draft");

    expect(ok).toBe(false);
    expect(readCommitDraft("wc-svn-1")).toEqual({
      message: "svn draft",
      unversioned: ["u.txt"],
    });
  });
});
