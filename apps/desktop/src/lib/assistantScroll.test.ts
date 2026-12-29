import { describe, expect, it } from "vitest";
import { isNearBottom, NEAR_BOTTOM_THRESHOLD_PX } from "./assistantScroll";

describe("isNearBottom", () => {
  it("uses a 40 px threshold at the boundary", () => {
    expect(NEAR_BOTTOM_THRESHOLD_PX).toBe(40);
    expect(
      isNearBottom({ scrollTop: 660, clientHeight: 300, scrollHeight: 1000 })
    ).toBe(true);
    expect(
      isNearBottom({ scrollTop: 659, clientHeight: 300, scrollHeight: 1000 })
    ).toBe(false);
  });

  it("treats clamped bottom values and overscroll as near the bottom, overscroll at the top as away", () => {
    expect(
      isNearBottom({ scrollTop: 700, clientHeight: 300, scrollHeight: 1000 })
    ).toBe(true);
    expect(
      isNearBottom({ scrollTop: 760, clientHeight: 300, scrollHeight: 1000 })
    ).toBe(true);
    expect(
      isNearBottom({ scrollTop: 0, clientHeight: 300, scrollHeight: 1000 })
    ).toBe(false);
    expect(
      isNearBottom({ scrollTop: -25, clientHeight: 300, scrollHeight: 1000 })
    ).toBe(false);
  });

  it("treats content shorter than the viewport as near the bottom", () => {
    expect(
      isNearBottom({ scrollTop: 0, clientHeight: 400, scrollHeight: 120 })
    ).toBe(true);
    expect(
      isNearBottom({ scrollTop: 0, clientHeight: 400, scrollHeight: 400 })
    ).toBe(true);
  });

  it("treats a zero-height viewport as near the bottom", () => {
    expect(
      isNearBottom({ scrollTop: 0, clientHeight: 0, scrollHeight: 500 })
    ).toBe(true);
    expect(
      isNearBottom({ scrollTop: 0, clientHeight: 0, scrollHeight: 0 })
    ).toBe(true);
  });
});
