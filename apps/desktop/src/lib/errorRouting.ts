import { t, type MessageKey } from "@/lib/i18n";
import type { AppError } from "@/types/svn";

export const ERROR_KEY_BY_CODE: Record<string, MessageKey> = {
  BINARY_NOT_FOUND: "errBinaryNotFound",
  SVN_TOO_OLD: "errSvnTooOld",
  KEYCHAIN: "errKeychain",
  NOT_WORKING_COPY: "errNotWorkingCopy",
  WC_LOCKED: "errLocked",
  STORAGE: "errStorage",
  IO: "errIo",
  INVALID_PATH: "errInvalidPath",
  INVALID_REVISION: "errInvalidRevision",
  NO_DIFF_TOOL: "errNoDiffTool",
  NO_MERGE_TOOL: "errNoMergeTool",
  EDITOR_NOT_FOUND: "editorNotFound",
  EDITOR_OPEN_FAILED: "errEditorOpenFailed",
  OPEN_FAILED: "errOpenFailed",
  OPEN_TERMINAL_FAILED: "errOpenTerminalFailed",
  DIFF_TOOL_FAILED: "errDiffToolFailed",
  MERGE_TOOL_FAILED: "errMergeToolFailed",
  XML_PARSE: "errXmlParse",
  WATCHER: "errWatcher",
  ICON: "errIcon",
};

export type RoutedError =
  | { kind: "auth"; vcs: "svn" | "git"; url?: string; message?: string }
  | { kind: "cancelled" }
  | { kind: "message"; message: string };

export function routeAppError(err: unknown): RoutedError {
  const parsed = err as Partial<AppError> | string | null | undefined;
  if (typeof parsed === "object" && parsed) {
    if (parsed.code === "AUTH_REQUIRED") {
      return {
        kind: "auth",
        vcs: "svn",
        url: parsed.url ?? undefined,
        message: parsed.message,
      };
    }
    if (parsed.code === "GIT_AUTH_REQUIRED") {
      return {
        kind: "auth",
        vcs: "git",
        url: parsed.url ?? undefined,
        message: parsed.message,
      };
    }
    if (parsed.code === "CANCELLED") {
      return { kind: "cancelled" };
    }
    const mappedKey = parsed.code ? ERROR_KEY_BY_CODE[parsed.code] : undefined;
    return {
      kind: "message",
      message: mappedKey ? t(mappedKey) : parsed.message || t("opFailed"),
    };
  }
  return {
    kind: "message",
    message: typeof parsed === "string" && parsed ? parsed : t("opFailed"),
  };
}
