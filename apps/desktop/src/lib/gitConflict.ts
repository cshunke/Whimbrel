export interface ConflictBlock {
  start: number;
  end: number;
  width: number;
  ours: string;
  theirs: string;
}

// Offsets refer to the original text, including CRLF. Only pair markers of the same width.
export function scanConflictMarkers(text: string, knownWidths: readonly number[] = []) {
  const blocks: ConflictBlock[] = [];
  let hasMarkers = false;
  let open: { start: number; width: number; content: number; base?: number; divider?: number; theirs?: number } | undefined;
  for (const match of text.matchAll(/^(([<|=>])\2*)(?=[ \t\r\n]|$)[^\n]*(?:\n|$)/gm)) {
    const [line, marker, kind] = match;
    const width = marker.length;
    const start = match.index;
    const end = start + line.length;
    if (kind === "=" && line.slice(width).trim()) continue;
    if (width >= 7 || knownWidths.includes(width)) hasMarkers = true;
    if (kind === "<") {
      open = { start, width, content: end };
    } else if (open?.width === width) {
      if (kind === "|" && open.base == null && open.divider == null) {
        open.base = start;
      } else if (kind === "=" && open.divider == null) {
        open.divider = start;
        open.theirs = end;
      } else {
        if (kind === ">" && open.divider != null && open.theirs != null) {
          hasMarkers = true;
          blocks.push({ start: open.start, end, width,
            ours: text.slice(open.content, open.base ?? open.divider), theirs: text.slice(open.theirs, start) });
        }
        open = undefined;
      }
    }
  }
  return { blocks, hasMarkers };
}

export function chooseConflict(text: string, block: ConflictBlock, choice: "ours" | "theirs" | "both") {
  const content = choice === "both" ? block.ours + block.theirs : block[choice];
  return text.slice(0, block.start) + content + text.slice(block.end);
}

// A textarea exposes LF even when the file has CRLF. Preserve untouched line endings across edits.
export function editConflictText(previous: string, input: string, eol: string) {
  if (!previous.includes("\r")) return eol === "\n" ? input : input.replaceAll("\n", eol);
  const before = previous.replace(/\r\n?/g, "\n");
  let start = 0;
  while (start < before.length && before[start] === input[start]) start++;
  let end = before.length;
  let nextEnd = input.length;
  while (end > start && nextEnd > start && before[end - 1] === input[nextEnd - 1]) {
    end--;
    nextEnd--;
  }
  const offset = (index: number) => {
    let raw = 0;
    for (let i = 0; i < index; i++, raw++) {
      if (previous[raw] === "\r" && previous[raw + 1] === "\n") raw++;
    }
    return raw;
  };
  return previous.slice(0, offset(start)) + input.slice(start, nextEnd).replaceAll("\n", eol) + previous.slice(offset(end));
}
