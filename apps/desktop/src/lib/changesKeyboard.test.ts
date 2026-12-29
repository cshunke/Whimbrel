import { describe, expect, it } from "vitest";
import {
  isInteractiveTarget,
  isTextEntryTarget,
  resolveChangesListKey,
  resolveGitChangeSelection,
  type GitChangeEntry,
  type KeyboardTargetLike,
} from "./changesKeyboard";

function entry(
  file: string,
  conflicted = false,
  source: GitChangeEntry["source"] = "working"
): GitChangeEntry {
  return { source, file, conflicted };
}

describe("resolveGitChangeSelection", () => {
  const normal = [entry("a.ts"), entry("b.ts"), entry("c.ts")];

  it("selects the first entry on ArrowDown and the last on ArrowUp when nothing is selected", () => {
    expect(resolveGitChangeSelection(normal, null, "next")).toEqual(entry("a.ts"));
    expect(resolveGitChangeSelection(normal, null, "previous")).toEqual(entry("c.ts"));
  });

  it("moves to the adjacent entry and reports no move past either end", () => {
    expect(resolveGitChangeSelection(normal, { source: "working", file: "a.ts" }, "next")).toEqual(
      entry("b.ts")
    );
    expect(resolveGitChangeSelection(normal, { source: "working", file: "b.ts" }, "previous")).toEqual(
      entry("a.ts")
    );
    expect(resolveGitChangeSelection(normal, { source: "working", file: "a.ts" }, "previous")).toBeNull();
    expect(resolveGitChangeSelection(normal, { source: "working", file: "c.ts" }, "next")).toBeNull();
  });

  it("moves across the working and staged groups", () => {
    const mixed = [entry("a.ts"), entry("b.ts", false, "staged")];
    expect(
      resolveGitChangeSelection(mixed, { source: "working", file: "a.ts" }, "next")
    ).toEqual(entry("b.ts", false, "staged"));
    expect(
      resolveGitChangeSelection(mixed, { source: "staged", file: "b.ts" }, "previous")
    ).toEqual(entry("a.ts"));
  });

  it("skips over conflicted entries in both directions", () => {
    const withConflict = [entry("a.ts"), entry("b.ts", true), entry("c.ts")];
    expect(
      resolveGitChangeSelection(withConflict, { source: "working", file: "a.ts" }, "next")
    ).toEqual(entry("c.ts"));
    expect(
      resolveGitChangeSelection(withConflict, { source: "working", file: "c.ts" }, "previous")
    ).toEqual(entry("a.ts"));
  });

  it("finds the first selectable entry when the nearest rows are conflicted", () => {
    expect(
      resolveGitChangeSelection([entry("a.ts", true), entry("b.ts")], null, "next")
    ).toEqual(entry("b.ts"));
    expect(
      resolveGitChangeSelection([entry("a.ts"), entry("b.ts", true)], null, "previous")
    ).toEqual(entry("a.ts"));
  });

  it("returns null when every entry is conflicted", () => {
    expect(resolveGitChangeSelection([entry("a.ts", true)], null, "next")).toBeNull();
    expect(resolveGitChangeSelection([entry("a.ts", true)], null, "previous")).toBeNull();
  });

  it("returns null for an empty list", () => {
    expect(resolveGitChangeSelection([], null, "next")).toBeNull();
  });
});

describe("isTextEntryTarget", () => {
  it("recognizes text inputs, textareas, and contentEditable elements", () => {
    expect(isTextEntryTarget({ tagName: "INPUT" })).toBe(true);
    expect(isTextEntryTarget({ tagName: "input", type: "search" })).toBe(true);
    expect(isTextEntryTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTextEntryTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
  });

  it("does not treat buttons or checkbox inputs as text entry", () => {
    expect(isTextEntryTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isTextEntryTarget({ tagName: "INPUT", type: "checkbox" })).toBe(false);
    expect(isTextEntryTarget({ tagName: "DIV" })).toBe(false);
    expect(isTextEntryTarget(null)).toBe(false);
  });
});

describe("isInteractiveTarget", () => {
  it("recognizes buttons, links, checkboxes, form controls, and interactive roles", () => {
    expect(isInteractiveTarget({ tagName: "BUTTON" })).toBe(true);
    expect(isInteractiveTarget({ tagName: "A" })).toBe(true);
    expect(isInteractiveTarget({ tagName: "INPUT", type: "checkbox" })).toBe(true);
    expect(isInteractiveTarget({ tagName: "SELECT" })).toBe(true);
    expect(isInteractiveTarget({ tagName: "DIV", role: "button" })).toBe(true);
    expect(isInteractiveTarget({ tagName: "DIV", role: "checkbox" })).toBe(true);
    expect(isInteractiveTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
  });

  it("does not treat plain containers or null as interactive", () => {
    expect(isInteractiveTarget({ tagName: "DIV" })).toBe(false);
    expect(isInteractiveTarget({ tagName: "BODY" })).toBe(false);
    expect(isInteractiveTarget(null)).toBe(false);
  });
});

describe("resolveChangesListKey", () => {
  const button: KeyboardTargetLike = { tagName: "BUTTON" };
  const textInput: KeyboardTargetLike = { tagName: "INPUT", type: "text" };
  const checkbox: KeyboardTargetLike = { tagName: "INPUT", type: "checkbox" };

  it("closes an open context menu on Escape before any target or modal consideration", () => {
    expect(resolveChangesListKey("Escape", textInput, { contextMenuOpen: true })).toBe(
      "close-context-menu"
    );
    expect(resolveChangesListKey("Escape", button, { contextMenuOpen: true })).toBe(
      "close-context-menu"
    );
    expect(resolveChangesListKey("Escape", { tagName: "DIV" }, { contextMenuOpen: false })).toBeNull();
  });

  it("navigates with arrows when focus is on a button or checkbox", () => {
    expect(resolveChangesListKey("ArrowDown", button)).toBe("next");
    expect(resolveChangesListKey("ArrowUp", button)).toBe("previous");
    expect(resolveChangesListKey("ArrowDown", checkbox)).toBe("next");
    expect(resolveChangesListKey("ArrowUp", null)).toBe("previous");
  });

  it("leaves arrows to text-entry and native select controls", () => {
    expect(resolveChangesListKey("ArrowDown", textInput)).toBeNull();
    expect(resolveChangesListKey("ArrowUp", { tagName: "TEXTAREA" })).toBeNull();
    expect(resolveChangesListKey("ArrowDown", { tagName: "DIV", isContentEditable: true })).toBeNull();
    expect(resolveChangesListKey("ArrowDown", { tagName: "SELECT" })).toBeNull();
  });

  it("toggles the selected file on Space only when focus is not interactive", () => {
    expect(resolveChangesListKey(" ", { tagName: "DIV" })).toBe("toggle");
    expect(resolveChangesListKey(" ", null)).toBe("toggle");
    expect(resolveChangesListKey(" ", button)).toBeNull();
    expect(resolveChangesListKey(" ", { tagName: "A" })).toBeNull();
    expect(resolveChangesListKey(" ", checkbox)).toBeNull();
    expect(resolveChangesListKey(" ", { tagName: "DIV", role: "menuitem" })).toBeNull();
  });

  it("ignores unrelated keys", () => {
    expect(resolveChangesListKey("Enter", button)).toBeNull();
    expect(resolveChangesListKey("a", { tagName: "DIV" })).toBeNull();
  });
});
