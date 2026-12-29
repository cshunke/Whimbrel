import { createPinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/tauri";
import { git } from "@/lib/git";
import { useWorkspaceStore } from "@/stores/workspace";

function setupStore() {
  const store = useWorkspaceStore(createPinia());
  vi.spyOn(api, "loadWorkspace").mockResolvedValue(store.config);
  vi.spyOn(api, "svnVersion").mockResolvedValue("svn 1.14");
  vi.spyOn(api, "getSvnBinaryPath").mockResolvedValue("");
  vi.spyOn(api, "getConfigPath").mockResolvedValue("/tmp/workspace.json");
  vi.spyOn(api, "getTranscript").mockResolvedValue([]);
  vi.spyOn(api, "setAppIcon").mockResolvedValue(undefined);
  vi.spyOn(api, "saveAiApiKey").mockResolvedValue(undefined);
  vi.spyOn(git, "version").mockResolvedValue("git 2.43");
  vi.spyOn(git, "binaryPath").mockResolvedValue("");
  return store;
}

describe("AI key credential state", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
    vi.stubGlobal("document", {
      documentElement: {
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        style: { setProperty() {} },
      },
    });
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("does not read the credential store during startup", async () => {
    const hasKey = vi.spyOn(api, "hasAiApiKey").mockResolvedValue(true);
    const store = setupStore();

    await store.init();

    expect(hasKey).not.toHaveBeenCalled();
    expect(store.hasAiKey).toBe(false);
  });

  it("reads the credential store when the AI settings tab asks", async () => {
    const hasKey = vi.spyOn(api, "hasAiApiKey").mockResolvedValue(true);
    const store = setupStore();

    await store.refreshAiKeyState();

    expect(hasKey).toHaveBeenCalledTimes(1);
    expect(store.hasAiKey).toBe(true);
  });

  it("updates hasAiKey after saving without reading the keychain back", async () => {
    const hasKey = vi.spyOn(api, "hasAiApiKey").mockResolvedValue(false);
    const store = setupStore();

    await store.saveAiKey("sk-test");

    expect(store.hasAiKey).toBe(true);
    expect(hasKey).not.toHaveBeenCalled();
  });
});
