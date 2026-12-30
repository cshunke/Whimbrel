import { describe, expect, it } from "vitest";
import {
  GUIDE_INTERACTIVE_SELECTOR,
  GUIDE_TARGET_SELECTOR,
  findGuideEntryByLabel,
  guideContextFromElement,
  guidePickQuestionKey,
  guidePickTargetElement,
  type GuidePickElement,
} from "./guidePick";

type FakeElement = GuidePickElement & { parentElement: FakeElement | null };

interface FakeOptions {
  interactive?: boolean;
  text?: string | null;
  iconClass?: string;
}

function el(
  attrs: Record<string, string> = {},
  parent: FakeElement | null = null,
  opts: FakeOptions = {}
): FakeElement {
  const node: FakeElement = {
    parentElement: parent,
    textContent: opts.text ?? null,
    getAttribute: (name) => attrs[name] ?? null,
    closest: (selector: string) => {
      if (selector === GUIDE_TARGET_SELECTOR) {
        const annotated = Object.keys(attrs).some((name) => name.startsWith("data-guide-"));
        return annotated ? node : parent?.closest(selector) ?? null;
      }
      if (selector === GUIDE_INTERACTIVE_SELECTOR) {
        if (opts.interactive) return node;
        return parent?.closest(selector) ?? null;
      }
      if (selector === "[data-guide-pick-toggle]") {
        return attrs["data-guide-pick-toggle"] !== undefined
          ? node
          : parent?.closest(selector) ?? null;
      }
      if (selector === "[data-git-change-row]") {
        return attrs["data-git-change-row"] !== undefined
          ? node
          : parent?.closest(selector) ?? null;
      }
      return null;
    },
    querySelector: (selector: string) =>
      selector.includes("lucide-") && opts.iconClass
        ? el({ class: opts.iconClass })
        : null,
  };
  return node;
}

describe("guideContextFromElement", () => {
  it("returns null when the clicked element has no annotated ancestor or control", () => {
    expect(guideContextFromElement(el({ class: "plain" }))).toBeNull();
    expect(guideContextFromElement(null)).toBeNull();
  });

  it("reads the nearest annotation and fills shared context from ancestors", () => {
    const view = el({ "data-guide-view": "svn-changes" });
    const control = el({ "data-guide-control": "control-svn-ai-merge" }, view);
    expect(guideContextFromElement(control)).toEqual({
      view: "svn-changes",
      control: "control-svn-ai-merge",
    });
  });

  it("lets inner annotations win over outer ones", () => {
    const outer = el({ "data-guide-view": "svn-changes", "data-guide-control": "control-svn-row-actions" });
    const inner = el({ "data-guide-control": "control-svn-checkbox" }, outer);
    expect(guideContextFromElement(inner)).toEqual({
      view: "svn-changes",
      control: "control-svn-checkbox",
    });
  });

  it("collects dialog, surface, command, and error attributes", () => {
    const dialog = el({
      "data-guide-dialog": "branch-merge",
      "data-guide-control": "op-branch-merge",
    });
    expect(guideContextFromElement(dialog)).toEqual({
      dialog: "branch-merge",
      control: "op-branch-merge",
    });

    const drawer = el({ "data-guide-view": "transcript" });
    const command = el({ "data-guide-command": "svn update -r 7" }, drawer);
    expect(guideContextFromElement(command)).toEqual({
      view: "transcript",
      command: "svn update -r 7",
    });

    const error = el({
      "data-guide-surface": "error",
      "data-guide-error": "Authentication failed",
    });
    expect(guideContextFromElement(error)).toEqual({
      surface: "error",
      errorMessage: "Authentication failed",
    });
  });

  it("explains a clicked button instead of the surrounding view", () => {
    const view = el({ "data-guide-view": "git-changes" });
    const discard = el({ title: "Discard" }, view, { interactive: true });
    const svgChild = el({}, discard);
    expect(guideContextFromElement(svgChild)).toEqual({
      view: "git-changes",
      control: "control-git-discard",
    });
  });

  it("matches a control label by feature-index keywords", () => {
    const view = el({ "data-guide-view": "git-changes" });
    const push = el({ title: "Push" }, view, { interactive: true });
    expect(guideContextFromElement(push)).toEqual({
      view: "git-changes",
      control: "op-git-push",
    });
  });

  it("matches localized control labels by keyword", () => {
    const view = el({ "data-guide-view": "git-changes" });
    const unstage = el({ title: "取消暂存" }, view, { interactive: true });
    expect(guideContextFromElement(unstage)).toEqual({
      view: "git-changes",
      control: "control-git-stage",
    });
  });

  it("lets explicit row annotations win over ambiguous shared labels like 逐行追溯", () => {
    const view = el({ "data-guide-view": "git-changes" });
    const blame = el(
      { title: "逐行追溯", "data-guide-control": "view-git-blame" },
      view,
      { interactive: true }
    );
    expect(guideContextFromElement(blame)).toEqual({
      view: "git-changes",
      control: "view-git-blame",
    });
  });

  it("keeps the clicked label when no feature-index entry matches", () => {
    const view = el({ "data-guide-view": "svn-changes" });
    const refresh = el({ title: "Refresh Status" }, view, { interactive: true });
    expect(guideContextFromElement(refresh)).toEqual({
      view: "svn-changes",
      controlLabel: "Refresh Status",
    });
  });

  it("prefers an explicit data-guide-control over label inference", () => {
    const view = el({ "data-guide-view": "svn-changes" });
    const button = el(
      { title: "Whatever", "data-guide-control": "op-update" },
      view,
      { interactive: true }
    );
    expect(guideContextFromElement(button)).toEqual({
      view: "svn-changes",
      control: "op-update",
    });
  });

  it("uses visible text for text buttons", () => {
    const button = el({}, null, { interactive: true, text: "Open in Editor" });
    expect(guideContextFromElement(button)).toEqual({ controlLabel: "Open in Editor" });
  });

  it("keeps an annotated group control while adding the clicked button label", () => {
    const view = el({ "data-guide-view": "svn-changes" });
    const filters = el({ "data-guide-control": "control-svn-filters" }, view);
    const custom = el({}, filters, { interactive: true, text: "Custom pill" });
    expect(guideContextFromElement(custom)).toEqual({
      view: "svn-changes",
      control: "control-svn-filters",
      controlLabel: "Custom pill",
    });
    const changed = el({}, filters, { interactive: true, text: "Changed" });
    expect(guideContextFromElement(changed)).toEqual({
      view: "svn-changes",
      control: "control-svn-filters",
    });
  });

  it("resolves a standalone labelled button without a view ancestor", () => {
    const revert = el({ title: "Revert" }, null, { interactive: true });
    expect(guideContextFromElement(revert)).toEqual({ control: "op-revert" });
  });

  it("picks the clicked control for hover highlighting over its ancestor view", () => {
    const view = el({ "data-guide-view": "git-changes" });
    const button = el({ title: "Push" }, view, { interactive: true });
    expect(guidePickTargetElement(button)).toBe(button);
    expect(guidePickTargetElement(view)).toBe(view);
    expect(guidePickTargetElement(null)).toBeNull();
    expect(guidePickTargetElement(el({ "data-guide-pick-toggle": "" }))).toBeNull();
  });

  it("ignores file-path labels on clickable content rows and keeps the view context", () => {
    const view = el({ "data-guide-view": "git-changes" });
    const row = el({ "data-git-change-row": "working:src/app.ts" }, view);
    const fileButton = el({ title: "src/app.ts" }, row, {
      interactive: true,
      text: "app.ts src",
    });
    expect(guideContextFromElement(fileButton)).toEqual({ view: "git-changes" });
  });

  it("uses placeholder text or the icon name when a button has no title or text", () => {
    const input = el({ placeholder: "Search files" }, null, { interactive: true });
    expect(guideContextFromElement(input)).toEqual({ control: "control-svn-search" });

    const iconButton = el({}, null, {
      interactive: true,
      iconClass: "lucide lucide-file-clock-icon lucide-file-clock",
    });
    expect(guideContextFromElement(iconButton)).toEqual({ controlLabel: "file clock" });
  });
});

describe("findGuideEntryByLabel", () => {
  it("matches names and keywords case-insensitively and prefers the active view", () => {
    expect(findGuideEntryByLabel("discard", { view: "git-changes" })?.id).toBe(
      "control-git-discard"
    );
    expect(findGuideEntryByLabel("Discard…", { view: "git-changes" })?.id).toBe(
      "control-git-discard"
    );
    expect(findGuideEntryByLabel("Push", { view: "git-changes" })?.id).toBe("op-git-push");
    expect(findGuideEntryByLabel("取消暂存", { view: "git-changes" })?.id).toBe(
      "control-git-stage"
    );
    expect(findGuideEntryByLabel("", { view: "git-changes" })).toBeUndefined();
    expect(findGuideEntryByLabel("nonexistent control")).toBeUndefined();
  });
});

describe("guidePickQuestionKey", () => {
  it("maps the picked target to its question template", () => {
    expect(guidePickQuestionKey({ view: "svn-changes" })).toBe("guideQuestionView");
    expect(guidePickQuestionKey({ control: "op-update" })).toBe("guideQuestionControl");
    expect(guidePickQuestionKey({ controlLabel: "Flat list" })).toBe("guideQuestionControl");
    expect(guidePickQuestionKey({ surface: "empty-state" })).toBe("guideQuestionEmpty");
    expect(guidePickQuestionKey({ surface: "error" })).toBe("guideQuestionError");
    expect(guidePickQuestionKey({ command: "svn update" })).toBe("guideQuestionCommand");
    expect(
      guidePickQuestionKey({ view: "transcript", command: "svn status", surface: "empty-state" })
    ).toBe("guideQuestionCommand");
    expect(guidePickQuestionKey({ surface: "error", errorMessage: "boom" })).toBe(
      "guideQuestionError"
    );
  });
});
