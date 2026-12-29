import { describe, expect, it } from "vitest";
import { applyAppearanceCssVars, resolveAppIconVariant, resolveRootFontPx } from "./appearance";

describe("appearance module", () => {
  it("resolves app icon variant from explicit override or theme", () => {
    expect(resolveAppIconVariant({ iconStyle: "light" }, true)).toBe("light");
    expect(resolveAppIconVariant({ iconStyle: "dark" }, false)).toBe("dark");
    expect(resolveAppIconVariant({ iconStyle: "auto" }, true)).toBe("dark");
    expect(resolveAppIconVariant({ iconStyle: "auto" }, false)).toBe("light");
  });

  it("maps UI font size presets to root rem scale", () => {
    expect(resolveRootFontPx(13)).toBe(15);
    expect(resolveRootFontPx(14)).toBe(16.5);
    expect(resolveRootFontPx(15)).toBe(18);
  });

  it("applies CSS variables consistently for light and dark themes", () => {
    const vars = new Map<string, string>();
    const target = {
      setProperty: (k: string, v: string) => vars.set(k, v),
    } as unknown as CSSStyleDeclaration;

    applyAppearanceCssVars(
      { accentColor: "emerald", uiFontSize: 13, fontSize: 11, codeLineHeight: 1.35 },
      true,
      target
    );
    expect(vars.get("--accent")).toBe("#10b981");
    expect(vars.get("--border-accent")).toBe("rgba(16, 185, 129, 0.40)");
    expect(vars.get("--ui-root-size")).toBe("15px");
    expect(vars.get("--code-font-size")).toBe("11px");
    expect(vars.get("--code-line-height")).toBe("1.35");
  });
});
