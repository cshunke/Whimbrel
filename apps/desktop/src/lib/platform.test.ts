import { expect, it } from "vitest";
import { isMacPlatform, modifierSymbols } from "./platform";

it("detects macOS from navigator platform or user agent", () => {
  expect(isMacPlatform({ platform: "MacIntel", userAgent: "Mozilla/5.0" })).toBe(true);
  expect(isMacPlatform({ platform: "", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)" })).toBe(
    true
  );
  expect(isMacPlatform({ platform: "Win32", userAgent: "Mozilla/5.0 (Windows NT 10.0)" })).toBe(
    false
  );
  expect(isMacPlatform({ platform: "Linux x86_64", userAgent: "Mozilla/5.0 (X11; Linux x86_64)" })).toBe(
    false
  );
  expect(isMacPlatform(null)).toBe(false);
});

it("returns platform-appropriate modifier and shift symbols", () => {
  expect(modifierSymbols({ platform: "MacIntel" })).toEqual({ mod: "⌘", shift: "⇧", modShift: "⌘⇧" });
  expect(modifierSymbols({ platform: "Win32" })).toEqual({
    mod: "Ctrl",
    shift: "Shift",
    modShift: "Ctrl+Shift+",
  });
  expect(modifierSymbols({ platform: "Linux x86_64" })).toEqual({
    mod: "Ctrl",
    shift: "Shift",
    modShift: "Ctrl+Shift+",
  });
});
