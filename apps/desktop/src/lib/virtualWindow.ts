export interface VariableVirtualWindow extends VirtualWindow {
  totalHeight: number;
}

function effectiveRowHeight(
  heights: ReadonlyArray<number | undefined> | undefined,
  index: number,
  estimatedHeight: number
): number {
  const measured = heights?.[index];
  return measured !== undefined && measured > 0 ? measured : estimatedHeight;
}

/**
 * Computes a variable-row-height virtual window from cached measured heights
 * plus an estimate for rows that have not been measured yet. Returns current
 * range, exact top/bottom spacers, and total content height so scroll offsets,
 * hunk jumps, and scroll anchoring can share one geometry.
 */
export function computeVariableWindow(
  total: number,
  scrollTop: number,
  viewportHeight: number,
  heights: ReadonlyArray<number | undefined> | undefined,
  estimatedHeight: number,
  overscan = 30,
  threshold = 200
): VariableVirtualWindow {
  const safeTotal = Math.max(0, Math.floor(total));
  if (safeTotal <= 0) {
    return { start: 0, end: 0, topPad: 0, bottomPad: 0, totalHeight: 0 };
  }
  if (estimatedHeight <= 0) {
    return { start: 0, end: safeTotal, topPad: 0, bottomPad: 0, totalHeight: 0 };
  }

  let totalHeight = 0;
  for (let i = 0; i < safeTotal; i++) {
    totalHeight += effectiveRowHeight(heights, i, estimatedHeight);
  }
  if (safeTotal <= threshold) {
    return { start: 0, end: safeTotal, topPad: 0, bottomPad: 0, totalHeight };
  }

  const safeViewport = Math.max(1, viewportHeight || 600);
  const maxScroll = Math.max(0, totalHeight - safeViewport);
  const safeScroll = Math.min(Math.max(0, scrollTop), maxScroll);
  const viewEnd = safeScroll + safeViewport;

  let firstVisible = -1;
  let lastVisible = -1;
  let offset = 0;
  for (let i = 0; i < safeTotal; i++) {
    const rowEnd = offset + effectiveRowHeight(heights, i, estimatedHeight);
    if (firstVisible === -1 && rowEnd > safeScroll) firstVisible = i;
    if (rowEnd > safeScroll && offset < viewEnd) lastVisible = i;
    if (offset >= viewEnd) break;
    offset = rowEnd;
  }
  if (firstVisible === -1) firstVisible = 0;
  if (lastVisible === -1) lastVisible = Math.min(safeTotal - 1, firstVisible);

  const start = Math.max(0, firstVisible - overscan);
  const end = Math.min(safeTotal, lastVisible + 1 + overscan);

  let topPad = 0;
  for (let i = 0; i < start; i++) {
    topPad += effectiveRowHeight(heights, i, estimatedHeight);
  }
  let renderedHeight = 0;
  for (let i = start; i < end; i++) {
    renderedHeight += effectiveRowHeight(heights, i, estimatedHeight);
  }
  return {
    start,
    end,
    topPad,
    bottomPad: Math.max(0, totalHeight - topPad - renderedHeight),
    totalHeight,
  };
}

/**
 * Vertical offset of a row's top edge using cached measured heights plus the
 * estimate for unmeasured rows. Target indices are clamped to the current list.
 */
export function scrollOffsetForRow(
  rowIndex: number,
  total: number,
  heights: ReadonlyArray<number | undefined> | undefined,
  estimatedHeight: number
): number {
  const safeTotal = Math.max(0, Math.floor(total));
  if (safeTotal === 0 || estimatedHeight <= 0) return 0;
  const target = Math.min(safeTotal - 1, Math.max(0, Math.floor(rowIndex)));
  let offset = 0;
  for (let i = 0; i < target; i++) {
    offset += effectiveRowHeight(heights, i, estimatedHeight);
  }
  return offset;
}

/**
 * Computes the scroll offset that reveals a row in a fixed-height list without
 * moving when the row is already fully visible. Used by keyboard navigation in
 * the virtualized Git changes list.
 */
export function scrollTopToRevealRow(
  rowIndex: number,
  total: number,
  scrollTop: number,
  viewportHeight: number,
  rowHeight: number
): number {
  const safeTotal = Math.max(0, Math.floor(total));
  if (safeTotal === 0 || rowHeight <= 0) return 0;
  const index = Math.min(safeTotal - 1, Math.max(0, Math.floor(rowIndex)));
  const viewport = Math.max(0, viewportHeight);
  const safeScroll = Math.max(0, scrollTop);
  const rowTop = index * rowHeight;
  const rowBottom = rowTop + rowHeight;
  let target = safeScroll;
  if (rowTop < safeScroll) target = rowTop;
  else if (rowBottom > safeScroll + viewport) target = rowBottom - viewport;
  const maxScroll = Math.max(0, safeTotal * rowHeight - viewport);
  return Math.min(maxScroll, Math.max(0, target));
}

export interface ScrollAnchor {
  index: number;
  offset: number;
}

/**
 * Captures the row at the top of the viewport and the pixel offset into it.
 * Restoring this anchor after heights change keeps the visible content still.
 */
export function captureScrollAnchor(
  scrollTop: number,
  total: number,
  heights: ReadonlyArray<number | undefined> | undefined,
  estimatedHeight: number
): ScrollAnchor {
  const safeTotal = Math.max(0, Math.floor(total));
  if (safeTotal === 0 || estimatedHeight <= 0) {
    return { index: 0, offset: Math.max(0, scrollTop) };
  }
  const clampedTop = Math.max(0, scrollTop);
  let offset = 0;
  for (let i = 0; i < safeTotal; i++) {
    const height = effectiveRowHeight(heights, i, estimatedHeight);
    if (clampedTop < offset + height) {
      return { index: i, offset: Math.max(0, clampedTop - offset) };
    }
    offset += height;
  }
  const lastIndex = safeTotal - 1;
  return {
    index: lastIndex,
    offset: effectiveRowHeight(heights, lastIndex, estimatedHeight),
  };
}

/**
 * Computes the scroll offset that restores an anchor against the current
 * heights, clamping safely when the number of rows shrinks.
 */
export function scrollOffsetForAnchor(
  anchor: ScrollAnchor,
  total: number,
  heights: ReadonlyArray<number | undefined> | undefined,
  estimatedHeight: number
): number {
  const safeTotal = Math.max(0, Math.floor(total));
  if (safeTotal === 0 || estimatedHeight <= 0) return 0;
  const index = Math.min(safeTotal - 1, Math.max(0, Math.floor(anchor.index)));
  let offset = 0;
  for (let i = 0; i < index; i++) {
    offset += effectiveRowHeight(heights, i, estimatedHeight);
  }
  const height = effectiveRowHeight(heights, index, estimatedHeight);
  return offset + Math.min(Math.max(0, anchor.offset), height);
}

export interface VirtualWindow {
  start: number;
  end: number;
  topPad: number;
  bottomPad: number;
}

/**
 * Computes a fixed-row-height virtual window with top/bottom spacer heights.
 * Below `threshold` items, returns the full range with zero spacers so small
 * lists keep exact native layout and zero virtualization overhead.
 */
export function computeVirtualWindow(
  total: number,
  scrollTop: number,
  viewportHeight: number,
  rowHeight: number,
  overscan = 25,
  threshold = 200
): VirtualWindow {
  if (total <= 0) {
    return { start: 0, end: 0, topPad: 0, bottomPad: 0 };
  }
  if (total <= threshold || rowHeight <= 0) {
    return { start: 0, end: total, topPad: 0, bottomPad: 0 };
  }
  const safeScroll = Math.max(0, scrollTop);
  const safeViewport = Math.max(rowHeight, viewportHeight || 600);
  const visibleCount = Math.ceil(safeViewport / rowHeight);
  const maxFirst = Math.max(0, total - visibleCount);
  const firstVisible = Math.min(maxFirst, Math.floor(safeScroll / rowHeight));
  const start = Math.max(0, firstVisible - overscan);
  const end = Math.min(total, firstVisible + visibleCount + overscan);
  return {
    start,
    end,
    topPad: start * rowHeight,
    bottomPad: Math.max(0, (total - end) * rowHeight),
  };
}
