import { describe, expect, it } from "vitest";
import { computeVirtualWindow } from "./virtualWindow";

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
