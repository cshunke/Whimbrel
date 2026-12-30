export type DiffLineKind = "context" | "add" | "del" | "hunk" | "meta";

export interface InlineSegment {
  text: string;
  changed: boolean;
}

export interface UnifiedDiffLine {
  kind: DiffLineKind;
  hunkIndex?: number;
  oldNum: number | null;
  newNum: number | null;
  text: string;
}

export interface SplitDiffRow {
  kind: "context" | "change" | "hunk";
  hunkIndex?: number;
  leftNum: number | null;
  leftText: string;
  leftSegments?: InlineSegment[];
  leftKind: "context" | "del" | "empty" | "hunk";
  rightNum: number | null;
  rightText: string;
  rightSegments?: InlineSegment[];
  rightKind: "context" | "add" | "empty" | "hunk";
}

const HUNK_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export function parseUnifiedDiff(raw: string): UnifiedDiffLine[] {
  if (!raw.trim()) return [];
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const result: UnifiedDiffLine[] = [];
  let oldLine = 0;
  let newLine = 0;
  let hunkIndex = 0;
  let oldRemaining = 0;
  let newRemaining = 0;
  let inPropertyChanges = false;

  const pushMeta = (text: string) => {
    result.push({ kind: "meta", oldNum: null, newNum: null, text });
  };

  for (const line of lines) {
    // Consume lines belonging to the current hunk first: a deleted line whose content
    // starts with `--` renders as `--- ...` and must not be mistaken for a file header.
    if (oldRemaining > 0 || newRemaining > 0) {
      if (line.startsWith("\\ No newline")) {
        pushMeta(line);
      } else if (line.startsWith("+")) {
        result.push({ kind: "add", oldNum: null, newNum: newLine++, text: line.slice(1) });
        if (newRemaining > 0) newRemaining--;
      } else if (line.startsWith("-")) {
        result.push({ kind: "del", oldNum: oldLine++, newNum: null, text: line.slice(1) });
        if (oldRemaining > 0) oldRemaining--;
      } else if (line.startsWith(" ") || line === "") {
        result.push({
          kind: "context",
          oldNum: oldLine++,
          newNum: newLine++,
          text: line.startsWith(" ") ? line.slice(1) : "",
        });
        if (oldRemaining > 0) oldRemaining--;
        if (newRemaining > 0) newRemaining--;
      } else {
        // Unexpected end of hunk: fall through to header parsing below.
        oldRemaining = 0;
        newRemaining = 0;
      }
      if (oldRemaining > 0 || newRemaining > 0) continue;
      if (line.startsWith(" ") || line.startsWith("+") || line.startsWith("-") || line.startsWith("\\")) {
        continue;
      }
    }

    if (line.startsWith("Index:")) {
      inPropertyChanges = false;
      pushMeta(line);
      continue;
    }
    if (inPropertyChanges) {
      pushMeta(line);
      continue;
    }
    if (
      line.startsWith("===") ||
      line.startsWith("--- ") ||
      line.startsWith("+++ ")
    ) {
      pushMeta(line);
      continue;
    }
    if (line.startsWith("Property changes on:")) {
      inPropertyChanges = true;
      pushMeta(line);
      continue;
    }

    const match = HUNK_RE.exec(line);
    if (match) {
      oldLine = Number(match[1]);
      newLine = Number(match[3]);
      oldRemaining = match[2] !== undefined ? Number(match[2]) : 1;
      newRemaining = match[4] !== undefined ? Number(match[4]) : 1;
      result.push({ kind: "hunk", hunkIndex: hunkIndex++, oldNum: null, newNum: null, text: line });
      continue;
    }

    if (line.startsWith("+")) {
      result.push({ kind: "add", oldNum: null, newNum: newLine++, text: line.slice(1) });
    } else if (line.startsWith("-")) {
      result.push({ kind: "del", oldNum: oldLine++, newNum: null, text: line.slice(1) });
    } else if (line.startsWith(" ")) {
      result.push({ kind: "context", oldNum: oldLine++, newNum: newLine++, text: line.slice(1) });
    } else if (line.startsWith("\\ No newline")) {
      pushMeta(line);
    }
  }

  return result;
}

/**
 * Word/token-level inline diff between two paired modified lines.
 * Falls back cleanly on very long lines to stay 60fps.
 */
export function computeInlineDiff(
  oldStr: string,
  newStr: string
): { left: InlineSegment[]; right: InlineSegment[] } {
  if (oldStr.length > 600 || newStr.length > 600) {
    return {
      left: [{ text: oldStr, changed: false }],
      right: [{ text: newStr, changed: false }],
    };
  }

  // Keep leading indentation unhighlighted so re-indented lines don't show noisy margin blocks.
  const oldIndent = /^\s*/.exec(oldStr)?.[0] ?? "";
  const newIndent = /^\s*/.exec(newStr)?.[0] ?? "";
  const oldBody = oldStr.slice(oldIndent.length);
  const newBody = newStr.slice(newIndent.length);

  const a = oldBody.match(/\w+|\s+|[^\w\s]/g) ?? [];
  const b = newBody.match(/\w+|\s+|[^\w\s]/g) ?? [];

  // Trim common prefix & suffix tokens so single-token edits skip O(N*M) DP entirely.
  let prefix = 0;
  const minLen = Math.min(a.length, b.length);
  while (prefix < minLen && a[prefix] === b[prefix]) prefix++;

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const left: InlineSegment[] = [];
  const right: InlineSegment[] = [];
  const pushSeg = (arr: InlineSegment[], text: string, changed: boolean) => {
    if (!text) return;
    const prev = arr[arr.length - 1];
    if (prev && prev.changed === changed) prev.text += text;
    else arr.push({ text, changed });
  };

  if (oldIndent) pushSeg(left, oldIndent, false);
  if (newIndent) pushSeg(right, newIndent, false);
  for (let k = 0; k < prefix; k++) {
    pushSeg(left, a[k], false);
    pushSeg(right, b[k], false);
  }

  const midA = a.slice(prefix, a.length - suffix);
  const midB = b.slice(prefix, b.length - suffix);
  const n = midA.length;
  const m = midB.length;

  if (n === 0 || m === 0) {
    for (let k = 0; k < n; k++) pushSeg(left, midA[k], true);
    for (let k = 0; k < m; k++) pushSeg(right, midB[k], true);
  } else {
    // Flat Int32Array DP table avoids nested JS array allocations and GC churn.
    const cols = m + 1;
    const dp = new Int32Array((n + 1) * cols);
    for (let i = n - 1; i >= 0; i--) {
      const rowOff = i * cols;
      const nextOff = (i + 1) * cols;
      const ai = midA[i];
      for (let j = m - 1; j >= 0; j--) {
        if (ai === midB[j]) dp[rowOff + j] = dp[nextOff + j + 1] + 1;
        else {
          const down = dp[nextOff + j];
          const rightVal = dp[rowOff + j + 1];
          dp[rowOff + j] = down >= rightVal ? down : rightVal;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        pushSeg(left, midA[i], false);
        pushSeg(right, midB[j], false);
        i++;
        j++;
      } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
        pushSeg(left, midA[i++], true);
      } else {
        pushSeg(right, midB[j++], true);
      }
    }
    while (i < n) pushSeg(left, midA[i++], true);
    while (j < m) pushSeg(right, midB[j++], true);
  }

  for (let k = a.length - suffix; k < a.length; k++) {
    pushSeg(left, a[k], false);
  }
  for (let k = b.length - suffix; k < b.length; k++) {
    pushSeg(right, b[k], false);
  }

  return { left, right };
}

function nonWsLength(segments: InlineSegment[], onlyUnchanged = false): number {
  let len = 0;
  for (const seg of segments) {
    if (onlyUnchanged && seg.changed) continue;
    len += seg.text.replace(/\s+/g, "").length;
  }
  return len;
}

function shouldShowInlineDiff(
  left: InlineSegment[],
  right: InlineSegment[]
): boolean {
  const hasChange = left.some((s) => s.changed) || right.some((s) => s.changed);
  if (!hasChange) return false;
  const totalNonWs = nonWsLength(left) + nonWsLength(right);
  if (totalNonWs === 0) return false;
  const unchangedNonWs = nonWsLength(left, true) + nonWsLength(right, true);
  return unchangedNonWs / totalNonWs >= 0.35;
}

export interface SplitDiffOptions {
  /** Defer O(N*M) word-level LCS until a row enters the viewport via resolveSplitRowInlineDiff. */
  lazyInline?: boolean;
}

const inlineDiffCache = new WeakMap<
  SplitDiffRow,
  { leftSegments?: InlineSegment[]; rightSegments?: InlineSegment[] }
>();

/**
 * Resolves (and caches) inline word-diff segments for a paired split row on demand.
 * Safe to call repeatedly inside virtualized templates.
 */
export function resolveSplitRowInlineDiff(row: SplitDiffRow): {
  leftSegments?: InlineSegment[];
  rightSegments?: InlineSegment[];
} {
  if (row.leftSegments || row.rightSegments) {
    return { leftSegments: row.leftSegments, rightSegments: row.rightSegments };
  }
  if (row.leftKind !== "del" || row.rightKind !== "add") {
    return {};
  }
  const cached = inlineDiffCache.get(row);
  if (cached) return cached;
  const inline = computeInlineDiff(row.leftText, row.rightText);
  const res = shouldShowInlineDiff(inline.left, inline.right)
    ? { leftSegments: inline.left, rightSegments: inline.right }
    : {};
  inlineDiffCache.set(row, res);
  return res;
}

export function computeDiffStats(unified: UnifiedDiffLine[]): {
  additions: number;
  deletions: number;
} {
  let additions = 0;
  let deletions = 0;
  for (let i = 0; i < unified.length; i++) {
    const kind = unified[i].kind;
    if (kind === "add") additions++;
    else if (kind === "del") deletions++;
  }
  return { additions, deletions };
}

export function buildSplitRows(
  unified: UnifiedDiffLine[],
  options: SplitDiffOptions = {}
): SplitDiffRow[] {
  const lazyInline = Boolean(options.lazyInline);
  const rows: SplitDiffRow[] = [];
  let i = 0;

  while (i < unified.length) {
    const cur = unified[i];
    if (cur.kind === "meta") {
      i++;
      continue;
    }
    if (cur.kind === "hunk") {
      rows.push({
        kind: "hunk",
        hunkIndex: cur.hunkIndex,
        leftNum: null,
        leftText: cur.text,
        leftKind: "hunk",
        rightNum: null,
        rightText: cur.text,
        rightKind: "hunk",
      });
      i++;
      continue;
    }
    if (cur.kind === "context") {
      rows.push({
        kind: "context",
        leftNum: cur.oldNum,
        leftText: cur.text,
        leftKind: "context",
        rightNum: cur.newNum,
        rightText: cur.text,
        rightKind: "context",
      });
      i++;
      continue;
    }

    const dels: UnifiedDiffLine[] = [];
    const adds: UnifiedDiffLine[] = [];
    while (i < unified.length && unified[i].kind === "del") {
      dels.push(unified[i++]);
    }
    while (i < unified.length && unified[i].kind === "add") {
      adds.push(unified[i++]);
    }
    const maxLen = Math.max(dels.length, adds.length);
    for (let k = 0; k < maxLen; k++) {
      const d = dels[k];
      const a = adds[k];
      let leftSegments: InlineSegment[] | undefined;
      let rightSegments: InlineSegment[] | undefined;
      if (!lazyInline && d && a) {
        const inline = computeInlineDiff(d.text, a.text);
        if (shouldShowInlineDiff(inline.left, inline.right)) {
          leftSegments = inline.left;
          rightSegments = inline.right;
        }
      }
      rows.push({
        kind: "change",
        leftNum: d?.oldNum ?? null,
        leftText: d?.text ?? "",
        leftSegments,
        leftKind: d ? "del" : "empty",
        rightNum: a?.newNum ?? null,
        rightText: a?.text ?? "",
        rightSegments,
        rightKind: a ? "add" : "empty",
      });
    }
  }

  return rows;
}

// ---------------------------------------------------------------------------
// Fast, zero-dependency syntax highlighter for Diff lines
// ---------------------------------------------------------------------------

const KEYWORDS = new Set([
  "function", "const", "let", "var", "return", "if", "else", "for", "while", "switch", "case",
  "break", "continue", "import", "export", "from", "default", "class", "extends", "new", "async",
  "await", "try", "catch", "finally", "throw", "type", "interface", "enum", "public", "private",
  "protected", "readonly", "fn", "pub", "struct", "impl", "trait", "match", "use", "mod", "crate",
  "mut", "ref", "where", "def", "elif", "lambda", "with", "yield", "pass", "package", "func",
  "defer", "go", "chan", "select", "true", "false", "null", "nil", "None", "True", "False", "void",
  "int", "string", "bool", "float", "double", "static", "final", "override",
]);

function escapeHtml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

const TOKEN_RE =
  /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b)/gm;

const HIGHLIGHT_CACHE_MAX = 4096;
const highlightCache = new Map<string, string>();

export function highlightCodeLine(text: string): string {
  if (!text) return "";
  const cached = highlightCache.get(text);
  if (cached !== undefined) return cached;

  let out = "";
  let last = 0;
  TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN_RE.exec(text)) !== null) {
    if (m.index > last) {
      out += escapeHtml(text.slice(last, m.index));
    }
    const tok = m[0];
    const esc = escapeHtml(tok);
    if (tok.startsWith("//") || tok.startsWith("#")) {
      out += `<span class="tok-comment">${esc}</span>`;
    } else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith("`")) {
      out += `<span class="tok-string">${esc}</span>`;
    } else if (/^\d/.test(tok)) {
      out += `<span class="tok-number">${esc}</span>`;
    } else if (KEYWORDS.has(tok)) {
      out += `<span class="tok-keyword">${esc}</span>`;
    } else {
      out += esc;
    }
    last = m.index + tok.length;
  }
  if (last < text.length) {
    out += escapeHtml(text.slice(last));
  }

  if (text.length <= 512) {
    if (highlightCache.size >= HIGHLIGHT_CACHE_MAX) {
      highlightCache.clear();
    }
    highlightCache.set(text, out);
  }
  return out;
}

/** Row indices whose text contains the literal query (case-insensitive). */
export function findSearchMatches(texts: string[], query: string): number[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const rows: number[] = [];
  for (let i = 0; i < texts.length; i++) {
    if (texts[i].toLowerCase().includes(needle)) rows.push(i);
  }
  return rows;
}

/** Escape text and wrap literal query matches in `<mark class="diff-search-hit">`. */
export function highlightSearchHtml(text: string, query: string): string {
  const needle = query.trim();
  if (!needle) return escapeHtml(text);
  const lowerText = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  let out = "";
  let pos = 0;
  while (pos < text.length) {
    const found = lowerText.indexOf(lowerNeedle, pos);
    if (found === -1) {
      out += escapeHtml(text.slice(pos));
      break;
    }
    if (found > pos) out += escapeHtml(text.slice(pos, found));
    out += `<mark class="diff-search-hit">${escapeHtml(text.slice(found, found + needle.length))}</mark>`;
    pos = found + needle.length;
  }
  return out || escapeHtml(text);
}
