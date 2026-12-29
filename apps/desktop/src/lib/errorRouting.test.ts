import { describe, expect, it } from "vitest";
import { t } from "@/lib/i18n";
import { routeAppError } from "./errorRouting";

describe("routeAppError", () => {
  it("routes AUTH_REQUIRED and CANCELLED to their dedicated branches", () => {
    expect(
      routeAppError({ code: "AUTH_REQUIRED", url: "https://svn.example.com/repo", message: "401" })
    ).toEqual({
      kind: "auth",
      url: "https://svn.example.com/repo",
      message: "401",
    });
    expect(routeAppError({ code: "CANCELLED", message: "stopped" })).toEqual({ kind: "cancelled" });
  });

  it("maps known stable error codes to localized messages and falls back cleanly", () => {
    expect(routeAppError({ code: "EDITOR_NOT_FOUND", message: "raw" })).toEqual({
      kind: "message",
      message: t("editorNotFound"),
    });
    expect(routeAppError({ code: "UNKNOWN_CODE", message: "custom failure" })).toEqual({
      kind: "message",
      message: "custom failure",
    });
    expect(routeAppError("plain string error")).toEqual({
      kind: "message",
      message: "plain string error",
    });
  });
});
