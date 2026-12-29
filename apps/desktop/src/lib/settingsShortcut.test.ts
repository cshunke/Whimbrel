import { createPinia } from "pinia";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useWorkspaceStore } from "@/stores/workspace";

beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem: () => null });
});

afterEach(() => vi.unstubAllGlobals());

it.each(["showGitCommitModal", "showCommitModal"] as const)(
  "keeps settings closed while %s owns keyboard focus",
  (modal) => {
    const store = useWorkspaceStore(createPinia());
    store[modal] = true;
    store.toggleSettings();
    expect(store.showSettingsModal).toBe(false);
    expect(store[modal]).toBe(true);
  }
);

it("opens and closes settings when no other modal is active", () => {
  const store = useWorkspaceStore(createPinia());
  store.toggleSettings();
  expect(store.showSettingsModal).toBe(true);
  store.toggleSettings();
  expect(store.showSettingsModal).toBe(false);
});
