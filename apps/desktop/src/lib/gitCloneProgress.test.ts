import { describe, expect, it } from "vitest";
import { appendCloneProgress, parseClonePercent } from "./gitCloneProgress";

describe("git clone progress", () => {
  it("parses percentages from progress lines", () => {
    expect(parseClonePercent("Receiving objects:  42% (123/456), 1.2 MiB | 500 KiB/s")).toBe(42);
    expect(parseClonePercent("Resolving deltas: 100% (10/10), done.")).toBe(100);
    expect(parseClonePercent("Cloning into 'repo'...")).toBeNull();
    expect(parseClonePercent("progress 101%")).toBeNull();
  });

  it("appends unique lines, keeps the latest percent, and caps stored lines", () => {
    let state = { active: true, percent: null as number | null, lines: [] as string[] };
    state = appendCloneProgress(state, "Cloning into 'repo'...");
    expect(state.percent).toBeNull();
    expect(state.lines).toEqual(["Cloning into 'repo'..."]);

    state = appendCloneProgress(state, "Cloning into 'repo'...");
    expect(state.lines).toHaveLength(1);

    state = appendCloneProgress(state, "Receiving objects:  37% (37/100)");
    expect(state.percent).toBe(37);
    state = appendCloneProgress(state, "Receiving objects:  64% (64/100)");
    expect(state.percent).toBe(64);
    state = appendCloneProgress(state, "Resolving deltas: 100% (2/2), done.");
    expect(state.percent).toBe(100);

    for (let i = 0; i < 400; i++) {
      state = appendCloneProgress(state, `line ${i}`);
    }
    expect(state.lines).toHaveLength(300);
    expect(state.lines[state.lines.length - 1]).toBe("line 399");

    expect(appendCloneProgress(state, "   ")).toBe(state);
  });
});

import { createPinia } from "pinia";
import { afterEach, vi } from "vitest";
import { api } from "@/lib/tauri";
import { useWorkspaceStore } from "@/stores/workspace";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("tracks clone progress and cancels the active clone task from the store", async () => {
  vi.stubGlobal("localStorage", { getItem: () => null });
  let rejectClone!: (error: unknown) => void;
  const add = vi.spyOn(api, "addWorkingCopy").mockReturnValue(
    new Promise((_, reject) => {
      rejectClone = reject;
    })
  );
  const cancel = vi.spyOn(api, "cancelTask").mockResolvedValue(true);
  const store = useWorkspaceStore(createPinia());

  const pending = store.addWorkingCopy(
    "/dest",
    undefined,
    undefined,
    "https://example.com/repo.git"
  );
  expect(store.gitCloning).toBe(true);
  expect(store.gitCloneProgress.active).toBe(true);
  const taskId = add.mock.calls[0][4];
  expect(typeof taskId).toBe("string");

  store.applyCloneProgress("Receiving objects:  42% (42/100)");
  expect(store.gitCloneProgress.percent).toBe(42);

  await store.cancelGitClone();
  expect(store.gitCloneCancelling).toBe(true);
  expect(cancel).toHaveBeenCalledWith(taskId);

  rejectClone({ code: "CANCELLED", message: "cancelled" });
  await pending;
  expect(store.gitCloning).toBe(false);
  expect(store.gitCloneProgress.active).toBe(false);
  expect(store.gitCloneCancelling).toBe(false);
  expect(store.gitCloneProgress.percent).toBe(42);
});
