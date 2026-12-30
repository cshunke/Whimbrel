import { isConflictMarkerLine, normalizeConflictText } from "./svnConflict";

export type ConflictBlockChoice = "mine" | "base" | "theirs";

export interface ConflictBlock {
  /** Zero-based position of this block in draft order. */
  index: number;
  /** 1-based line number of the `<<<<<<<` marker. */
  startLine: number;
  /** 1-based line number of the `>>>>>>>` marker. */
  endLine: number;
  mine: string;
  base: string | null;
  theirs: string;
}

const START = "<<<<<<<";
const BASE = "|||||||";
const SEPARATOR = "=======";
const END = ">>>>>>>";

function isStart(line: string): boolean {
  return line.startsWith(START);
}
function isBase(line: string): boolean {
  return line.startsWith(BASE);
}
function isSeparator(line: string): boolean {
  return line.startsWith(SEPARATOR);
}
function isEnd(line: string): boolean {
  return line.startsWith(END);
}

/**
 * Parse complete SVN conflict blocks from normalized text. Malformed or unterminated
 * blocks are ignored as structured blocks; their markers remain in the text so
 * unresolved-marker validation still blocks Apply.
 */
export function parseConflictBlocks(text: string): ConflictBlock[] {
  const lines = normalizeConflictText(text).split("\n");
  const blocks: ConflictBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    if (!isStart(lines[i])) {
      i++;
      continue;
    }
    let j = i + 1;
    let baseStart = -1;
    let separator = -1;
    let complete = false;
    while (j < lines.length) {
      const line = lines[j];
      if (isStart(line)) {
        // A nested start before this block closed means the outer block is malformed.
        break;
      }
      if (isBase(line)) {
        if (baseStart === -1 && separator === -1) baseStart = j;
      } else if (isSeparator(line)) {
        if (separator === -1) separator = j;
      } else if (isEnd(line)) {
        complete = true;
        break;
      }
      j++;
    }
    if (!complete || separator === -1) {
      i++;
      continue;
    }
    const end = j;
    const mineEnd = baseStart !== -1 ? baseStart : separator;
    blocks.push({
      index: blocks.length,
      startLine: i + 1,
      endLine: end + 1,
      mine: lines.slice(i + 1, mineEnd).join("\n"),
      base: baseStart !== -1 ? lines.slice(baseStart + 1, separator).join("\n") : null,
      theirs: lines.slice(separator + 1, end).join("\n"),
    });
    i = end + 1;
  }
  return blocks;
}

/**
 * Replace conflict block `index` in the draft with the chosen side, preserving
 * surrounding text and every other remaining block.
 */
export function applyConflictBlockChoice(
  text: string,
  index: number,
  choice: ConflictBlockChoice
): string {
  const normalized = normalizeConflictText(text);
  const block = parseConflictBlocks(normalized)[index];
  if (!block) return text;
  if (choice === "base" && block.base === null) return text;
  const content =
    choice === "mine" ? block.mine : choice === "base" ? block.base! : block.theirs;
  const lines = normalized.split("\n");
  const replacement = content === "" ? [] : content.split("\n");
  lines.splice(block.startLine - 1, block.endLine - block.startLine + 1, ...replacement);
  return lines.join("\n");
}

export function hasUnresolvedConflictMarkers(text: string): boolean {
  return normalizeConflictText(text).split("\n").some(isConflictMarkerLine);
}

export type ManualDraftIssue = "empty" | "markers" | null;

/** Why a manual merge draft cannot be applied yet, if anything. */
export function manualDraftIssue(text: string): ManualDraftIssue {
  if (!normalizeConflictText(text).trim()) return "empty";
  if (hasUnresolvedConflictMarkers(text)) return "markers";
  return null;
}
