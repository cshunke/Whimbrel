import { createPinia } from "pinia";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/tauri";
import { getAppLocale, setAppLocale, t } from "@/lib/i18n";
import { useWorkspaceStore } from "@/stores/workspace";
import CommitModal from "@/components/CommitModal.vue";
import BranchMergeModal from "@/components/BranchMergeModal.vue";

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

describe("in-flight SVN dialog guards", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.spyOn(api, "watchWorkingCopy").mockResolvedValue(undefined);
    vi.spyOn(api, "svnStatus").mockResolvedValue([]);
    vi.spyOn(api, "getTranscript").mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("locks the SVN commit dialog while a commit is in flight and releases on success", async () => {
    const store = setupSvnStore();
    store.showCommitModal = true;
    let finishCommit!: (output: string) => void;
    const commitGate = new Promise<string>((resolve) => {
      finishCommit = resolve;
    });
    const commitSpy = vi.spyOn(api, "svnCommitTask").mockReturnValue(commitGate);
    vi.spyOn(api, "loadWorkspace").mockResolvedValue(store.config);

    const commit = store.commitFiles(["a.txt"], "message");

    expect(store.svnCommitInProgress).toBe(true);
    expect(store.closeCommitModal()).toBe(false);
    expect(store.showCommitModal).toBe(true);
    expect(await store.commitFiles(["a.txt"], "message")).toBe(false);
    expect(commitSpy).toHaveBeenCalledTimes(1);

    finishCommit("Committed");
    await expect(commit).resolves.toBe(true);

    expect(store.svnCommitInProgress).toBe(false);
    expect(store.showCommitModal).toBe(false);
  });

  it("releases the commit lock on failure while keeping the dialog open", async () => {
    const store = setupSvnStore();
    store.showCommitModal = true;
    vi.spyOn(api, "svnCommitTask").mockRejectedValue(new Error("network down"));

    const ok = await store.commitFiles(["a.txt"], "message");

    expect(ok).toBe(false);
    expect(store.svnCommitInProgress).toBe(false);
    expect(store.showCommitModal).toBe(true);
    expect(store.closeCommitModal()).toBe(true);
    expect(store.showCommitModal).toBe(false);
  });

  it("releases the commit lock on cancellation while keeping the dialog open", async () => {
    const store = setupSvnStore();
    store.showCommitModal = true;
    vi.spyOn(api, "svnCommitTask").mockRejectedValue({ code: "CANCELLED", message: "stopped" });

    const ok = await store.commitFiles(["a.txt"], "message");

    expect(ok).toBe(false);
    expect(store.svnCommitInProgress).toBe(false);
    expect(store.showCommitModal).toBe(true);
  });

  it("keeps the commit lock while unversioned files are being added before commit", async () => {
    const store = setupSvnStore();
    store.showCommitModal = true;
    let finishAdd!: (output: string) => void;
    const addGate = new Promise<string>((resolve) => {
      finishAdd = resolve;
    });
    const addSpy = vi.spyOn(api, "svnAdd").mockReturnValue(addGate);
    const commitSpy = vi.spyOn(api, "svnCommitTask").mockResolvedValue("Committed");
    vi.spyOn(api, "loadWorkspace").mockResolvedValue(store.config);

    const commit = store.commitFiles(["new.txt"], "message", ["new.txt"]);

    expect(store.svnCommitInProgress).toBe(true);
    expect(store.closeCommitModal()).toBe(false);
    expect(store.showCommitModal).toBe(true);
    expect(await store.commitFiles(["new.txt"], "message", ["new.txt"])).toBe(false);

    finishAdd("A new.txt");
    await expect(commit).resolves.toBe(true);

    expect(addSpy).toHaveBeenCalledTimes(1);
    expect(commitSpy).toHaveBeenCalledTimes(1);
    expect(store.svnCommitInProgress).toBe(false);
  });

  it("locks the branch/merge dialog while an operation runs and releases on success", async () => {
    const store = setupSvnStore();
    store.showBranchModal = true;
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });

    const run = store.withBranchMergeLock(async () => {
      await gate;
      return "done";
    });

    expect(store.branchMergeInProgress).toBe(true);
    expect(store.closeBranchModal()).toBe(false);
    expect(store.showBranchModal).toBe(true);

    const secondAction = vi.fn();
    expect(await store.withBranchMergeLock(secondAction)).toBeUndefined();
    expect(secondAction).not.toHaveBeenCalled();

    finish();
    await expect(run).resolves.toBe("done");

    expect(store.branchMergeInProgress).toBe(false);
    expect(store.closeBranchModal()).toBe(true);
    expect(store.showBranchModal).toBe(false);
  });

  it("releases the branch/merge lock on failure and cancellation", async () => {
    const store = setupSvnStore();
    store.showBranchModal = true;

    await expect(
      store.withBranchMergeLock(async () => {
        throw new Error("merge failed");
      })
    ).rejects.toThrow("merge failed");
    expect(store.branchMergeInProgress).toBe(false);
    expect(store.closeBranchModal()).toBe(true);
    expect(store.showBranchModal).toBe(false);

    store.showBranchModal = true;
    await expect(
      store.withBranchMergeLock(async () => {
        throw { code: "CANCELLED", message: "stopped" };
      })
    ).rejects.toEqual({ code: "CANCELLED", message: "stopped" });
    expect(store.branchMergeInProgress).toBe(false);
    expect(store.closeBranchModal()).toBe(true);
  });

  it("keeps idle dialogs closable", () => {
    const store = setupSvnStore();
    store.showCommitModal = true;
    store.showBranchModal = true;

    expect(store.svnCommitInProgress).toBe(false);
    expect(store.branchMergeInProgress).toBe(false);
    expect(store.closeCommitModal()).toBe(true);
    expect(store.closeBranchModal()).toBe(true);
    expect(store.showCommitModal).toBe(false);
    expect(store.showBranchModal).toBe(false);
  });
});

describe("locked dialog UI state", () => {
  const previousLocale = getAppLocale();

  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    setAppLocale("en-US");
  });

  afterEach(() => {
    setAppLocale(previousLocale);
    vi.unstubAllGlobals();
  });

  function disabledAttrCount(html: string): number {
    return (html.match(/\sdisabled(?=[\s>])/g) ?? []).length;
  }

  it("renders running locked states with more disabled controls than idle dialogs", async () => {
    const pinia = createPinia();
    const store = useWorkspaceStore(pinia);
    store.showCommitModal = true;
    store.showBranchModal = true;

    const renderComponent = async (component: typeof CommitModal | typeof BranchMergeModal) => {
      const app = createSSRApp(component);
      app.use(pinia);
      return await renderToString(app);
    };

    const idleCommitHtml = await renderComponent(CommitModal);
    const idleBranchHtml = await renderComponent(BranchMergeModal);
    expect(idleCommitHtml).not.toContain(t("running"));
    expect(idleBranchHtml).not.toContain(t("running"));

    store.svnCommitInProgress = true;
    store.branchMergeInProgress = true;

    const lockedCommitHtml = await renderComponent(CommitModal);
    expect(lockedCommitHtml).toContain(t("running"));
    expect(disabledAttrCount(lockedCommitHtml)).toBeGreaterThan(disabledAttrCount(idleCommitHtml));

    const lockedBranchHtml = await renderComponent(BranchMergeModal);
    expect(lockedBranchHtml).toContain(t("running"));
    expect(disabledAttrCount(lockedBranchHtml)).toBeGreaterThan(disabledAttrCount(idleBranchHtml));
  });
});
