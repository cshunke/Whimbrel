export const NEAR_BOTTOM_THRESHOLD_PX = 40;

export interface AssistantScrollMetrics {
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
}

/**
 * True when the scroll viewport is within the follow threshold of the bottom.
 * Content that fits inside the viewport and a zero-height (hidden or not yet
 * measured) viewport count as near the bottom so auto-follow stays enabled.
 * Overscroll past the bottom clamps to a nearby value; overscrolling the top
 * of a scrollable list is still away from the bottom.
 */
export function isNearBottom(metrics: AssistantScrollMetrics): boolean {
  if (metrics.clientHeight <= 0) return true;
  const distanceToBottom =
    metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight;
  return distanceToBottom <= NEAR_BOTTOM_THRESHOLD_PX;
}
