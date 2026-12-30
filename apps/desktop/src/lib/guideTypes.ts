export type GuideEntryKind =
  | "view"
  | "control"
  | "operation"
  | "concept"
  | "error"
  | "empty-state"
  | "command";

/**
 * One typed entry in Whimbrel's curated feature index — the single source of truth for Guide.
 * Keep names, labels, and behavior in sync with the actual UI.
 */
export interface GuideEntry {
  id: string;
  kind: GuideEntryKind;
  /** Human name matching the UI label where possible. */
  name: string;
  /** What it is. */
  what: string;
  /** Where to find it in Whimbrel. */
  where: string;
  /** What happens when it is used. */
  effect: string;
  /** Equivalent svn/git CLI commands, as explanations/mappings only. */
  cli?: string[];
  /** Related Operation (index entry id or Operation name). */
  operation?: string;
  /** Optional whitelisted Guide action id that a "去做" button can run. */
  action?: string;
  /** Active view/dialog/surface context ids where this entry is relevant. */
  contexts: string[];
  /** Extra match terms (English and Simplified Chinese). */
  keywords?: string[];
  /** Optional VCS scope; omitted means shared by Git and SVN. */
  vcs?: "svn" | "git";
}
