import { describe, expect, it } from "vitest";
import {
  clampContextMenuPosition,
  contextMenuAnchorPoint,
  contextMenuOpenSource,
  isContextMenuKeyEvent,
  isKeyboardContextMenu,
  isMenuNavigationKey,
  nextMenuItemIndex,
} from "./contextMenu";

const viewport = { width: 1000, height: 800 };
const size = { width: 200, height: 300 };

describe("contextMenuAnchorPoint", () => {
  it("keeps a point anchor as-is", () => {
    expect(contextMenuAnchorPoint({ x: 40, y: 60 })).toEqual({ x: 40, y: 60 });
  });

  it("anchors a rect at its bottom-left corner", () => {
    expect(
      contextMenuAnchorPoint({ left: 10, top: 20, right: 110, bottom: 50 })
    ).toEqual({ x: 10, y: 50 });
  });

  it("falls back to the rect top when bottom is missing", () => {
    expect(contextMenuAnchorPoint({ left: 12, top: 30 })).toEqual({ x: 12, y: 30 });
  });

  it("treats a DOMRect-like anchor as a rect even though it exposes x/y aliases", () => {
    const domRectLike = { x: 70, y: 10, left: 20, top: 40, right: 120, bottom: 110, width: 100, height: 70 };
    expect(contextMenuAnchorPoint(domRectLike)).toEqual({ x: 20, y: 110 });
  });
});

describe("clampContextMenuPosition", () => {
  it("leaves a menu opened inside the viewport untouched", () => {
    expect(clampContextMenuPosition({ x: 120, y: 140 }, size, viewport)).toEqual({
      left: 120,
      top: 140,
    });
  });

  it("clamps a menu opened near the right and bottom edges", () => {
    expect(clampContextMenuPosition({ x: 980, y: 780 }, size, viewport)).toEqual({
      left: 792,
      top: 492,
    });
  });

  it("clamps negative anchors to the viewport margin", () => {
    expect(clampContextMenuPosition({ x: -20, y: -5 }, size, viewport)).toEqual({
      left: 8,
      top: 8,
    });
  });

  it("pins an oversized menu to the margin so the top-left stays visible", () => {
    expect(
      clampContextMenuPosition({ x: 400, y: 400 }, { width: 1200, height: 900 }, viewport)
    ).toEqual({ left: 8, top: 8 });
  });

  it("clamps a rect anchor using its bottom-left point", () => {
    expect(
      clampContextMenuPosition(
        { left: 900, top: 100, right: 990, bottom: 700 },
        size,
        viewport
      )
    ).toEqual({ left: 792, top: 492 });
  });

  it("honors a custom margin", () => {
    expect(clampContextMenuPosition({ x: 999, y: 799 }, size, viewport, 16)).toEqual({
      left: 784,
      top: 484,
    });
  });
});

describe("nextMenuItemIndex", () => {
  it("moves down and up through items", () => {
    expect(nextMenuItemIndex(0, 4, "ArrowDown")).toBe(1);
    expect(nextMenuItemIndex(2, 4, "ArrowUp")).toBe(1);
  });

  it("wraps around at both ends", () => {
    expect(nextMenuItemIndex(3, 4, "ArrowDown")).toBe(0);
    expect(nextMenuItemIndex(0, 4, "ArrowUp")).toBe(3);
  });

  it("starts at the first item on down and the last item on up when nothing is focused", () => {
    expect(nextMenuItemIndex(-1, 4, "ArrowDown")).toBe(0);
    expect(nextMenuItemIndex(-1, 4, "ArrowUp")).toBe(3);
  });

  it("jumps to the first and last items with Home and End", () => {
    expect(nextMenuItemIndex(2, 4, "Home")).toBe(0);
    expect(nextMenuItemIndex(0, 4, "End")).toBe(3);
  });

  it("returns -1 for an empty menu", () => {
    expect(nextMenuItemIndex(-1, 0, "ArrowDown")).toBe(-1);
  });
});

describe("isMenuNavigationKey", () => {
  it("accepts only the four menu navigation keys", () => {
    expect(isMenuNavigationKey("ArrowDown")).toBe(true);
    expect(isMenuNavigationKey("ArrowUp")).toBe(true);
    expect(isMenuNavigationKey("Home")).toBe(true);
    expect(isMenuNavigationKey("End")).toBe(true);
    expect(isMenuNavigationKey("Enter")).toBe(false);
    expect(isMenuNavigationKey("Tab")).toBe(false);
  });
});

describe("isContextMenuKeyEvent", () => {
  it("recognizes the ContextMenu key and Shift+F10", () => {
    expect(isContextMenuKeyEvent({ key: "ContextMenu", shiftKey: false })).toBe(true);
    expect(isContextMenuKeyEvent({ key: "F10", shiftKey: true })).toBe(true);
  });

  it("ignores F10 without Shift and ordinary keys", () => {
    expect(isContextMenuKeyEvent({ key: "F10", shiftKey: false })).toBe(false);
    expect(isContextMenuKeyEvent({ key: "Enter", shiftKey: true })).toBe(false);
  });
});

describe("context menu open source", () => {
  it("treats a pointer right-click as a point anchor", () => {
    const event = { button: 2, clientX: 320, clientY: 240 };
    expect(isKeyboardContextMenu(event)).toBe(false);
    expect(contextMenuOpenSource(event)).toEqual({
      anchor: { x: 320, y: 240 },
      keyboard: false,
    });
  });

  it("treats a keyboard contextmenu event as a rect anchor on the target", () => {
    const target = {
      getBoundingClientRect: () => ({ left: 40, top: 60, right: 140, bottom: 90 }),
    };
    const event = { button: 0, clientX: 0, clientY: 0, currentTarget: target };
    expect(isKeyboardContextMenu(event)).toBe(true);
    expect(contextMenuOpenSource(event)).toEqual({
      anchor: { left: 40, top: 60, right: 140, bottom: 90 },
      keyboard: true,
    });
  });

  it("keeps macOS ctrl+click anchored at the pointer instead of treating it as keyboard", () => {
    const event = { button: 0, clientX: 140, clientY: 220 };
    expect(isKeyboardContextMenu(event)).toBe(false);
    expect(contextMenuOpenSource(event)).toEqual({
      anchor: { x: 140, y: 220 },
      keyboard: false,
    });
  });

  it("treats a right-click at the origin as a pointer open", () => {
    const event = { button: 2, clientX: 0, clientY: 0 };
    expect(isKeyboardContextMenu(event)).toBe(false);
  });

  it("falls back to the event point when a keyboard open has no rect", () => {
    const event = { button: 0, clientX: 0, clientY: 0, target: null };
    expect(contextMenuOpenSource(event)).toEqual({
      anchor: { x: 0, y: 0 },
      keyboard: true,
    });
  });
});
