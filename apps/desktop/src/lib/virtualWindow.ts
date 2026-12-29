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
