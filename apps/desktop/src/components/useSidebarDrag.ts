import { onUnmounted, ref, type ComputedRef } from "vue";
import { useWorkspaceStore } from "@/stores/workspace";
import { planGroupDrop, planSidebarDrop, type SidebarDropTarget } from "@/lib/sidebarOrder";

type WorkspaceStore = ReturnType<typeof useWorkspaceStore>;

interface PendingDrag {
  entity: "item" | "group";
  kind: "wc" | "repo";
  id: string;
  label: string;
  startX: number;
  startY: number;
  moved: boolean;
}

export function useSidebarDrag(
  store: WorkspaceStore,
  wcGroups: ComputedRef<string[]>,
  repoGroups: ComputedRef<string[]>
) {
  const dragItem = ref<{ kind: "wc" | "repo"; id: string } | null>(null);
  const dragOverItem = ref<SidebarDropTarget | null>(null);
  const dragGroup = ref<{ kind: "wc" | "repo"; name: string } | null>(null);
  const dragOverGroup = ref<{
    kind: "wc" | "repo";
    name: string;
    position: "before" | "after";
  } | null>(null);
  const dragOverTarget = ref<string | null>(null);
  const dragPos = ref<{ x: number; y: number } | null>(null);
  const dragGhostLabel = ref("");
  let pendingDrag: PendingDrag | null = null;

  function startPointerDrag(
    e: PointerEvent,
    base: Pick<PendingDrag, "entity" | "kind" | "id" | "label">
  ) {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, input, textarea, select")) return;
    pendingDrag = { ...base, startX: e.clientX, startY: e.clientY, moved: false };
    try {
      (e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }
    window.addEventListener("pointermove", onWindowPointerMove, { passive: false });
    window.addEventListener("pointerup", onWindowPointerUp);
    window.addEventListener("pointercancel", onWindowPointerCancel);
  }

  function onItemPointerDown(
    e: PointerEvent,
    kind: "wc" | "repo",
    id: string,
    label: string
  ) {
    startPointerDrag(e, { entity: "item", kind, id, label });
  }

  function onGroupPointerDown(e: PointerEvent, kind: "wc" | "repo", name: string) {
    startPointerDrag(e, { entity: "group", kind, id: name, label: name });
  }

  function findDropZone(x: number, y: number, kind: "wc" | "repo"): string | null {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const zone = el?.closest("[data-drop-kind]") as HTMLElement | null;
    if (!zone || zone.dataset.dropKind !== kind) return null;
    const raw = zone.dataset.dropGroup || "";
    return raw && raw !== "__ungrouped__" ? raw : null;
  }

  function onWindowPointerMove(e: PointerEvent) {
    if (!pendingDrag) return;
    if (!pendingDrag.moved) {
      if (Math.hypot(e.clientX - pendingDrag.startX, e.clientY - pendingDrag.startY) < 5) return;
      pendingDrag.moved = true;
      if (pendingDrag.entity === "group") {
        dragGroup.value = { kind: pendingDrag.kind, name: pendingDrag.id };
      } else {
        dragItem.value = { kind: pendingDrag.kind, id: pendingDrag.id };
      }
      dragGhostLabel.value = pendingDrag.label;
      document.body.style.userSelect = "none";
    }
    e.preventDefault();
    dragPos.value = { x: e.clientX, y: e.clientY };
    if (pendingDrag.entity === "group") {
      updateGroupDragHover(e.clientX, e.clientY, pendingDrag.kind, pendingDrag.id);
    } else {
      updateDragHover(e.clientX, e.clientY, pendingDrag.kind, pendingDrag.id);
    }
  }

  function updateDragHover(x: number, y: number, kind: "wc" | "repo", draggedId: string) {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const itemEl = el?.closest("[data-drop-item-kind]") as HTMLElement | null;
    if (
      itemEl &&
      itemEl.dataset.dropItemKind === kind &&
      itemEl.dataset.dropItemId &&
      itemEl.dataset.dropItemId !== draggedId
    ) {
      const rect = itemEl.getBoundingClientRect();
      const rawGroup = itemEl.dataset.dropItemGroup || "";
      dragOverItem.value = {
        kind,
        id: itemEl.dataset.dropItemId,
        group: rawGroup || null,
        position: y < rect.top + rect.height / 2 ? "before" : "after",
      };
      dragOverTarget.value = null;
      return;
    }
    dragOverItem.value = null;
    const zone = el?.closest("[data-drop-kind]") as HTMLElement | null;
    const raw = zone && zone.dataset.dropKind === kind ? zone.dataset.dropGroup || "" : null;
    dragOverTarget.value =
      raw === null ? null : `${kind}:${raw && raw !== "__ungrouped__" ? raw : "__ungrouped__"}`;
  }

  function itemDropStyle(kind: "wc" | "repo", id: string) {
    const target = dragOverItem.value;
    if (!target || target.kind !== kind || target.id !== id) return null;
    return {
      boxShadow:
        target.position === "before"
          ? "0 -2px 0 0 var(--accent)"
          : "0 2px 0 0 var(--accent)",
    };
  }

  function updateGroupDragHover(
    x: number,
    y: number,
    kind: "wc" | "repo",
    draggedName: string
  ) {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const block = el?.closest("[data-drop-group-block-kind]") as HTMLElement | null;
    const name = block?.dataset.dropGroupBlockName || "";
    if (block && block.dataset.dropGroupBlockKind === kind && name && name !== draggedName) {
      const rect = block.getBoundingClientRect();
      dragOverGroup.value = {
        kind,
        name,
        position: y < rect.top + rect.height / 2 ? "before" : "after",
      };
      dragOverItem.value = null;
      dragOverTarget.value = null;
      return;
    }
    dragOverGroup.value = null;
    dragOverTarget.value = null;
  }

  function groupDropStyle(kind: "wc" | "repo", name: string) {
    const target = dragOverGroup.value;
    if (!target || target.kind !== kind || target.name !== name) return null;
    return {
      boxShadow:
        target.position === "before"
          ? "0 -2px 0 0 var(--accent)"
          : "0 2px 0 0 var(--accent)",
    };
  }

  function currentGroupOf(kind: "wc" | "repo", id: string): string | null {
    return kind === "wc"
      ? store.config.workingCopies.find((w) => w.id === id)?.group ?? null
      : store.config.repositories.find((r) => r.id === id)?.group ?? null;
  }

  async function applyGroupDrop(kind: "wc" | "repo", id: string, group: string | null) {
    if (currentGroupOf(kind, id) === group) return;
    if (kind === "wc") await store.reorderWorkingCopy(id, group, null);
    else await store.reorderRepository(id, group, null);
  }

  async function applyItemDrop(kind: "wc" | "repo", id: string, target: SidebarDropTarget) {
    const items = kind === "wc" ? store.config.workingCopies : store.config.repositories;
    const plan = planSidebarDrop(items, id, target);
    if (!plan) return;
    if (kind === "wc") await store.reorderWorkingCopy(id, plan.group, plan.beforeId);
    else await store.reorderRepository(id, plan.group, plan.beforeId);
  }

  async function applyGroupOrderDrop(
    kind: "wc" | "repo",
    name: string,
    target: { name: string; position: "before" | "after" }
  ) {
    const groups = kind === "wc" ? wcGroups.value : repoGroups.value;
    const plan = planGroupDrop(groups, name, target.name, target.position);
    if (!plan) return;
    await store.reorderGroup(kind, name, plan.beforeName);
  }

  function cleanupPointerDrag() {
    pendingDrag = null;
    dragItem.value = null;
    dragOverItem.value = null;
    dragGroup.value = null;
    dragOverGroup.value = null;
    dragOverTarget.value = null;
    dragPos.value = null;
    dragGhostLabel.value = "";
    document.body.style.userSelect = "";
    window.removeEventListener("pointermove", onWindowPointerMove);
    window.removeEventListener("pointerup", onWindowPointerUp);
    window.removeEventListener("pointercancel", onWindowPointerCancel);
  }

  function suppressClickAfterDrag() {
    const block = (ev: MouseEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
    };
    window.addEventListener("click", block, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener("click", block, { capture: true }), 220);
  }

  function onWindowPointerUp(e: PointerEvent) {
    const drag = pendingDrag;
    if (!drag) return;
    if (drag.moved) {
      if (drag.entity === "group") {
        updateGroupDragHover(e.clientX, e.clientY, drag.kind, drag.id);
        const groupTarget = dragOverGroup.value;
        cleanupPointerDrag();
        suppressClickAfterDrag();
        if (groupTarget) {
          void applyGroupOrderDrop(drag.kind, drag.id, groupTarget);
        }
        return;
      }
      updateDragHover(e.clientX, e.clientY, drag.kind, drag.id);
      const itemTarget = dragOverItem.value;
      const group = findDropZone(e.clientX, e.clientY, drag.kind);
      const zoneFound = (() => {
        const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
        const z = el?.closest("[data-drop-kind]") as HTMLElement | null;
        return Boolean(z && z.dataset.dropKind === drag.kind);
      })();
      cleanupPointerDrag();
      suppressClickAfterDrag();
      if (itemTarget) {
        void applyItemDrop(drag.kind, drag.id, itemTarget);
      } else if (zoneFound) {
        void applyGroupDrop(drag.kind, drag.id, group);
      }
      return;
    }
    cleanupPointerDrag();
  }

  function onWindowPointerCancel() {
    if (pendingDrag?.moved) suppressClickAfterDrag();
    cleanupPointerDrag();
  }

  onUnmounted(cleanupPointerDrag);

  return {
    dragItem,
    dragGroup,
    dragOverTarget,
    dragPos,
    dragGhostLabel,
    onItemPointerDown,
    onGroupPointerDown,
    itemDropStyle,
    groupDropStyle,
    cleanupPointerDrag,
  };
}
