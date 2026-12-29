/** Pure helpers for repository URLs entered by the user. */

function pathSegments(rawUrl: string): string[] {
  const withoutQuery = rawUrl.trim().split(/[?#]/, 1)[0];
  const schemeIdx = withoutQuery.indexOf("://");
  if (schemeIdx === -1) return withoutQuery.split(/[\\/]/).filter(Boolean);
  const rest = withoutQuery.slice(schemeIdx + 3);
  const slashIdx = rest.search(/[\\/]/);
  if (slashIdx === -1) return [];
  return rest.slice(slashIdx).split(/[\\/]/).filter(Boolean);
}

/**
 * Derive the destination folder name from the last non-empty path segment of
 * a repository URL; URLs without a path segment fall back to `repository`.
 */
export function deriveCheckoutFolderName(url: string): string {
  const segments = pathSegments(url);
  return segments[segments.length - 1] ?? "repository";
}
