export function shortBranch(url: string): string {
  const parts = url.split("/").filter(Boolean);
  if (parts.length <= 2) return url;
  return parts.slice(-2).join("/");
}

export function shortLocalPath(fullPath: string): string {
  const norm = fullPath.replace(/\\/g, "/").replace(/\/+$/, "");
  const parts = norm.split("/").filter(Boolean);
  if (parts.length <= 2) return fullPath;
  return `…/${parts.slice(-2).join("/")}`;
}
