export interface ContextMenuPoint {
  x: number;
  y: number;
}

export interface ContextMenuPosition {
  left: number;
  top: number;
}

export interface ContextMenuRect {
  left: number;
  top: number;
  right?: number;
  bottom?: number;
  width?: number;
  height?: number;
}

export type ContextMenuAnchor = ContextMenuPoint | ContextMenuRect;

export interface ContextMenuSize {
  width: number;
  height: number;
}

export interface ContextMenuViewport {
  width: number;
  height: number;
}

export const CONTEXT_MENU_MARGIN = 8;

export function isContextMenuPoint(anchor: ContextMenuAnchor): anchor is ContextMenuPoint {
  return !("left" in anchor);
}

/**
 * Converts a point or element rect anchor into the pixel point where the menu
 * should spawn. Rect anchors open just below the element's left edge.
 */
export function contextMenuAnchorPoint(anchor: ContextMenuAnchor): ContextMenuPoint {
  if (isContextMenuPoint(anchor)) return { x: anchor.x, y: anchor.y };
  return {
    x: anchor.left,
    y: anchor.bottom ?? anchor.top + (anchor.height ?? 0),
  };
}

/**
 * Clamps a menu's top-left corner so the whole menu stays inside the viewport
 * margins. Oversized menus are pinned to the top-left margin (CSS caps height).
 */
export function clampContextMenuPosition(
  anchor: ContextMenuAnchor,
  size: ContextMenuSize,
  viewport: ContextMenuViewport,
  margin = CONTEXT_MENU_MARGIN
): ContextMenuPosition {
  const point = contextMenuAnchorPoint(anchor);
  const safeMargin = Math.max(0, margin);
  const menuWidth = Math.max(0, size.width);
  const menuHeight = Math.max(0, size.height);
  const maxLeft = Math.max(safeMargin, viewport.width - menuWidth - safeMargin);
  const maxTop = Math.max(safeMargin, viewport.height - menuHeight - safeMargin);
  return {
    left: Math.min(Math.max(safeMargin, point.x), maxLeft),
    top: Math.min(Math.max(safeMargin, point.y), maxTop),
  };
}

export type MenuNavigationKey = "ArrowDown" | "ArrowUp" | "Home" | "End";

export function isMenuNavigationKey(key: string): key is MenuNavigationKey {
  return key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End";
}

/** Keyboard shortcuts that open a context menu on the focused element. */
export function isContextMenuKeyEvent(
  event: Pick<KeyboardEvent, "key" | "shiftKey">
): boolean {
  return event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");
}

/**
 * Resolves the next enabled menu item index for keyboard navigation.
 * Up/Down wrap around; Home/End jump to the first/last item.
 */
export function nextMenuItemIndex(
  currentIndex: number,
  itemCount: number,
  key: MenuNavigationKey
): number {
  if (itemCount <= 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return itemCount - 1;
  if (currentIndex < 0) return key === "ArrowDown" ? 0 : itemCount - 1;
  const delta = key === "ArrowDown" ? 1 : -1;
  const next = (currentIndex + delta + itemCount) % itemCount;
  return Math.min(itemCount - 1, Math.max(0, next));
}

export interface ContextMenuOpenSource {
  anchor: ContextMenuAnchor;
  keyboard: boolean;
}

interface ContextMenuEventLike {
  button?: number;
  clientX?: number;
  clientY?: number;
  currentTarget?: unknown;
  target?: unknown;
}

function rectFromTarget(target: unknown): ContextMenuRect | null {
  if (!target || typeof target !== "object") return null;
  const getRect = (target as { getBoundingClientRect?: unknown }).getBoundingClientRect;
  if (typeof getRect !== "function") return null;
  const rect = (getRect as () => {
    left: number;
    top: number;
    right: number;
    bottom: number;
  }).call(target);
  if (!rect) return null;
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
}

/**
 * A contextmenu event comes from the keyboard (Menu key / Shift+F10) when it
 * carries no pointer coordinates and was not the right mouse button. Pointer
 * gestures such as a right-click or macOS ctrl+click keep their cursor point.
 */
export function isKeyboardContextMenu(event: ContextMenuEventLike): boolean {
  const button = event.button ?? 0;
  const x = event.clientX ?? 0;
  const y = event.clientY ?? 0;
  return button !== 2 && x === 0 && y === 0;
}

/**
 * Resolves the menu anchor and whether the menu was opened from the keyboard.
 * Keyboard opens anchor to the triggering element's rect so the menu opens
 * next to it instead of at the top-left of the window.
 */
export function contextMenuOpenSource(event: ContextMenuEventLike): ContextMenuOpenSource {
  const keyboard = isKeyboardContextMenu(event);
  if (keyboard) {
    const rect = rectFromTarget(event.currentTarget) ?? rectFromTarget(event.target);
    if (rect) return { anchor: rect, keyboard: true };
  }
  return {
    anchor: { x: event.clientX ?? 0, y: event.clientY ?? 0 },
    keyboard,
  };
}
