export interface CloneProgressState {
  active: boolean;
  percent: number | null;
  lines: string[];
}

const MAX_PROGRESS_LINES = 300;

/** Parse the latest percentage from a git clone progress line, e.g. "Receiving objects:  42% (...)". */
export function parseClonePercent(line: string): number | null {
  let found: number | null = null;
  for (const match of line.matchAll(/(\d{1,3})%/g)) {
    const value = Number(match[1]);
    if (Number.isFinite(value) && value >= 0 && value <= 100) found = value;
  }
  return found;
}

/** Append a streamed clone line, updating the latest percentage and capping retained detail lines. */
export function appendCloneProgress(
  state: CloneProgressState,
  rawLine: string
): CloneProgressState {
  const line = rawLine.trim();
  if (!line) return state;
  const percent = parseClonePercent(line);
  let lines = state.lines;
  if (lines[lines.length - 1] !== line) {
    lines =
      lines.length >= MAX_PROGRESS_LINES
        ? [...lines.slice(1), line]
        : [...lines, line];
  }
  return {
    ...state,
    percent: percent ?? state.percent,
    lines,
  };
}
