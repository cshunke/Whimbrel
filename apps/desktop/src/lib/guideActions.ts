/**
 * Frontend whitelist of Guide action ids. Only actions listed here can be
 * returned by Guide and rendered as a "去做" button.
 */
export const GUIDE_ACTION_IDS: string[] = [
  "open-commit-dialog",
  "update-workspace",
  "cleanup-workspace",
  "open-branch-dialog",
  "open-ai-settings",
  "open-changes-view",
  "open-log-view",
  "open-blame-view",
  "open-repo-view",
];

export function isGuideActionAllowed(id: string | null | undefined): boolean {
  return Boolean(id && GUIDE_ACTION_IDS.includes(id));
}
