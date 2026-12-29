/** Shared predicates for files that can be committed in SVN or staged in Git. */

const SVN_COMMITTABLE = new Set(["modified", "added", "replaced", "deleted", "missing"]);

export function isSvnCommittableStatus(status: string): boolean {
  return SVN_COMMITTABLE.has(status);
}

/** True for Git's changed status codes (index/worktree columns), excluding unmodified/untracked markers. */
export function isGitChangedCode(code: string): boolean {
  return !["", " ", ".", "!", "?"].includes(code.trim());
}

export function isGitStagedChange(file: {
  index: string;
  worktree?: string;
  conflicted?: boolean;
}): boolean {
  if (file.conflicted) return false;
  const index = file.index.trim();
  const worktree = file.worktree?.trim();
  if (index === "?" || worktree === "?") return false;
  return !["", ".", "!"].includes(index);
}
