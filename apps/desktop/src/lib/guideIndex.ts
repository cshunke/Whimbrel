import type { GuideEntry } from "./guideTypes";
import { GUIDE_COMMAND_ENTRIES } from "./guideCommands";
import { GUIDE_CORE_ENTRIES } from "./guideIndexCore";
import { GUIDE_SVN_ENTRIES } from "./guideIndexSvn";
import { GUIDE_GIT_ENTRIES } from "./guideIndexGit";
import { GUIDE_SHARED_ENTRIES } from "./guideIndexShared";

export const GUIDE_INDEX: GuideEntry[] = [
  ...GUIDE_CORE_ENTRIES,
  ...GUIDE_SVN_ENTRIES,
  ...GUIDE_GIT_ENTRIES,
  ...GUIDE_SHARED_ENTRIES,
  ...GUIDE_COMMAND_ENTRIES,
];

export { findGuideCommandEntry } from "./guideCommands";

export function findGuideEntry(id: string): GuideEntry | undefined {
  return GUIDE_INDEX.find((entry) => entry.id === id);
}

/** Map the active workspace tab to a VCS-agnostic Guide context id. */
export function activeGuideView(isGit: boolean, tab: string): string {
  if (isGit) {
    if (tab === "history") return "git-history";
    if (tab === "blame") return "git-blame";
    return "git-changes";
  }
  if (tab === "log") return "svn-log";
  if (tab === "blame") return "svn-blame";
  if (tab === "repo") return "svn-repo";
  return "svn-changes";
}

export interface GuideSelectionContext {
  view?: string | null;
  dialog?: string | null;
  control?: string | null;
  surface?: string | null;
  commandEntryId?: string | null;
  vcs?: "svn" | "git" | null;
}

/**
 * Trim the feature index to the current interface: universal concepts, the active
 * view/dialog/surface, the selected control, and its related Operation.
 */
export function selectGuideEntries(
  context: GuideSelectionContext,
  index: GuideEntry[] = GUIDE_INDEX
): GuideEntry[] {
  const active = new Set(
    [context.view, context.dialog, context.surface].filter(
      (value): value is string => Boolean(value)
    )
  );
  const selectedIds = new Set(
    [context.control, context.commandEntryId].filter(
      (value): value is string => Boolean(value)
    )
  );
  const selected = index.filter((entry) => selectedIds.has(entry.id));
  const relatedIds = new Set(
    selected
      .flatMap((entry) => [entry.operation, entry.action])
      .filter((value): value is string => Boolean(value))
  );
  return index.filter((entry) => {
    const pinned = selectedIds.has(entry.id) || relatedIds.has(entry.id);
    const matchesContext =
      pinned ||
      entry.contexts.includes("all") ||
      entry.contexts.some((ctx) => active.has(ctx));
    if (!matchesContext) return false;
    // Explicitly selected entries (e.g. a transcript command from another VCS)
    // and their mapped Operation stay visible; contextual entries follow the VCS.
    if (pinned) return true;
    return !context.vcs || !entry.vcs || entry.vcs === context.vcs;
  });
}

export function formatGuideEntries(entries: GuideEntry[]): string {
  return entries
    .map((entry) => {
      const parts = [
        `- ${entry.name} (${entry.kind})`,
        `what: ${entry.what}`,
        `where: ${entry.where}`,
        `effect: ${entry.effect}`,
      ];
      if (entry.cli?.length) parts.push(`cli: ${entry.cli.join("; ")}`);
      if (entry.operation) parts.push(`operation: ${entry.operation}`);
      if (entry.action) parts.push(`action: ${entry.action}`);
      return parts.join(" | ");
    })
    .join("\n");
}
