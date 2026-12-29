import { describe, expect, it } from "vitest";
import {
  appUpdateBusy,
  appUpdateErrorText,
  appUpdateModalDismissable,
  appUpdateProgressPercent,
  appUpdateRetryKind,
} from "./appUpdate";

describe("appUpdateProgressPercent", () => {
  it("returns 0 when the total size is unknown", () => {
    expect(appUpdateProgressPercent(1024, null)).toBe(0);
    expect(appUpdateProgressPercent(1024, 0)).toBe(0);
  });

  it("rounds the downloaded fraction to a whole percent", () => {
    expect(appUpdateProgressPercent(500, 1000)).toBe(50);
    expect(appUpdateProgressPercent(1, 3)).toBe(33);
    expect(appUpdateProgressPercent(2, 3)).toBe(67);
  });

  it("clamps values outside 0-100", () => {
    expect(appUpdateProgressPercent(-10, 1000)).toBe(0);
    expect(appUpdateProgressPercent(2000, 1000)).toBe(100);
  });
});

describe("appUpdateErrorText", () => {
  it("prefers the message of an Error", () => {
    expect(appUpdateErrorText(new Error("network down"), "fallback")).toBe("network down");
  });

  it("uses a non-empty string as-is", () => {
    expect(appUpdateErrorText("signature invalid", "fallback")).toBe("signature invalid");
  });

  it("falls back for empty or structured errors", () => {
    expect(appUpdateErrorText("", "fallback")).toBe("fallback");
    expect(appUpdateErrorText({ code: 500 }, "fallback")).toBe("fallback");
    expect(appUpdateErrorText(new Error(""), "fallback")).toBe("fallback");
  });
});

describe("appUpdateBusy", () => {
  it("is true while checking, downloading or installing", () => {
    expect(appUpdateBusy("checking")).toBe(true);
    expect(appUpdateBusy("downloading")).toBe(true);
    expect(appUpdateBusy("installing")).toBe(true);
  });

  it("is false once idle, done, ready or failed", () => {
    expect(appUpdateBusy("idle")).toBe(false);
    expect(appUpdateBusy("up-to-date")).toBe(false);
    expect(appUpdateBusy("ready")).toBe(false);
    expect(appUpdateBusy("check-failed")).toBe(false);
    expect(appUpdateBusy("install-failed")).toBe(false);
    expect(appUpdateBusy("relaunch-failed")).toBe(false);
  });
});

describe("appUpdateModalDismissable", () => {
  it("only allows dismissing after install or on failure", () => {
    expect(appUpdateModalDismissable("ready")).toBe(true);
    expect(appUpdateModalDismissable("install-failed")).toBe(true);
    expect(appUpdateModalDismissable("relaunch-failed")).toBe(true);
    expect(appUpdateModalDismissable("downloading")).toBe(false);
    expect(appUpdateModalDismissable("installing")).toBe(false);
  });
});


describe("appUpdateRetryKind", () => {
  it("retries only the restart after a relaunch failure and redownloads after install failure", () => {
    expect(appUpdateRetryKind("relaunch-failed")).toBe("relaunch");
    expect(appUpdateRetryKind("install-failed")).toBe("download");
    expect(appUpdateRetryKind("ready")).toBeNull();
    expect(appUpdateRetryKind("idle")).toBeNull();
  });
});
