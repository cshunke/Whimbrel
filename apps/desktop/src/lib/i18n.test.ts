import { afterEach, expect, it } from "vitest";
import { getAppLocale, getMessageCatalog, setAppLocale, t } from "./i18n";

const previous = getAppLocale();
afterEach(() => setAppLocale(previous));

it("substitutes parameters in one pass without interpreting replacement patterns", () => {
  setAppLocale("en-US");
  expect(t("completed", { action: "$& {n} $'" })).toBe("$& {n} $' completed");
  expect(t("completed", { action: "done", extra: "x" })).toBe("done completed");
});

it("renders platform-appropriate shortcut modifiers", () => {
  setAppLocale("en-US");
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  try {
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { platform: "Win32", userAgent: "Windows" },
    });
    expect(t("settingsTip")).toBe("Settings (Ctrl,)");
    expect(t("gitCommitTip")).toBe("Open commit dialog (Ctrl+Shift+K)");

    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { platform: "MacIntel", userAgent: "Macintosh" },
    });
    expect(t("settingsTip")).toBe("Settings (⌘,)");
    expect(t("gitCommitTip")).toBe("Open commit dialog (⌘⇧K)");
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else delete (globalThis as { navigator?: unknown }).navigator;
  }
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

it("keeps en-US and zh-CN message catalogs in parity", () => {
  const en = getMessageCatalog("en-US");
  const zh = getMessageCatalog("zh-CN");
  expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
  for (const key of Object.keys(en)) {
    expect(en[key], `en-US:${key}`).toBeTruthy();
    expect(zh[key], `zh-CN:${key}`).toBeTruthy();
  }
});

it.each([
  "guideTitle",
  "guideOpen",
  "guidePickHint",
  "guideFollowUpPlaceholder",
  "guideFollowUpSend",
  "guideOpenTip",
  "guideThinking",
  "guideUnknown",
  "guideActionConfirmDesc",
  "guideQuestionView",
  "guideQuestionClickedControl",
  "guideQuestionOperation",
  "guideQuestionError",
  "guideQuestionEmpty",
  "guideQuestionCommand",
  "aiMergeBtn",
  "aiMergeTitle",
  "aiMergeApply",
  "resolveConflictsTitle",
  "conflictComparisonMineTheirs",
  "conflictSideMissing",
  "conflictActionMineConflict",
  "confirmTitleResolveBase",
  "conflictPropertyNoDescription",
  "conflictTreeAction",
  "commitConflictGuardTitle",
  "commitResolveConflictsBtn",
  "confirmTitleResolveManual",
  "conflictManualApply",
  "conflictComparisonManual",
  "conflictManualMarkersNotice",
  "diffFind",
  "gitSigningLabel",
] as const)("provides distinct en-US and zh-CN Guide/AI merge copy for %s", (key) => {
  setAppLocale("en-US");
  const en = t(key);
  setAppLocale("zh-CN");
  const zh = t(key);
  expect(en).not.toBe(key);
  expect(zh).not.toBe(key);
  expect(zh).not.toBe(en);
});
