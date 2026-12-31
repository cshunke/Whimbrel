import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { GUIDE_INDEX } from "./guideIndex";

function source(relativePath: string): string {
  return readFileSync(resolve(process.cwd(), "apps/desktop/src", relativePath), "utf8");
}

describe("Guide entry point wiring", () => {
  it("annotates SVN and Git views and empty states for Guide pick mode", () => {
    const wc = source("components/WorkingCopyView.vue");
    expect(wc).toContain('data-guide-view="svn-changes"');
    expect(wc).toContain('data-guide-surface="empty-state"');

    const log = source("components/LogView.vue");
    expect(log).toContain('data-guide-view="svn-log"');
    expect(log).toContain('data-guide-surface="empty-state"');

    const blame = source("components/BlameView.vue");
    expect(blame).toContain('data-guide-view="svn-blame"');
    expect(blame).toContain('data-guide-surface="empty-state"');

    const repo = source("components/RepoBrowserView.vue");
    expect(repo).toContain('data-guide-view="svn-repo"');
    expect(repo).toContain('data-guide-surface="empty-state"');

    const git = source("components/GitWorkspaceView.vue");
    expect(git).toContain('data-guide-view="git-changes"');
    expect(git).toContain('data-guide-view="git-blame"');
    expect(git).toContain('data-guide-surface="empty-state"');

    const history = source("components/GitHistoryView.vue");
    expect(history).toContain('data-guide-view="git-history"');
    expect(history).toContain('data-guide-surface="empty-state"');
  });

  it("annotates Operations, controls, and dialogs for Guide pick mode", () => {
    const titlebar = source("components/TitleBar.vue");
    expect(titlebar).toContain('data-guide-control="op-update"');
    expect(titlebar).toContain('data-guide-control="op-commit"');
    expect(titlebar).toContain('data-guide-control="op-branch-merge"');
    expect(titlebar).toContain(':data-guide-control="tab.control"');

    const git = source("components/GitWorkspaceView.vue");
    expect(git).toContain('data-guide-control="op-git-branch"');
    expect(git).toContain(':data-guide-control="op.control"');
    expect(git).toContain('data-guide-control="control-git-stage"');
    expect(git).toContain('data-guide-control="control-git-discard"');
    expect(git).toContain('data-guide-control="control-git-conflict"');
    expect(source("components/GitRefsPanel.vue")).toContain(
      'data-guide-control="control-git-refs-panel"'
    );
    expect(source("components/GitHistoryView.vue")).toContain(
      'data-guide-control="op-git-interactive-rebase"'
    );
    const gitRebase = source("components/GitRebaseModal.vue");
    expect(gitRebase).toContain('data-guide-dialog="git-rebase"');
    expect(gitRebase).toContain('data-guide-control="view-git-rebase-modal"');
    expect(source("components/GitConflictEditor.vue")).toContain(
      'data-guide-control="control-git-conflict"'
    );

    const wc = source("components/WorkingCopyView.vue");
    expect(wc).toContain('data-guide-control="control-svn-filters"');
    expect(wc).toContain('data-guide-control="control-svn-search"');
    expect(wc).toContain('data-guide-control="control-svn-view-mode"');
    expect(wc).toContain('data-guide-control="control-svn-row-actions"');
    expect(wc).toContain('data-guide-control="control-svn-resolve-buttons"');
    expect(wc).toContain('data-guide-control="control-svn-ai-merge"');

    const commit = source("components/CommitModal.vue");
    expect(commit).toContain('data-guide-dialog="svn-commit"');
    expect(commit).toContain('data-guide-control="view-commit-dialog-svn"');
    expect(commit).toContain('data-guide-control="control-svn-commit-conflict-warning"');
    const branch = source("components/BranchMergeModal.vue");
    expect(branch).toContain('data-guide-dialog="branch-merge"');
    expect(branch).toContain('data-guide-control="op-branch-merge"');
    const updateRevision = source("components/UpdateRevisionModal.vue");
    expect(updateRevision).toContain('data-guide-dialog="update-revision"');
    expect(updateRevision).toContain('data-guide-control="op-update-to-revision"');
    const gitCommit = source("components/GitCommitModal.vue");
    expect(gitCommit).toContain('data-guide-dialog="git-commit"');
    expect(gitCommit).toContain('data-guide-control="control-git-commit"');
    const settings = source("components/SettingsModal.vue");
    expect(settings).toContain('data-guide-dialog="settings"');
    expect(source("components/settings/AiTab.vue")).toContain(
      'data-guide-control="view-settings-ai"'
    );
    expect(source("components/settings/GitTab.vue")).toContain(
      'data-guide-control="control-git-signing-settings"'
    );
    expect(source("components/DiffViewer.vue")).toContain('data-guide-control="control-diff-find"');
    expect(source("components/AddWorkspaceModal.vue")).toContain(
      'data-guide-control="control-git-clone-progress"'
    );
    const resolveDialog = source("components/ResolveConflictsModal.vue");
    expect(resolveDialog).toContain('data-guide-dialog="resolve-conflicts"');
    expect(resolveDialog).toContain('data-guide-control="view-resolve-conflicts-dialog"');
    expect(resolveDialog).toContain('data-guide-control="control-svn-conflict-list"');
    expect(resolveDialog).toContain('data-guide-control="control-svn-conflict-comparison"');
    expect(resolveDialog).toContain('data-guide-control="control-svn-conflict-actions"');
    expect(resolveDialog).toContain('data-guide-control="control-svn-manual-merge"');
    expect(resolveDialog).toContain('data-guide-control="control-svn-conflict-open-actions"');
    expect(resolveDialog).toContain('data-guide-control="control-svn-nontext-conflict-actions"');
    expect(wc).toContain('data-guide-control="op-resolve-conflicts"');
  });

  it("uses one Guide picker button and annotates error and transcript surfaces", () => {
    const picker = source("components/GuidePicker.vue");
    expect(picker).toContain("data-guide-pick-toggle");
    expect(picker).toContain("guide.togglePicking()");
    expect(picker).toContain("guideContextFromElement");
    expect(picker).toContain("guidePickTargetElement");
    expect(picker).toContain("guide.askPicked(context ?? {})");

    const app = source("App.vue");
    expect(app).toContain("<GuidePicker");
    expect(app).not.toContain("GuideButton");
    expect(app).toContain(":data-guide-surface=\"toast.kind === 'error' ? 'error' : null\"");
    expect(app).toContain(":data-guide-error=\"toast.kind === 'error' ? toast.message : null\"");

    const aiResult = source("components/AiResultModal.vue");
    expect(aiResult).toContain('data-guide-surface="error"');
    expect(aiResult).toContain(':data-guide-error="store.aiResultModal.error"');

    const transcript = source("components/TranscriptDrawer.vue");
    expect(transcript).toContain('data-guide-view="transcript"');
    expect(transcript).toContain('data-guide-surface="empty-state"');
    expect(transcript).toContain(':data-guide-command="item.command"');
    expect(transcript).not.toContain("GuideButton");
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
      "resolve-conflicts",
      "git-rebase",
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
    expect(byContext("svn-commit")).toContain("control-svn-commit-conflict-warning");
    expect(byContext("svn-changes")).toEqual(
      expect.arrayContaining([
        "view-svn-changes",
        "control-svn-filters",
        "control-svn-row-actions",
        "control-svn-ai-merge",
        "control-svn-resolve-buttons",
        "op-resolve-conflicts",
      ])
    );
    expect(byContext("resolve-conflicts")).toEqual(
      expect.arrayContaining([
        "view-resolve-conflicts-dialog",
        "control-svn-conflict-list",
        "control-svn-conflict-comparison",
        "control-svn-conflict-actions",
        "control-svn-manual-merge",
        "control-svn-conflict-open-actions",
        "control-svn-nontext-conflict-actions",
        "operation-resolve",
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
    expect(byContext("git-history")).toContain("op-git-interactive-rebase");
    expect(byContext("git-rebase")).toEqual(
      expect.arrayContaining(["op-git-interactive-rebase", "view-git-rebase-modal"])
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

  it("lists all six SVN resolve accept modes on the resolve Operation", () => {
    const entry = GUIDE_INDEX.find((item) => item.id === "operation-resolve");
    expect(entry?.cli).toEqual(
      expect.arrayContaining([
        "svn resolve --accept base",
        "svn resolve --accept working",
        "svn resolve --accept mine-conflict",
        "svn resolve --accept theirs-conflict",
        "svn resolve --accept mine-full",
        "svn resolve --accept theirs-full",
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
