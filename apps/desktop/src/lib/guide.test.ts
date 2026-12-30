import { describe, expect, it } from "vitest";
import {
  activeGuideView,
  formatGuideEntries,
  GUIDE_INDEX,
  selectGuideEntries,
} from "./guideIndex";
import {
  buildGuideSystemPrompt,
  buildGuideUserPrompt,
  parseGuideResponse,
  stripGuideCodeFences,
  stripInternalGuideIds,
} from "./guidePrompt";
import { GUIDE_ACTION_IDS, isGuideActionAllowed } from "./guideActions";

describe("feature index and context trimming", () => {
  it("keeps ids unique and entries well-formed", () => {
    const ids = new Set<string>();
    for (const entry of GUIDE_INDEX) {
      expect(entry.id).toBeTruthy();
      expect(ids.has(entry.id), `duplicate id ${entry.id}`).toBe(false);
      ids.add(entry.id);
      expect(entry.name).toBeTruthy();
      expect(entry.what).toBeTruthy();
      expect(entry.where).toBeTruthy();
      expect(entry.effect).toBeTruthy();
      expect(entry.contexts.length).toBeGreaterThan(0);
    }
  });

  it("trims entries to the active view while keeping shared concepts and toolbar Operations", () => {
    const svn = selectGuideEntries({ view: "svn-changes" });
    const ids = new Set(svn.map((entry) => entry.id));
    expect(ids.has("concept-workspace")).toBe(true);
    expect(ids.has("view-svn-changes")).toBe(true);
    expect(ids.has("control-svn-ai-merge")).toBe(true);
    expect(ids.has("op-update")).toBe(true);
    expect(ids.has("view-svn-log")).toBe(false);
    expect(ids.has("view-git-history")).toBe(false);

    const git = selectGuideEntries({ view: "git-history" });
    const gitIds = new Set(git.map((entry) => entry.id));
    expect(gitIds.has("view-git-history")).toBe(true);
    expect(gitIds.has("op-git-push")).toBe(true);
    expect(gitIds.has("view-svn-changes")).toBe(false);
  });

  it("includes the selected control and its related Operation even outside the active view", () => {
    const entries = selectGuideEntries({
      view: "git-history",
      control: "control-svn-resolve-buttons",
    });
    const ids = new Set(entries.map((entry) => entry.id));
    expect(ids.has("control-svn-resolve-buttons")).toBe(true);
    expect(ids.has("operation-resolve")).toBe(true);
  });

  it("filters SVN-only and Git-only entries by the active VCS", () => {
    const gitToolbar = selectGuideEntries({
      view: "toolbar",
      control: "op-git-fetch",
      vcs: "git",
    });
    const gitIds = new Set(gitToolbar.map((entry) => entry.id));
    expect(gitIds.has("op-git-fetch")).toBe(true);
    expect(gitIds.has("op-commit")).toBe(true);
    expect(gitIds.has("op-update")).toBe(false);
    expect(gitIds.has("op-cleanup")).toBe(false);
    expect(gitIds.has("op-branch-merge")).toBe(false);
    expect(gitIds.has("op-shelves")).toBe(false);
    expect(gitIds.has("op-health")).toBe(false);
    expect(gitIds.has("view-svn-changes")).toBe(false);

    const svnToolbar = selectGuideEntries({
      view: "toolbar",
      control: "op-update",
      vcs: "svn",
    });
    const svnIds = new Set(svnToolbar.map((entry) => entry.id));
    expect(svnIds.has("op-update")).toBe(true);
    expect(svnIds.has("op-git-fetch")).toBe(false);
    expect(svnIds.has("control-git-refs-panel")).toBe(false);
    const svnChanges = new Set(
      selectGuideEntries({ view: "svn-changes", vcs: "svn" }).map((entry) => entry.id)
    );
    expect(svnChanges.has("view-svn-changes")).toBe(true);
    expect(svnChanges.has("control-git-stage")).toBe(false);
  });

  it("maps Git and SVN tabs to VCS-agnostic context ids", () => {
    expect(activeGuideView(true, "changes")).toBe("git-changes");
    expect(activeGuideView(true, "history")).toBe("git-history");
    expect(activeGuideView(true, "blame")).toBe("git-blame");
    expect(activeGuideView(false, "changes")).toBe("svn-changes");
    expect(activeGuideView(false, "log")).toBe("svn-log");
    expect(activeGuideView(false, "blame")).toBe("svn-blame");
    expect(activeGuideView(false, "repo")).toBe("svn-repo");
  });

  it("formats entries compactly with CLI mapping and action ids", () => {
    const entries = selectGuideEntries({ view: "svn-changes", control: "op-update" });
    const text = formatGuideEntries(entries);
    expect(text).toContain("- Update (operation)");
    expect(text).toContain("cli: svn update");
    expect(text).toContain("action: update-workspace");
    expect(text).not.toContain("[op-update]");
  });
});

describe("Guide prompt and response contract", () => {
  const entries = selectGuideEntries({ view: "svn-changes" });

  it("restricts answers to the trimmed index and carries the shared output contract", () => {
    const prompt = buildGuideSystemPrompt(entries, {
      locale: "en-US",
      context: { view: "svn-changes" },
      allowedActionIds: GUIDE_ACTION_IDS,
    });
    for (const required of [
      "conclusion first",
      "plain everyday language",
      "helpful teammate",
      "not official documentation",
      "5 bullets",
      "150 characters",
      "file:line",
      "no greetings",
      "no filler",
      "Answer ONLY from the curated Kestrel feature index",
      "I don't know",
      "Never copy the entry wording",
      "never mention internal ids",
      "natural conversational Chinese",
      "Example of the right tone",
      "never instruct the user to run commands in a terminal",
      "actionId",
    ]) {
      expect(prompt.toLowerCase()).toContain(required.toLowerCase());
    }
    expect(prompt).toContain("- Working Copy view (view)");
    expect(prompt).toContain("- AI Merge (control)");
    expect(prompt).not.toContain("- Log view (view)");
    expect(prompt).not.toContain("[view-svn-changes]");
    expect(prompt).toContain("update-workspace");
    expect(prompt).toContain("English");
  });

  it("asks in the UI language and includes error/command context", () => {
    const prompt = buildGuideSystemPrompt(entries, {
      locale: "zh-CN",
      context: { view: "svn-changes", surface: "error", errorMessage: "boom" },
      allowedActionIds: ["cleanup-workspace"],
    });
    expect(prompt).toContain("Simplified Chinese");
    expect(prompt).toContain("error=boom");
    const user = buildGuideUserPrompt("这个错误是什么？", {
      errorMessage: "boom",
      command: "svn update",
    });
    expect(user).toContain("这个错误是什么？");
    expect(user).toContain("boom");
    expect(user).toContain("svn update");
  });

  it("passes a clicked control label into the prompt so the button explains itself", () => {
    const prompt = buildGuideSystemPrompt(entries, {
      locale: "en-US",
      context: { view: "svn-changes", controlLabel: "Flat list" },
      allowedActionIds: [],
    });
    expect(prompt).toContain("clicked=Flat list");
    expect(prompt).toContain("clicked label names the control");
    const user = buildGuideUserPrompt("What is this?", {
      view: "svn-changes",
      controlLabel: "Flat list",
    });
    expect(user).toContain("Clicked control: Flat list");
  });

  it("threads earlier turns into follow-up prompts and drops unanswered ones", () => {
    const user = buildGuideUserPrompt(
      "那点了会怎样？",
      { view: "svn-changes" },
      [
        { question: "这是什么？", answer: "更新按钮。" },
        { question: "空回答？", answer: "" },
      ]
    );
    expect(user).toContain("Earlier in this conversation:");
    expect(user).toContain("User: 这是什么？");
    expect(user).toContain("Guide: 更新按钮。");
    expect(user).not.toContain("空回答？");
    expect(user).toContain("Question: 那点了会怎样？");
  });

  it("parses fenced JSON answers and enforces the action-id whitelist", () => {
    const raw =
      '```json\n{"answer":"Update synchronizes the working copy.","actionId":"update-workspace"}\n```';
    expect(parseGuideResponse(raw, isGuideActionAllowed)).toEqual({
      answer: "Update synchronizes the working copy.",
      actionId: "update-workspace",
    });
    expect(
      parseGuideResponse(
        '{"answer":"Something else.","actionId":"not-in-whitelist"}',
        isGuideActionAllowed
      )
    ).toEqual({ answer: "Something else.", actionId: null });
    expect(parseGuideResponse("plain answer", isGuideActionAllowed)).toEqual({
      answer: "plain answer",
      actionId: null,
    });
    expect(
      parseGuideResponse(
        'Here is the result: {"answer":"Open it.","actionId":"open-commit-dialog"}',
        isGuideActionAllowed
      )
    ).toEqual({ answer: "Open it.", actionId: "open-commit-dialog" });
  });

  it("strips internal feature-index ids if the model echoes one", () => {
    expect(
      parseGuideResponse(
        '{"answer":"用来筛选列表（control-svn-filters）。"}',
        isGuideActionAllowed
      )
    ).toEqual({ answer: "用来筛选列表。", actionId: null });
    expect(stripInternalGuideIds("Click Update (op-update) to sync .")).toBe(
      "Click Update to sync."
    );
  });

  it("strips code fences and checks whitelisted ids", () => {
    expect(stripGuideCodeFences("```\nhello\n```")).toBe("hello");
    expect(isGuideActionAllowed("update-workspace")).toBe(true);
    expect(isGuideActionAllowed("run-rm-rf")).toBe(false);
    expect(isGuideActionAllowed(null)).toBe(false);
  });

  it("covers core SVN and Git views in the curated index", () => {
    const byId = new Map(GUIDE_INDEX.map((entry) => [entry.id, entry]));
    for (const id of [
      "view-svn-changes",
      "view-svn-log",
      "view-svn-blame",
      "view-svn-repo",
      "view-git-changes",
      "view-git-history",
      "view-git-blame",
      "control-svn-ai-merge",
      "control-git-conflict",
      "op-update",
      "op-commit",
      "op-cleanup",
      "op-git-fetch",
      "op-git-pull",
      "op-git-push",
      "error-auth-required",
      "empty-svn-clean",
    ]) {
      expect(byId.has(id), id).toBe(true);
    }
  });
});
