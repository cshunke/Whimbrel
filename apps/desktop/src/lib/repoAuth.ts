/** Credential scoping helpers for repository URLs entered by the user. */

export interface ScopedCredentialCandidate {
  repoKey?: string | null;
  username?: string | null;
  /** URL or local paths that belong to this repository/working copy. */
  roots: Array<string | null | undefined>;
}

function normalizeUrl(value: string): string {
  const trimmed = value.trim().replace(/[\\/]+$/, "");
  const match = trimmed.match(/^([A-Za-z][A-Za-z0-9+.-]*:\/\/)([^/\\]*)(.*)$/);
  if (!match) return trimmed;
  return `${match[1].toLowerCase()}${match[2].toLowerCase()}${match[3]}`;
}

function trimRoot(value: string): string {
  return normalizeUrl(value);
}

export function urlWithinScope(target: string, root: string): boolean {
  const t = trimRoot(target);
  const r = trimRoot(root);
  if (!t || !r) return false;
  return t === r || t.startsWith(`${r}/`) || t.startsWith(`${r}\\`);
}

/**
 * Return stored credentials only when `target` belongs to a known repository or
 * working-copy scope. Arbitrary URLs never inherit the active workspace credentials.
 */
export function pickScopedCredential(
  target: string,
  candidates: readonly ScopedCredentialCandidate[]
): { repoKey?: string; username?: string } {
  for (const candidate of candidates) {
    const repoKey = candidate.repoKey?.trim();
    if (!repoKey) continue;
    if (candidate.roots.some((root) => root && urlWithinScope(target, root))) {
      return {
        repoKey,
        username: candidate.username?.trim() || undefined,
      };
    }
  }
  return {};
}

/** SVN relative/peg-style targets (`^/trunk`, `../x`, `/trunk`, `trunk/x`) belong to the current repo. */
export function isRelativeSvnTarget(target: string): boolean {
  const value = target.trim();
  if (!value) return false;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(value)) return false;
  return value.startsWith("^/") || value.startsWith("/") || value.startsWith("../") || value.startsWith("./") || !value.includes("://");
}
