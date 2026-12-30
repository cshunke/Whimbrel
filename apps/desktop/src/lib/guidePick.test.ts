import { describe, expect, it } from "vitest";
import {
  GUIDE_TARGET_SELECTOR,
  guideContextFromElement,
  guidePickQuestionKey,
  type GuidePickElement,
} from "./guidePick";

type FakeElement = GuidePickElement & { parentElement: FakeElement | null };

function el(
  attrs: Record<string, string>,
  parent: FakeElement | null = null
): FakeElement {
  const node: FakeElement = {
    parentElement: parent,
    getAttribute: (name) => attrs[name] ?? null,
    closest: (selector: string) => {
      if (selector !== GUIDE_TARGET_SELECTOR) return null;
      const annotated = Object.keys(attrs).some((name) => name.startsWith("data-guide-"));
      if (annotated) return node;
      return parent?.closest(selector) ?? null;
    },
  };
  return node;
}

describe("guideContextFromElement", () => {
  it("returns null when the clicked element has no annotated ancestor", () => {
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
});

describe("guidePickQuestionKey", () => {
  it("maps the picked target to its question template", () => {
    expect(guidePickQuestionKey({ view: "svn-changes" })).toBe("guideQuestionView");
    expect(guidePickQuestionKey({ control: "op-update" })).toBe("guideQuestionControl");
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
