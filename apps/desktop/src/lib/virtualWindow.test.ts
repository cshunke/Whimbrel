import { describe, expect, it } from "vitest";
import {
  captureScrollAnchor,
  computeVariableWindow,
  computeVirtualWindow,
  scrollOffsetForAnchor,
  scrollOffsetForRow,
  scrollTopToRevealRow,
} from "./virtualWindow";

describe("computeVirtualWindow", () => {
  it("returns the full range without spacers at or below the threshold", () => {
    expect(computeVirtualWindow(0, 0, 600, 20, 30, 200)).toEqual({
      start: 0,
      end: 0,
      topPad: 0,
      bottomPad: 0,
    });
    expect(computeVirtualWindow(120, 500, 600, 20, 30, 200)).toEqual({
      start: 0,
      end: 120,
      topPad: 0,
      bottomPad: 0,
    });
  });

  it("slices a 10,000-line diff at the top with accurate bottom spacer", () => {
    const win = computeVirtualWindow(10_000, 0, 600, 20, 30, 200);
    expect(win.start).toBe(0);
    expect(win.end).toBe(60);
    expect(win.topPad).toBe(0);
    expect(win.bottomPad).toBe((10_000 - 60) * 20);
  });

  it("tracks middle scroll positions with overscan on both sides", () => {
    const win = computeVirtualWindow(10_000, 100_000, 600, 20, 30, 200);
    expect(win.start).toBe(4970);
    expect(win.end).toBe(5060);
    expect(win.topPad).toBe(4970 * 20);
    expect(win.bottomPad).toBe((10_000 - 5060) * 20);
  });

  it("clamps safely when scrolled past the bottom or given negative scrollTop", () => {
    const top = computeVirtualWindow(1_000, -100, 400, 36, 15, 120);
    expect(top.start).toBe(0);
    expect(top.topPad).toBe(0);

    const bottom = computeVirtualWindow(1_000, 999_999, 400, 36, 15, 120);
    // visibleCount = ceil(400/36) = 12, maxFirst = 988, start = 973, end = 1000
    expect(bottom.start).toBe(973);
    expect(bottom.end).toBe(1_000);
    expect(bottom.bottomPad).toBe(0);
  });
});

describe("computeVariableWindow", () => {
  it("falls back to the full range with zero spacers at or below the threshold", () => {
    expect(computeVariableWindow(0, 0, 600, [], 20, 30, 200)).toEqual({
      start: 0,
      end: 0,
      topPad: 0,
      bottomPad: 0,
      totalHeight: 0,
    });
    expect(computeVariableWindow(120, 500, 600, [], 20, 30, 200)).toEqual({
      start: 0,
      end: 120,
      topPad: 0,
      bottomPad: 0,
      totalHeight: 2400,
    });
  });

  it("uses cached heights where measured and the estimate for unmeasured rows", () => {
    const heights: Array<number | undefined> = [30, undefined, 50, undefined];
    // Row offsets: 0-30, 30-50, 50-100, 100-120. Viewport [0, 60) covers rows 0-2.
    const win = computeVariableWindow(4, 0, 60, heights, 20, 0, 0);
    expect(win).toEqual({ start: 0, end: 3, topPad: 0, bottomPad: 20, totalHeight: 120 });
  });

  it("applies overscan around the visible range and keeps spacers exact", () => {
    // Ten 20px rows: viewport [0, 100) covers rows 0-4; overscan 2 adds rows 5-6.
    const top = computeVariableWindow(10, 0, 100, [], 20, 2, 0);
    expect(top).toEqual({ start: 0, end: 7, topPad: 0, bottomPad: 60, totalHeight: 200 });

    // Scroll to 100: rows 5-9 are visible; overscan 2 adds rows 3-4.
    const bottom = computeVariableWindow(10, 100, 100, [], 20, 2, 0);
    expect(bottom).toEqual({ start: 3, end: 10, topPad: 60, bottomPad: 0, totalHeight: 200 });
  });

  it("computes spacers from a mix of cached and estimated heights in the middle", () => {
    const heights: Array<number | undefined> = [10, 20, 30, 40, 50];
    // Offsets: rows 0-4 = 0, 10, 30, 60, 100, total 150.
    // Scroll 70, viewport 60 => [70, 130) intersects rows 3 and 4; overscan 1 => rows 2-4.
    const win = computeVariableWindow(5, 70, 60, heights, 20, 1, 0);
    expect(win).toEqual({ start: 2, end: 5, topPad: 30, bottomPad: 0, totalHeight: 150 });
  });

  it("clamps negative scroll and past-bottom scroll positions", () => {
    const heights = [30, undefined, 50, undefined];
    const top = computeVariableWindow(4, -80, 60, heights, 20, 0, 0);
    expect(top).toMatchObject({ start: 0, end: 3, topPad: 0 });

    // total = 120, max scroll = 60; viewport [60, 120) covers rows 2 and 3.
    const bottom = computeVariableWindow(4, 9_999, 60, heights, 20, 0, 0);
    expect(bottom).toEqual({ start: 2, end: 4, topPad: 50, bottomPad: 0, totalHeight: 120 });
  });

  it("ignores stale cached heights and clamps when the total shrinks", () => {
    // Total shrinks to 2 rows even though four heights are still cached.
    const shrunk = computeVariableWindow(2, 9_999, 60, [40, 10, 99, 99], 20, 0, 0);
    expect(shrunk).toEqual({ start: 0, end: 2, topPad: 0, bottomPad: 0, totalHeight: 50 });

    // Three 10px rows no longer fill the viewport; every previous index is out of range.
    const clamped = computeVariableWindow(3, 500, 100, [10, 10, 10, 10, 10], 20, 5, 0);
    expect(clamped).toEqual({ start: 0, end: 3, topPad: 0, bottomPad: 0, totalHeight: 30 });
  });
});

describe("scrollOffsetForRow", () => {
  it("sums cached heights and estimates before the target row", () => {
    const heights = [undefined, 45, 35];
    expect(scrollOffsetForRow(0, 3, heights, 20)).toBe(0);
    expect(scrollOffsetForRow(1, 3, heights, 20)).toBe(20);
    expect(scrollOffsetForRow(2, 3, heights, 20)).toBe(65);
  });

  it("clamps target indices so hunk jumps stay in range", () => {
    const heights = [undefined, 45];
    expect(scrollOffsetForRow(-5, 2, heights, 20)).toBe(0);
    expect(scrollOffsetForRow(99, 2, heights, 20)).toBe(20);
    expect(scrollOffsetForRow(1, 0, heights, 20)).toBe(0);
  });
});

describe("scroll anchors", () => {
  it("captures the row and in-row offset at the top of the viewport", () => {
    const heights = [20, 30, 50];
    // Row 1 spans offsets 20-50, so scrollTop 45 is 25px into row 1.
    expect(captureScrollAnchor(45, 3, heights, 20)).toEqual({ index: 1, offset: 25 });
    expect(captureScrollAnchor(-10, 3, heights, 20)).toEqual({ index: 0, offset: 0 });
  });

  it("restores the same visual anchor after earlier rows remeasure", () => {
    const anchor = captureScrollAnchor(45, 3, [undefined, undefined, undefined], 20);
    expect(anchor).toEqual({ index: 2, offset: 5 });
    // Rows 0 and 1 grow from estimates to measured heights.
    expect(scrollOffsetForAnchor(anchor, 3, [35, 45, 50], 20)).toBe(35 + 45 + 5);
  });

  it("clamps anchors safely when the row list shrinks", () => {
    const anchor = captureScrollAnchor(120, 5, [20, 20, 20, 20, 20], 20);
    expect(anchor).toEqual({ index: 4, offset: 20 });
    expect(scrollOffsetForAnchor(anchor, 3, [10, 10, 10], 20)).toBe(30);
    expect(scrollOffsetForAnchor({ index: 1, offset: 999 }, 3, [10, 10, 10], 20)).toBe(20);
    expect(scrollOffsetForAnchor({ index: 5, offset: 5 }, 2, [15, 15], 20)).toBe(20);
  });
});

describe("scrollTopToRevealRow", () => {
  it("leaves the scroll position unchanged when the row is already visible", () => {
    // 100 rows of 36px, viewport 360px. Row 4 spans 144-180 and is fully inside [108, 468).
    expect(scrollTopToRevealRow(4, 100, 108, 360, 36)).toBe(108);
  });

  it("scrolls down just enough to align an offscreen row's bottom with the viewport", () => {
    // Row 11 spans 396-432; viewport [0, 360) does not contain it.
    expect(scrollTopToRevealRow(11, 100, 0, 360, 36)).toBe(72);
  });

  it("scrolls up just enough to align an offscreen row's top with the viewport", () => {
    // Row 5 spans 180-216; viewport [720, 1080) is below it.
    expect(scrollTopToRevealRow(5, 100, 720, 360, 36)).toBe(180);
  });

  it("clamps scroll to zero when the list is shorter than the viewport", () => {
    // Two rows total 72px, viewport 360px, stale scrollTop 10 from before the list shrank.
    expect(scrollTopToRevealRow(0, 2, 10, 360, 36)).toBe(0);
    expect(scrollTopToRevealRow(1, 2, 10, 360, 36)).toBe(0);
  });

  it("clamps out-of-range row indices to the list bounds", () => {
    // Negative index behaves like the first row.
    expect(scrollTopToRevealRow(-3, 10, 360, 360, 36)).toBe(0);
    // Index beyond the end behaves like the last row (top 324, bottom 360) with a 200px viewport.
    expect(scrollTopToRevealRow(999, 10, 0, 200, 36)).toBe(160);
  });

  it("returns zero for an empty list or invalid row height", () => {
    expect(scrollTopToRevealRow(0, 0, 50, 360, 36)).toBe(0);
    expect(scrollTopToRevealRow(2, 10, 50, 360, 0)).toBe(0);
  });
});
