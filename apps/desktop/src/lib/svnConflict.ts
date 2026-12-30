import type { ConflictDetail, ConflictSide, StatusEntry } from "@/types/svn";
import type { MessageKey } from "@/lib/i18n";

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

interface LineDiffOp {
  kind: "context" | "del" | "add";
  leftIdx?: number;
  rightIdx?: number;
}

const DIFF_CELL_LIMIT = 4_000_000;

/** Shared LCS line-diff operation list used by the preview and conflict comparison helpers. */
function computeLineDiffOps(left: string[], right: string[]): LineDiffOp[] {
  const n = left.length;
  const m = right.length;
  const ops: LineDiffOp[] = [];
  const cells = (n + 1) * (m + 1);
  if (cells > DIFF_CELL_LIMIT) {
    for (let i = 0; i < n; i++) ops.push({ kind: "del", leftIdx: i });
    for (let j = 0; j < m; j++) ops.push({ kind: "add", rightIdx: j });
    return ops;
  }
  const width = m + 1;
  const dp = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * width + j] =
        left[i] === right[j]
          ? 1 + dp[(i + 1) * width + (j + 1)]
          : Math.max(dp[(i + 1) * width + j], dp[i * width + (j + 1)]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && left[i] === right[j]) {
      ops.push({ kind: "context", leftIdx: i, rightIdx: j });
      i++;
      j++;
    } else if (j >= m || (i < n && dp[(i + 1) * width + j] >= dp[i * width + (j + 1)])) {
      ops.push({ kind: "del", leftIdx: i });
      i++;
    } else {
      ops.push({ kind: "add", rightIdx: j });
      j++;
    }
  }
  return ops;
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
  const lines: string[] = [];
  for (const op of computeLineDiffOps(oldLines, newLines)) {
    if (op.kind === "context") lines.push(` ${oldLines[op.leftIdx!]}`);
    else if (op.kind === "del") lines.push(`-${oldLines[op.leftIdx!]}`);
    else lines.push(`+${newLines[op.rightIdx!]}`);
  }
  if (lines.length === 0) {
    return `${header}\n@@ -1,${n} +1,${m} @@`;
  }
  return `${header}\n@@ -1,${n} +1,${m} @@\n${lines.join("\n")}`;
}

export type ConflictKind = "text" | "binary" | "property" | "tree";
export type ConflictComparisonMode =
  | "mine-vs-theirs"
  | "base-vs-mine"
  | "working"
  | "manual";
export type ResolutionMode =
  | "mine-full"
  | "theirs-full"
  | "base"
  | "mine-conflict"
  | "theirs-conflict"
  | "working";

export const CONFLICT_COMPARISON_MODES: readonly ConflictComparisonMode[] = [
  "mine-vs-theirs",
  "base-vs-mine",
  "working",
];

export const TEXT_RESOLUTION_MODES: readonly ResolutionMode[] = [
  "mine-full",
  "theirs-full",
  "base",
  "mine-conflict",
  "theirs-conflict",
  "working",
];

export const WHOLE_PATH_RESOLUTION_MODES: readonly ResolutionMode[] = [
  "mine-full",
  "theirs-full",
  "working",
];

/** Available SVN resolve accept modes per conflict kind. */
export function resolutionModesForKind(kind: ConflictKind): ResolutionMode[] {
  return [...(kind === "text" ? TEXT_RESOLUTION_MODES : WHOLE_PATH_RESOLUTION_MODES)];
}

type ConflictFlags = Pick<
  ConflictDetail,
  "isTextConflict" | "isPropertyConflict" | "isTreeConflict" | "isBinaryConflict"
>;

/** Classify a conflict detail into the UI conflict kind. */
export function conflictKind(flags: ConflictFlags): ConflictKind {
  if (flags.isTreeConflict) return "tree";
  if (flags.isBinaryConflict) return "binary";
  if (flags.isTextConflict) return "text";
  return "property";
}

/** True when a content conflict also carries a property conflict notice. */
export function hasExtraPropertyConflict(flags: ConflictFlags): boolean {
  return flags.isPropertyConflict && (flags.isTextConflict || flags.isBinaryConflict);
}

export function conflictComparisonSides(mode: ConflictComparisonMode): {
  left: "mine" | "base" | "working";
  right: "theirs" | "mine" | null;
} {
  switch (mode) {
    case "mine-vs-theirs":
      return { left: "mine", right: "theirs" };
    case "base-vs-mine":
      return { left: "base", right: "mine" };
    case "working":
    case "manual":
      return { left: "working", right: null };
  }
}

export function conflictComparisonLabelKey(mode: ConflictComparisonMode): MessageKey {
  switch (mode) {
    case "mine-vs-theirs":
      return "conflictComparisonMineTheirs";
    case "base-vs-mine":
      return "conflictComparisonBaseMine";
    case "working":
      return "conflictComparisonWorking";
    case "manual":
      return "conflictComparisonManual";
  }
}

export function conflictKindLabelKey(kind: ConflictKind): MessageKey {
  switch (kind) {
    case "text":
      return "conflictKindText";
    case "binary":
      return "conflictKindBinary";
    case "tree":
      return "conflictKindTree";
    case "property":
      return "conflictKindProperty";
  }
}

export function conflictKindFromEntry(
  entry: Pick<StatusEntry, "path" | "itemStatus" | "propsStatus" | "treeConflicted">
): ConflictKind {
  if (entry.treeConflicted) return "tree";
  if (entry.itemStatus === "conflicted") {
    return hasBinaryExtension(entry.path) ? "binary" : "text";
  }
  // Property conflicts are the remaining conflicted kind for a non-content entry.
  return "property";
}

export function conflictSideMessageKey(
  side: Pick<ConflictSide, "reasonCode">
): MessageKey {
  switch (side.reasonCode) {
    case "missing":
      return "conflictSideMissing";
    case "binary":
      return "conflictSideBinary";
    case "tooLarge":
      return "conflictSideTooLarge";
    default:
      return "conflictSideReadError";
  }
}

/** Pick the next conflict to focus after resolving the entry at `resolvedIndex`. */
export function nextConflictPath(
  remainingPaths: readonly string[],
  resolvedIndex: number
): string | null {
  if (remainingPaths.length === 0) return null;
  return remainingPaths[Math.max(0, resolvedIndex)] ?? remainingPaths[0];
}

export function isConflictMarkerLine(line: string): boolean {
  return (
    line.startsWith("<<<<<<<") ||
    line.startsWith("|||||||") ||
    line.startsWith("=======") ||
    line.startsWith(">>>>>>>")
  );
}

/** Display-only normalization: strip a leading BOM and normalize line endings to LF. */
export function normalizeConflictText(text: string): string {
  const withoutBom = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return withoutBom.replace(/\r\n?/g, "\n");
}

export function splitConflictDisplayLines(text: string): string[] {
  const normalized = normalizeConflictText(text);
  if (!normalized) return [];
  const lines = normalized.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

export interface ConflictWorkingLine {
  num: number;
  text: string;
  marker: boolean;
}

/** Build numbered display lines for the Working File tab, highlighting marker lines. */
export function buildConflictWorkingLines(text: string): ConflictWorkingLine[] {
  return splitConflictDisplayLines(text).map((line, index) => ({
    num: index + 1,
    text: line,
    marker: isConflictMarkerLine(line),
  }));
}

export const CONFLICT_DIFF_ROW_LIMIT = 2000;

export interface ConflictDiffRow {
  kind: "context" | "change";
  leftNum: number | null;
  leftText: string;
  leftKind: "context" | "del" | "empty";
  rightNum: number | null;
  rightText: string;
  rightKind: "context" | "add" | "empty";
}

export interface ConflictDiffPreview {
  rows: ConflictDiffRow[];
  additions: number;
  deletions: number;
  truncated: boolean;
  totalRows: number;
}

/**
 * Build side-by-side line-diff preview rows with line numbers, additions/deletions
 * stats, display-only BOM/CRLF normalization, and a row truncation cutoff.
 */
export function buildConflictDiffPreview(
  leftText: string,
  rightText: string
): ConflictDiffPreview {
  const left = splitConflictDisplayLines(leftText);
  const right = splitConflictDisplayLines(rightText);
  const ops = computeLineDiffOps(left, right);

  const allRows: ConflictDiffRow[] = [];
  let additions = 0;
  let deletions = 0;
  let idx = 0;
  while (idx < ops.length) {
    const op = ops[idx];
    if (op.kind === "context") {
      allRows.push({
        kind: "context",
        leftNum: (op.leftIdx ?? 0) + 1,
        leftText: left[op.leftIdx!],
        leftKind: "context",
        rightNum: (op.rightIdx ?? 0) + 1,
        rightText: right[op.rightIdx!],
        rightKind: "context",
      });
      idx++;
      continue;
    }
    const dels: number[] = [];
    const adds: number[] = [];
    while (idx < ops.length && ops[idx].kind === "del") {
      dels.push(ops[idx].leftIdx!);
      deletions++;
      idx++;
    }
    while (idx < ops.length && ops[idx].kind === "add") {
      adds.push(ops[idx].rightIdx!);
      additions++;
      idx++;
    }
    const len = Math.max(dels.length, adds.length);
    for (let k = 0; k < len; k++) {
      const li = dels[k];
      const ri = adds[k];
      allRows.push({
        kind: "change",
        leftNum: li !== undefined ? li + 1 : null,
        leftText: li !== undefined ? left[li] : "",
        leftKind: li !== undefined ? "del" : "empty",
        rightNum: ri !== undefined ? ri + 1 : null,
        rightText: ri !== undefined ? right[ri] : "",
        rightKind: ri !== undefined ? "add" : "empty",
      });
    }
  }

  const truncated = allRows.length > CONFLICT_DIFF_ROW_LIMIT;
  return {
    rows: truncated ? allRows.slice(0, CONFLICT_DIFF_ROW_LIMIT) : allRows,
    additions,
    deletions,
    truncated,
    totalRows: allRows.length,
  };
}
