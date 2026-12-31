import { expect, test } from "@playwright/test";
import {
  baseSettings,
  installTauriMock,
  svnDiff,
  svnEntries,
  svnInfo,
  svnWorkingCopy,
} from "./mockTauri";

test("loads an SVN workspace, shows its diff, settings shortcuts, and command palette", async ({
  page,
}) => {
  await installTauriMock(page, {
    config: {
      workingCopies: [svnWorkingCopy],
      repositories: [],
      wcGroups: [],
      repoGroups: [],
      recentCommitMessages: [],
      settings: baseSettings,
    },
    entries: svnEntries,
    info: svnInfo,
    diff: svnDiff,
    platform: "Linux x86_64",
  });

  await page.goto("/");

  // SVN workspace boots, loads status, selects the first changed file, and renders its diff.
  await expect(page.getByText("demo-wc")).toBeVisible();
  await expect(page.locator('[data-guide-view="svn-changes"]')).toBeVisible();
  await expect(page.getByText("app.ts").first()).toBeVisible();
  await expect(page.getByText("export const answer = 42;")).toBeVisible();

  // Shortcut labels are platform-aware (Ctrl on Linux/Windows, not ⌘).
  const settingsButton = page.getByTitle("Settings (Ctrl,)");
  await expect(settingsButton).toBeVisible();
  await settingsButton.click();
  await expect(page.locator('[data-guide-dialog="settings"]')).toBeVisible();
  await page.getByRole("button", { name: "Shortcuts" }).click();
  await expect(page.locator('[data-guide-dialog="settings"]')).toContainText("Ctrl");
  await expect(page.locator('[data-guide-dialog="settings"]')).not.toContainText("⌘");
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-guide-dialog="settings"]')).toBeHidden();

  // Command palette opens with the keyboard shortcut and filters commands.
  await page.keyboard.press("Control+k");
  const paletteInput = page.getByPlaceholder("Type a command or name…");
  await expect(paletteInput).toBeVisible();
  await paletteInput.fill("settings");
  await expect(page.getByRole("button", { name: "Settings Action", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(paletteInput).toBeHidden();

  const unhandled = await page.evaluate(
    () => (window as unknown as { __tauriUnhandled?: string[] }).__tauriUnhandled ?? []
  );
  expect(unhandled).toEqual([]);
});

test("shows the welcome state and opens the Add Workspace dialog", async ({ page }) => {
  await installTauriMock(page, {
    config: {
      workingCopies: [],
      repositories: [],
      wcGroups: [],
      repoGroups: [],
      recentCommitMessages: [],
      settings: baseSettings,
    },
    platform: "Win32",
  });

  await page.goto("/");

  await expect(page.getByText("Whimbrel").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Add Workspace/ })).toBeVisible();
  await expect(page.getByTitle("Settings (Ctrl,)")).toBeVisible();

  await page.getByRole("button", { name: /Add Workspace/ }).click();
  await expect(page.getByText("Add Workspace or Repository")).toBeVisible();
  await expect(page.getByRole("button", { name: "Local Folder" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Git Clone" })).toBeVisible();

  await page.getByRole("button", { name: "Git Clone" }).click();
  await expect(page.getByText("Repository URL")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.getByText("Add Workspace or Repository")).toBeHidden();
});

test("renders every settings tab without IPC errors", async ({ page }) => {
  await installTauriMock(page, {
    config: {
      workingCopies: [svnWorkingCopy],
      repositories: [],
      wcGroups: [],
      repoGroups: [],
      recentCommitMessages: [],
      settings: baseSettings,
    },
    entries: svnEntries,
    info: svnInfo,
    diff: svnDiff,
    platform: "Linux x86_64",
  });

  await page.goto("/");
  await page.getByTitle("Settings (Ctrl,)").click();
  const dialog = page.locator('[data-guide-dialog="settings"]');
  await expect(dialog).toBeVisible();

  for (const label of [
    "Diff & Tools",
    "Git",
    "Subversion",
    "AI Assistant",
    "Accounts",
    "Shortcuts",
    "Backup",
    "About",
    "General",
  ]) {
    await dialog.locator("nav").getByRole("button", { name: label, exact: true }).click();
    await expect(dialog).toBeVisible();
  }

  const unhandled = await page.evaluate(
    () => (window as unknown as { __tauriUnhandled?: string[] }).__tauriUnhandled ?? []
  );
  expect(unhandled).toEqual([]);
});

test("loads a Git workspace in the Changes view", async ({ page }) => {
  await installTauriMock(page, {
    config: {
      workingCopies: [
        {
          kind: "git",
          id: "wc-git-demo",
          name: "git-demo",
          path: "/tmp/git-demo",
          url: "git@github.com:example/demo.git",
          repoRoot: "/tmp/git-demo",
          revision: 0,
          username: null,
          group: null,
        },
      ],
      repositories: [],
      wcGroups: [],
      repoGroups: [],
      recentCommitMessages: [],
      settings: baseSettings,
    },
    gitStatus: {
      branch: "main",
      head: "abc1234",
      ahead: 1,
      behind: 0,
      upstream: "origin/main",
      files: [
        {
          path: "src/main.ts",
          previousPath: null,
          index: "M",
          worktree: " ",
          conflicted: false,
        },
      ],
    },
    gitRefs: { local: ["main"], remote: ["origin/main"], tags: [], stashes: [], operation: null },
    diff: {
      path: "src/main.ts",
      isBinary: false,
      isImage: false,
      isUnchanged: false,
      plainContent: null,
      unifiedDiff:
        "diff --git a/src/main.ts b/src/main.ts\n--- a/src/main.ts\n+++ b/src/main.ts\n@@ -1 +1 @@\n-old value\n+new value\n",
    },
    platform: "Linux x86_64",
  });

  await page.goto("/");
  await expect(page.getByText("git-demo", { exact: true })).toBeVisible();
  await expect(page.locator('[data-guide-view="git-changes"]')).toBeVisible();
  await expect(page.getByText("main.ts").first()).toBeVisible();

  // Right-clicking a branch opens its context menu from the shared GitRefsPanel.
  await page.getByRole("button", { name: "Show history for main" }).click({ button: "right" });
  await expect(page.getByText("Copy branch name")).toBeVisible();
  await page.keyboard.press("Escape");

  const unhandled = await page.evaluate(
    () => (window as unknown as { __tauriUnhandled?: string[] }).__tauriUnhandled ?? []
  );
  expect(unhandled).toEqual([]);
});

test("opens the SVN Resolve Conflicts dialog for a conflicted file", async ({ page }) => {
  const conflictedEntry = {
    ...svnEntries[0],
    itemStatus: "conflicted",
  };
  await installTauriMock(page, {
    config: {
      workingCopies: [svnWorkingCopy],
      repositories: [],
      wcGroups: [],
      repoGroups: [],
      recentCommitMessages: [],
      settings: baseSettings,
    },
    entries: [conflictedEntry],
    info: svnInfo,
    diff: svnDiff,
    conflictDetail: {
      path: "src/app.ts",
      isTextConflict: true,
      isPropertyConflict: false,
      isTreeConflict: false,
      isBinaryConflict: false,
      mine: { available: true, content: "export const answer = 1;\n", reason: null, reasonCode: null },
      base: { available: true, content: "export const answer = 0;\n", reason: null, reasonCode: null },
      theirs: { available: true, content: "export const answer = 2;\n", reason: null, reasonCode: null },
      working: {
        available: true,
        content: "<<<<<<< .mine\nexport const answer = 1;\n=======\nexport const answer = 2;\n>>>>>>> .r2\n",
        reason: null,
        reasonCode: null,
      },
      propertyDescription: null,
      treeConflict: null,
    },
    platform: "Linux x86_64",
  });

  await page.goto("/");
  const resolveButton = page.locator('[data-guide-control="op-resolve-conflicts"]');
  await expect(resolveButton).toBeVisible();
  await resolveButton.click();
  const dialog = page.locator('[data-guide-dialog="resolve-conflicts"]');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("src/app.ts");
  await expect(dialog).toContainText("export const answer = 1;");
  await dialog.locator('[data-guide-control="control-resolve-conflicts-close"]').click();
  await expect(dialog).toBeHidden();

  const unhandled = await page.evaluate(
    () => (window as unknown as { __tauriUnhandled?: string[] }).__tauriUnhandled ?? []
  );
  expect(unhandled).toEqual([]);
});

test("loads Git history with commit graph and file preview", async ({ page }) => {
  await installTauriMock(page, {
    config: {
      workingCopies: [
        {
          kind: "git",
          id: "wc-git-demo",
          name: "git-demo",
          path: "/tmp/git-demo",
          url: "git@github.com:example/demo.git",
          repoRoot: "/tmp/git-demo",
          revision: 0,
          username: null,
          group: null,
        },
      ],
      repositories: [],
      wcGroups: [],
      repoGroups: [],
      recentCommitMessages: [],
      settings: baseSettings,
    },
    gitStatus: {
      branch: "main",
      head: "abc1234",
      ahead: 0,
      behind: 0,
      upstream: "origin/main",
      files: [],
    },
    gitRefs: { local: ["main"], remote: ["origin/main"], tags: [], stashes: [], operation: null },
    gitHistory: [
      {
        id: "abc1234",
        parents: [],
        refs: "HEAD -> main",
        subject: "Add history renderer",
        body: "Adds the Git history view test fixture.",
        author: "Ada",
        date: "2026-12-31T10:00:00Z",
      },
    ],
    gitCommitFiles: ["src/main.ts"],
    diff: {
      path: "src/main.ts",
      isBinary: false,
      isImage: false,
      isUnchanged: false,
      plainContent: null,
      unifiedDiff:
        "diff --git a/src/main.ts b/src/main.ts\n--- a/src/main.ts\n+++ b/src/main.ts\n@@ -1 +1 @@\n-old value\n+new value\n",
    },
    platform: "Linux x86_64",
  });

  await page.goto("/");
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.locator('[data-guide-view="git-history"]')).toBeVisible();
  await expect(page.getByText("Add history renderer").first()).toBeVisible();
  await expect(page.getByText("new value").first()).toBeVisible();

  const unhandled = await page.evaluate(
    () => (window as unknown as { __tauriUnhandled?: string[] }).__tauriUnhandled ?? []
  );
  expect(unhandled).toEqual([]);
});

test("loads SVN log history and revision diff", async ({ page }) => {
  await installTauriMock(page, {
    config: {
      workingCopies: [svnWorkingCopy],
      repositories: [],
      wcGroups: [],
      repoGroups: [],
      recentCommitMessages: [],
      settings: baseSettings,
    },
    entries: svnEntries,
    info: svnInfo,
    diff: svnDiff,
    svnLog: [
      {
        revision: 12,
        author: "alice",
        date: "2026-12-31T09:00:00.000000Z",
        message: "Update app answer",
        paths: [{ action: "M", kind: "file", path: "/trunk/src/app.ts" }],
      },
    ],
    logDiff: {
      path: "src/app.ts",
      isBinary: false,
      isImage: false,
      isUnchanged: false,
      plainContent: null,
      unifiedDiff:
        "Index: src/app.ts\n===================================================================\n--- src/app.ts\t(revision 11)\n+++ src/app.ts\t(revision 12)\n@@ -1 +1 @@\n-old\n+new\n",
    },
    platform: "Linux x86_64",
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Log", exact: true }).click();
  await expect(page.locator('[data-guide-view="svn-log"]')).toBeVisible();
  await expect(page.getByText("Update app answer").first()).toBeVisible();
  await expect(page.getByText("new").first()).toBeVisible();

  const unhandled = await page.evaluate(
    () => (window as unknown as { __tauriUnhandled?: string[] }).__tauriUnhandled ?? []
  );
  expect(unhandled).toEqual([]);
});

test("opens the SVN commit modal and restores its draft", async ({ page }) => {
  await installTauriMock(page, {
    config: {
      workingCopies: [svnWorkingCopy],
      repositories: [],
      wcGroups: [],
      repoGroups: [],
      recentCommitMessages: [],
      settings: baseSettings,
    },
    entries: svnEntries,
    info: svnInfo,
    diff: svnDiff,
    platform: "Linux x86_64",
  });

  await page.goto("/");
  await page.locator('[data-guide-control="op-commit"]').click();
  const dialog = page.locator('[data-guide-dialog="svn-commit"]');
  await expect(dialog).toBeVisible();
  const textarea = dialog.locator('textarea[placeholder="Describe your changes… (Ctrl+Enter to commit)"]');
  await expect(textarea).toBeVisible();
  await textarea.fill("feat: remember this draft");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await page.locator('[data-guide-control="op-commit"]').click();
  await expect(dialog).toBeVisible();
  await expect(textarea).toHaveValue("feat: remember this draft");

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  const unhandled = await page.evaluate(
    () => (window as unknown as { __tauriUnhandled?: string[] }).__tauriUnhandled ?? []
  );
  expect(unhandled).toEqual([]);
});
