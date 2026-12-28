import type { DiffResult } from "@/types/svn";

// A stash patch can contain several files, including mode-only changes and binary entries.
// Use Git's names for display only. Actions always identify the stash by its object ID.
export function stashFiles(patch: string): DiffResult[] {
  if (!patch.trim()) return [];
  return patch.split(/(?=^diff --git )/m).filter(Boolean).map(unifiedDiff => {
    const header = unifiedDiff.split(/^@@ /m, 1)[0];
    const names = [...header.matchAll(/^(?:\+\+\+|---) (.+?)\t?$/gm)]
      .map(match => match[1]).filter(name => name !== "/dev/null");
    const path = header.match(/^rename to (.+)$/m)?.[1]
      ?? names.at(-1)?.replace(/^[ab]\//, "")
      ?? header.match(/^diff --git a\/(.+) b\/\1$/m)?.[1]
      ?? header.split("\n", 1)[0].replace(/^diff --git /, "");
    return { path, unifiedDiff, isImage: false, isBinary: /^Binary files |^GIT binary patch/m.test(header) };
  });
}
