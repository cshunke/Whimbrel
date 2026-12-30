export type SidebarOrderKind = "wc" | "repo";

export interface SidebarOrderItem {
  id: string;
  group?: string | null;
}

export type SidebarDropPosition = "before" | "after";

export interface SidebarDropTarget {
  kind: SidebarOrderKind;
  id: string;
  group: string | null;
  position: SidebarDropPosition;
}

export interface SidebarMovePlan {
  group: string | null;
  beforeId: string | null;
}

/**
 * Compute the backend placement for dropping `draggedId` on a sidebar item.
 * Returns null when the drop is invalid or would not change order or group.
 */
export function planSidebarDrop(
  items: SidebarOrderItem[],
  draggedId: string,
  target: SidebarDropTarget
): SidebarMovePlan | null {
  if (draggedId === target.id) return null;
  const dragged = items.find((item) => item.id === draggedId);
  const targetItem = items.find((item) => item.id === target.id);
  if (!dragged || !targetItem) return null;

  const group = target.group;
  let beforeId: string | null = null;
  if (target.position === "before") {
    beforeId = target.id;
  } else {
    const siblings = items.filter((item) => (item.group ?? null) === group);
    const targetIndex = siblings.findIndex((item) => item.id === target.id);
    for (let i = targetIndex + 1; i < siblings.length; i += 1) {
      if (siblings[i].id !== draggedId) {
        beforeId = siblings[i].id;
        break;
      }
    }
  }

  const currentGroup = dragged.group ?? null;
  if (currentGroup === group && !orderChanges(items, draggedId, beforeId)) return null;

  return { group, beforeId };
}

/** Whether moving before `beforeId` (null = append) changes the item order. */
function orderChanges(
  items: SidebarOrderItem[],
  draggedId: string,
  beforeId: string | null
): boolean {
  const ids = items.map((item) => item.id);
  const next = simulateSidebarMove(items, draggedId, beforeId);
  return ids.some((id, index) => next[index] !== id);
}

/** Pure simulation of the backend remove-then-insert placement. */
export function simulateSidebarMove(
  items: SidebarOrderItem[],
  draggedId: string,
  beforeId: string | null
): string[] {
  const ids = items.map((item) => item.id);
  const from = ids.indexOf(draggedId);
  if (from < 0) return ids;
  ids.splice(from, 1);
  const insertAt = beforeId === null ? -1 : ids.indexOf(beforeId);
  if (insertAt >= 0) ids.splice(insertAt, 0, draggedId);
  else ids.push(draggedId);
  return ids;
}

export interface GroupMovePlan {
  beforeName: string | null;
}

/**
 * Compute the backend placement for dropping a group header on another group.
 * Returns null when the drop is invalid or would not change group order.
 */
export function planGroupDrop(
  groups: string[],
  draggedName: string,
  targetName: string,
  position: SidebarDropPosition
): GroupMovePlan | null {
  if (draggedName === targetName) return null;
  if (!groups.includes(draggedName) || !groups.includes(targetName)) return null;

  let beforeName: string | null = null;
  if (position === "before") {
    beforeName = targetName;
  } else {
    const targetIndex = groups.indexOf(targetName);
    for (let i = targetIndex + 1; i < groups.length; i += 1) {
      if (groups[i] !== draggedName) {
        beforeName = groups[i];
        break;
      }
    }
  }

  const next = simulateGroupMove(groups, draggedName, beforeName);
  if (next.every((name, index) => name === groups[index])) return null;
  return { beforeName };
}

export function simulateGroupMove(
  groups: string[],
  draggedName: string,
  beforeName: string | null
): string[] {
  const next = [...groups];
  const from = next.indexOf(draggedName);
  if (from < 0) return next;
  next.splice(from, 1);
  const insertAt = beforeName === null ? -1 : next.indexOf(beforeName);
  if (insertAt >= 0) next.splice(insertAt, 0, draggedName);
  else next.push(draggedName);
  return next;
}
