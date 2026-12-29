import { createPinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/tauri";
import { memoryStorage } from "@/lib/testStorage";
import { useWorkspaceStore } from "@/stores/workspace";

function setupStore() {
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

describe("SVN update to revision store flow", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.spyOn(api, "watchWorkingCopy").mockResolvedValue(undefined);
    vi.spyOn(api, "svnStatus").mockResolvedValue([]);
    vi.spyOn(api, "svnInfo").mockRejectedValue(new Error("unused"));
    vi.spyOn(api, "getTranscript").mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("sends the chosen revision and refreshes status, while one-click Update stays at HEAD", async () => {
    const store = setupStore();
    const update = vi.spyOn(api, "svnUpdateTask").mockResolvedValue("Updated");
    const status = vi.spyOn(api, "svnStatus");

    await expect(store.updateWcToRevision(7)).resolves.toBe(true);
    expect(update).toHaveBeenLastCalledWith(
      expect.any(String),
      "/tmp/demo",
      "file:///tmp/repo",
      undefined,
      7
    );
    expect(status).toHaveBeenCalled();

    await expect(store.updateWc()).resolves.toBe(true);
    expect(update).toHaveBeenLastCalledWith(
      expect.any(String),
      "/tmp/demo",
      "file:///tmp/repo",
      undefined,
      null
    );
  });

  it("locks the dialog while an update is in flight and releases after a failure", async () => {
    const store = setupStore();
    let rejectUpdate!: (reason: unknown) => void;
    vi.spyOn(api, "svnUpdateTask").mockReturnValue(
      new Promise<string>((_, reject) => {
        rejectUpdate = reject;
      })
    );

    store.openUpdateRevisionDialog();
    expect(store.showUpdateRevisionModal).toBe(true);

    const pending = store.updateWcToRevision(5);
    expect(store.updateInProgress).toBe(true);
    expect(store.closeUpdateRevisionDialog()).toBe(false);
    expect(store.showUpdateRevisionModal).toBe(true);

    rejectUpdate({ code: "CANCELLED", message: "stopped" });
    await expect(pending).resolves.toBe(false);

    expect(store.updateInProgress).toBe(false);
    expect(store.closeUpdateRevisionDialog()).toBe(true);
    expect(store.showUpdateRevisionModal).toBe(false);
  });
});
