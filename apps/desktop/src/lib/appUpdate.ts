/** Pure helpers and state types for the Application Update flow. */

export type AppUpdateStatus =
  | "idle"
  | "checking"
  | "up-to-date"
  | "downloading"
  | "installing"
  | "ready"
  | "check-failed"
  | "install-failed"
  | "relaunch-failed";

/**
 * Percentage of the downloaded update payload, clamped to 0-100.
 * Returns 0 while the total size is unknown.
 */
export function appUpdateProgressPercent(
  downloaded: number,
  contentLength: number | null
): number {
  if (!contentLength || contentLength <= 0) return 0;
  const percent = Math.round((downloaded / contentLength) * 100);
  return Math.max(0, Math.min(100, percent));
}

export function appUpdateErrorText(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err) return err;
  return fallback;
}

export function appUpdateBusy(status: AppUpdateStatus): boolean {
  return (
    status === "checking" || status === "downloading" || status === "installing"
  );
}

export function appUpdateModalDismissable(status: AppUpdateStatus): boolean {
  return status === "ready" || status === "install-failed" || status === "relaunch-failed";
}

/** Which action the Retry button should take for a failed update. */
export function appUpdateRetryKind(
  status: AppUpdateStatus
): "relaunch" | "download" | null {
  if (status === "relaunch-failed") return "relaunch";
  if (status === "install-failed") return "download";
  return null;
}
