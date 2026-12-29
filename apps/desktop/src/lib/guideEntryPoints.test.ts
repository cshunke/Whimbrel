import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { GUIDE_INDEX } from "./guideIndex";

function source(relativePath: string): string {
  return readFileSync(resolve(process.cwd(), "apps/desktop/src", relativePath), "utf8");
}

describe("Guide entry point wiring", () => {
  it("wires view and empty-state affordances in SVN and Git views", () => {
    const wc = source("components/WorkingCopyView.vue");
    expect(wc).toContain("<GuideButton");
    expect(wc).toContain("view: 'svn-changes'");
    expect(wc).toContain("surface: 'empty-state'");

    const log = source("components/LogView.vue");
    expect(log).toContain("view: 'svn-log'");
    expect(log).toContain("surface: 'empty-state'");

    const blame = source("components/BlameView.vue");
    expect(blame).toContain("view: 'svn-blame'");
    expect(blame).toContain("surface: 'empty-state'");

    const repo = source("components/RepoBrowserView.vue");
    expect(repo).toContain("view: 'svn-repo'");
    expect(repo).toContain("surface: 'empty-state'");

    const git = source("components/GitWorkspaceView.vue");
    expect(git).toContain("view: 'git-changes'");
    expect(git).toContain("view: 'git-blame'");
    expect(git).toContain("surface: 'empty-state'");

    const history = source("components/GitHistoryView.vue");
    expect(history).toContain("view: 'git-history'");
    expect(history).toContain("surface: 'empty-state'");
  });

  it("wires Operation affordances in the toolbar, context menus, and dialogs", () => {
    const titlebar = source("components/TitleBar.vue");
    expect(titlebar).toContain("control: 'op-update'");
    expect(titlebar).toContain("control: 'op-commit'");
    expect(titlebar).toContain("op-branch-merge");

    const git = source("components/GitWorkspaceView.vue");
    expect(git).toContain("op-git-branch");
    expect(git).toContain("openFileGuide");
    expect(git).toContain("control: 'op-commit'");

    expect(source("components/WorkingCopyView.vue")).toContain("openRowGuide");
    expect(source("components/CommitModal.vue")).toContain("dialog: 'svn-commit'");
    expect(source("components/BranchMergeModal.vue")).toContain("dialog: 'branch-merge'");
    const updateRevision = source("components/UpdateRevisionModal.vue");
    expect(updateRevision).toContain("dialog: 'update-revision'");
    expect(updateRevision).toContain("control: 'op-update-to-revision'");
    expect(source("components/GitCommitModal.vue")).toContain("dialog: 'git-commit'");
    expect(source("components/SettingsModal.vue")).toContain("dialog: 'settings'");
  });

  it("wires Guide into error surfaces and transcript empty state", () => {
    const app = source("App.vue");
    expect(app).toContain("surface: 'error'");
    expect(app).toContain("guideQuestionError");
    expect(source("components/AiResultModal.vue")).toContain("surface: 'error'");
    const transcript = source("components/TranscriptDrawer.vue");
    expect(transcript).toContain("view: 'transcript'");
    expect(transcript).toContain("command: item.command");
    expect(transcript).toContain("guideQuestionCommand");
  });
});

describe("Guide index coverage for wired entry points", () => {
  it("covers every wired view, dialog, surface, and entry-point kind", () => {
    const contexts = new Set(GUIDE_INDEX.flatMap((entry) => entry.contexts));
    for (const context of [
      "svn-changes",
      "svn-log",
      "svn-blame",
      "svn-repo",
      "git-changes",
      "git-history",
      "git-blame",
      "transcript",
      "transcript-command",
      "toolbar",
      "error",
      "empty-state",
      "svn-commit",
      "git-commit",
      "branch-merge",
      "update-revision",
      "settings",
      "conflict-row",
    ]) {
      expect(contexts.has(context), context).toBe(true);
    }
    const kinds = new Set(GUIDE_INDEX.map((entry) => entry.kind));
    for (const kind of ["view", "control", "operation", "concept", "error", "empty-state"] as const) {
      expect(kinds.has(kind), kind).toBe(true);
    }
    for (const entry of GUIDE_INDEX.filter((item) => item.id.startsWith("empty-"))) {
      expect(entry.kind, entry.id).toBe("empty-state");
    }
  });

  it("indexes Operations, concepts, common errors, and empty states across Git and SVN", () => {
    const byContext = (ctx: string) =>
      GUIDE_INDEX.filter((entry) => entry.contexts.includes(ctx)).map((entry) => entry.id);
    expect(byContext("toolbar")).toEqual(
      expect.arrayContaining(["op-update", "op-commit", "op-git-fetch", "op-git-pull", "op-git-push"])
    );
    expect(byContext("svn-changes")).toEqual(
      expect.arrayContaining(["op-update", "op-update-to-revision"])
    );
    expect(byContext("error")).toEqual(
      expect.arrayContaining([
        "error-auth-required",
        "error-wc-locked",
        "error-ai-not-configured",
        "error-ai-request-failed",
        "error-conflict-markers",
        "error-ai-merge-rejected",
      ])
    );
    expect(byContext("empty-state")).toEqual(
      expect.arrayContaining([
        "empty-svn-clean",
        "empty-svn-no-matches",
        "empty-log",
        "empty-git-clean",
        "empty-blame",
        "empty-repo",
        "empty-transcript",
      ])
    );
    expect(byContext("svn-changes")).toEqual(
      expect.arrayContaining([
        "view-svn-changes",
        "control-svn-filters",
        "control-svn-row-actions",
        "control-svn-ai-merge",
        "control-svn-resolve-buttons",
      ])
    );
    expect(byContext("git-changes")).toEqual(
      expect.arrayContaining([
        "view-git-changes",
        "control-git-stage",
        "control-git-discard",
        "control-git-commit",
      ])
    );
    const concepts = GUIDE_INDEX.filter((entry) => entry.kind === "concept").map((e) => e.id);
    expect(concepts).toEqual(
      expect.arrayContaining([
        "concept-workspace",
        "concept-operation",
        "concept-ai-moment",
        "concept-guide",
        "concept-commit-draft",
      ])
    );
  });

  it("trims error and empty-state entries into Guide context for their active surface", () => {
    const errorIds = GUIDE_INDEX.filter((entry) =>
      entry.contexts.includes("error")
    ).map((entry) => entry.id);
    expect(errorIds).toContain("error-auth-required");
    const emptyIds = GUIDE_INDEX.filter((entry) =>
      entry.contexts.includes("empty-state")
    ).map((entry) => entry.id);
    expect(emptyIds).toContain("empty-svn-clean");
  });
});
