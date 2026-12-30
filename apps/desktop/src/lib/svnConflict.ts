import type { StatusEntry } from "@/types/svn";

const BINARY_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "pdf",
  "zip", "gz", "tgz", "tar", "7z", "rar", "jar", "war", "class",
  "exe", "dll", "so", "dylib", "bin", "dat",
  "mp3", "mp4", "mov", "wav", "woff", "woff2", "ttf", "otf",
  "doc", "docx", "xls", "xlsx", "ppt", "pptx",
]);

function hasBinaryExtension(path: string): boolean {
  const base = path.slice(path.lastIndexOf("/") + 1);
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return false;
  return BINARY_EXTENSIONS.has(base.slice(dot + 1).toLowerCase());
}

/**
 * One conflicted-path predicate for the application: a path is conflicted when
 * its item status is conflicted, its property status is conflicted, or SVN
 * reported a tree conflict.
 */
export function isSvnConflicted(
  entry: Pick<StatusEntry, "itemStatus" | "propsStatus" | "treeConflicted">
): boolean {
  return (
    entry.itemStatus === "conflicted" ||
    entry.propsStatus === "conflicted" ||
    entry.treeConflicted
  );
}

/**
 * SVN text-content conflicts are the only conflicts the AI merge path accepts.
 * Tree, property, directory, and obvious binary conflicts keep manual handling.
 */
export function isSvnTextConflict(entry: Pick<StatusEntry, "path" | "itemStatus" | "propsStatus" | "treeConflicted" | "isDir">): boolean {
  if (entry.itemStatus !== "conflicted") return false;
  if (entry.treeConflicted || entry.isDir) return false;
  const props = entry.propsStatus || "none";
  if (props === "conflicted") return false;
  return !hasBinaryExtension(entry.path);
}

function splitDiffLines(text: string): string[] {
  if (!text) return [];
  return text.replace(/\r\n/g, "\n").split("\n");
}

/**
 * Build a unified diff between the current conflicted working file and the merged result
 * for the preview dialog. Uses LCS for accurate hunks and falls back to whole-file replacement
 * when the input is too large to diff within an interactive budget.
 */
export function buildPreviewDiff(currentText: string, mergedText: string): string {
  const oldLines = splitDiffLines(currentText);
  const newLines = splitDiffLines(mergedText);
  const header = "--- current\n+++ merged";
  const n = oldLines.length;
  const m = newLines.length;
  const cells = (n + 1) * (m + 1);
  if (cells > 4_000_000) {
    const body = [
      ...oldLines.map((line) => `-${line}`),
      ...newLines.map((line) => `+${line}`),
    ].join("\n");
    return `${header}\n@@ -1,${n} +1,${m} @@\n${body}`;
  }
  const width = m + 1;
  const dp = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * width + j] =
        oldLines[i] === newLines[j]
          ? 1 + dp[(i + 1) * width + (j + 1)]
          : Math.max(dp[(i + 1) * width + j], dp[i * width + (j + 1)]);
    }
  }
  const lines: string[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && oldLines[i] === newLines[j]) {
      lines.push(` ${oldLines[i]}`);
      i++;
      j++;
    } else if (j >= m || (i < n && dp[(i + 1) * width + j] >= dp[i * width + (j + 1)])) {
      lines.push(`-${oldLines[i]}`);
      i++;
    } else {
      lines.push(`+${newLines[j]}`);
      j++;
    }
  }
  if (lines.length === 0) {
    return `${header}\n@@ -1,${n} +1,${m} @@`;
  }
  return `${header}\n@@ -1,${n} +1,${m} @@\n${lines.join("\n")}`;
}
