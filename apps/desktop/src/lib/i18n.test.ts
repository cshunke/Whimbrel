import { afterEach, expect, it } from "vitest";
import { getAppLocale, setAppLocale, t } from "./i18n";

const previous = getAppLocale();
afterEach(() => setAppLocale(previous));

it("substitutes parameters in one pass without interpreting replacement patterns", () => {
  setAppLocale("en-US");
  expect(t("completed", { action: "$& {n} $'" })).toBe("$& {n} $' completed");
  expect(t("completed", { action: "done", extra: "x" })).toBe("done completed");
});

it.each(["wcNoMatches", "wcClearFilters", "aiAssistantJumpToLatest", "aiShowDetail", "aiHideDetail", "checkout", "gitSignInWith", "gitOAuthFailed"] as const)(
  "provides distinct en-US and zh-CN copy for %s",
  (key) => {
    setAppLocale("en-US");
    const en = t(key);
    setAppLocale("zh-CN");
    const zh = t(key);
    expect(en).not.toBe(key);
    expect(zh).not.toBe(key);
    expect(zh).not.toBe(en);
  }
);
