import { createPinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/tauri";
import { git } from "@/lib/git";
import { t } from "@/lib/i18n";
import { useWorkspaceStore } from "@/stores/workspace";

describe("Git HTTPS authentication flow", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.spyOn(api, "getTranscript").mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("opens the auth modal for GIT_AUTH_REQUIRED and retries after saving credentials", async () => {
    const save = vi.spyOn(git, "saveCredentials").mockResolvedValue(undefined);
    const retry = vi.fn().mockResolvedValue(undefined);
    const store = useWorkspaceStore(createPinia());

    store.handleError(
      {
        code: "GIT_AUTH_REQUIRED",
        url: "https://git.example.com",
        message: "fatal: could not read Username",
      },
      undefined,
      retry
    );

    expect(store.authPrompt).toMatchObject({
      vcs: "git",
      repoKey: "https://git.example.com",
      message: t("gitAuthRequiredHint"),
    });

    await store.saveAuth("alice", "token-123");

    expect(save).toHaveBeenCalledWith("https://git.example.com", "alice", "token-123");
    expect(retry).toHaveBeenCalledWith("alice");
    expect(store.authPrompt).toBeNull();
  });

  it("keeps the Git retry when the retried operation asks for credentials again", async () => {
    vi.spyOn(git, "saveCredentials").mockResolvedValue(undefined);
    const retry = vi.fn().mockRejectedValue({
      code: "GIT_AUTH_REQUIRED",
      url: "https://git.example.com",
      message: "Authentication failed",
    });
    const store = useWorkspaceStore(createPinia());
    store.handleError(
      { code: "GIT_AUTH_REQUIRED", url: "https://git.example.com", message: "denied" },
      undefined,
      retry
    );

    await store.saveAuth("alice", "bad-token");

    expect(retry).toHaveBeenCalledTimes(1);
    expect(store.authPrompt).toMatchObject({
      vcs: "git",
      repoKey: "https://git.example.com",
      message: t("gitAuthFailedHint"),
    });
    expect(store.authPrompt?.retry).toBe(retry);
  });

  it("keeps SVN auth prompts on the SVN save path", async () => {
    const store = useWorkspaceStore(createPinia());
    const config = JSON.parse(JSON.stringify(store.config));
    const save = vi.spyOn(api, "saveCredentials").mockResolvedValue(config);

    store.handleError(
      { code: "AUTH_REQUIRED", url: "https://svn.example.com/repo", message: "401" },
      undefined
    );

    expect(store.authPrompt).toMatchObject({
      vcs: "svn",
      repoKey: "https://svn.example.com/repo",
      message: "401",
    });

    await store.saveAuth("bob", "pw");

    expect(save).toHaveBeenCalledWith({
      repoKey: "https://svn.example.com/repo",
      username: "bob",
      password: "pw",
      workingCopyId: null,
      repoId: null,
    });
  });
});

describe("Git OAuth sign-in completion", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.spyOn(api, "getTranscript").mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("retries the failed operation after an OAuth sign-in without saving again", async () => {
    const save = vi.spyOn(git, "saveCredentials");
    const retry = vi.fn().mockResolvedValue(undefined);
    const store = useWorkspaceStore(createPinia());
    store.handleError(
      { code: "GIT_AUTH_REQUIRED", url: "https://github.com", message: "denied" },
      undefined,
      retry
    );

    await store.finishGitAuth("alice");

    expect(save).not.toHaveBeenCalled();
    expect(retry).toHaveBeenCalledWith("alice");
    expect(store.authPrompt).toBeNull();
  });

  it("keeps the auth prompt when finishing an SVN prompt is attempted", async () => {
    const store = useWorkspaceStore(createPinia());
    store.handleError({ code: "AUTH_REQUIRED", url: "https://svn.example.com/repo", message: "401" });

    await store.finishGitAuth("alice");

    expect(store.authPrompt).toMatchObject({ vcs: "svn" });
  });
});
