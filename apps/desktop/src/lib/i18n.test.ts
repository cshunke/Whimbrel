import { afterEach, expect, it } from "vitest";
import { getAppLocale, setAppLocale, t } from "./i18n";

const previous = getAppLocale();
afterEach(() => setAppLocale(previous));

it("substitutes parameters in one pass without interpreting replacement patterns", () => {
  setAppLocale("en-US");
  expect(t("completed", { action: "$& {n} $'" })).toBe("$& {n} $' completed");
  expect(t("completed", { action: "done", extra: "x" })).toBe("done completed");
});
