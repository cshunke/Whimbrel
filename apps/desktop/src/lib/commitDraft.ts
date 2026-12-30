/** Per-Workspace Commit Draft storage in localStorage. */

export interface CommitDraft {
  message: string;
  unversioned: string[];
}

export interface CommitDraftInput {
  message: string;
  /** Omitted for message-only (Git) drafts. */
  unversioned?: string[];
}

const STORAGE_PREFIX = "whimbrel.commitDraft.";

function draftKey(workspaceId: string): string {
  return `${STORAGE_PREFIX}${workspaceId}`;
}

function emptyDraft(): CommitDraft {
  return { message: "", unversioned: [] };
}

export function readCommitDraft(workspaceId: string): CommitDraft {
  let raw: string | null = null;
  try {
    if (typeof localStorage === "undefined") return emptyDraft();
    raw = localStorage.getItem(draftKey(workspaceId));
  } catch {
    return emptyDraft();
  }
  if (!raw) return emptyDraft();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return emptyDraft();
    const record = parsed as Record<string, unknown>;
    const message = typeof record.message === "string" ? record.message : "";
    const unversioned = Array.isArray(record.unversioned)
      ? record.unversioned.filter((item): item is string => typeof item === "string")
      : [];
    return { message, unversioned };
  } catch {
    return emptyDraft();
  }
}

export function writeCommitDraft(workspaceId: string, draft: CommitDraftInput): void {
  const payload: { message: string; unversioned?: string[] } = { message: draft.message };
  if (draft.unversioned !== undefined) payload.unversioned = [...draft.unversioned];
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(draftKey(workspaceId), JSON.stringify(payload));
  } catch {
    // Storage unavailable or full: keep the dialog working without persistence.
  }
}

export function clearCommitDraft(workspaceId: string): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(draftKey(workspaceId));
  } catch {
    // Ignore storage errors.
  }
}
