<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import {
  clampContextMenuPosition,
  isMenuNavigationKey,
  nextMenuItemIndex,
  type ContextMenuAnchor,
} from "@/lib/contextMenu";

const props = withDefaults(
  defineProps<{
    open: boolean;
    anchor?: ContextMenuAnchor | null;
    keyboard?: boolean;
    label?: string;
  }>(),
  { anchor: null, keyboard: false, label: undefined }
);

const emit = defineEmits<{ (e: "close"): void }>();

const ESTIMATED_MENU_WIDTH = 208;
const ESTIMATED_MENU_HEIGHT = 280;

const menuEl = ref<HTMLElement | null>(null);
const position = ref({ left: 0, top: 0 });
let restoreFocusTo: HTMLElement | null = null;
let openSeq = 0;
let listening = false;

const menuStyle = computed(() => ({
  left: `${position.value.left}px`,
  top: `${position.value.top}px`,
}));

function enabledItems(): HTMLElement[] {
  const root = menuEl.value;
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>('[role="menuitem"]')).filter(
    (item) =>
      !item.hasAttribute("disabled") &&
      item.getAttribute("aria-disabled") !== "true" &&
      item.getAttribute("aria-hidden") !== "true"
  );
}

function focusItem(index: number) {
  const items = enabledItems();
  if (items.length === 0) {
    menuEl.value?.focus({ preventScroll: true });
    return;
  }
  const target = items[Math.min(items.length - 1, Math.max(0, index))];
  target?.focus({ preventScroll: true });
}

function updatePosition() {
  if (typeof window === "undefined" || !menuEl.value) return;
  const rect = menuEl.value.getBoundingClientRect();
  position.value = clampContextMenuPosition(
    props.anchor ?? { x: 0, y: 0 },
    {
      width: rect.width || ESTIMATED_MENU_WIDTH,
      height: rect.height || ESTIMATED_MENU_HEIGHT,
    },
    { width: window.innerWidth, height: window.innerHeight }
  );
}

function close() {
  emit("close");
}

function onWindowPointerDown(event: PointerEvent) {
  const root = menuEl.value;
  if (root && event.target instanceof Node && root.contains(event.target)) return;
  close();
}

function onWindowKeyDown(event: KeyboardEvent) {
  if (event.key !== "Escape") return;
  event.preventDefault();
  event.stopPropagation();
  close();
}

function attachListeners() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("pointerdown", onWindowPointerDown, true);
  window.addEventListener("keydown", onWindowKeyDown, true);
}

function detachListeners() {
  if (!listening || typeof window === "undefined") return;
  listening = false;
  window.removeEventListener("pointerdown", onWindowPointerDown, true);
  window.removeEventListener("keydown", onWindowKeyDown, true);
}

function onMenuKeyDown(event: KeyboardEvent) {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    close();
    return;
  }
  if (isMenuNavigationKey(event.key)) {
    const items = enabledItems();
    if (items.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = nextMenuItemIndex(current, items.length, event.key);
    if (next >= 0) items[next]?.focus({ preventScroll: true });
    return;
  }
  if (event.key === "Enter") {
    const active = document.activeElement as HTMLElement | null;
    if (
      active &&
      menuEl.value?.contains(active) &&
      active.getAttribute("role") === "menuitem" &&
      !active.hasAttribute("disabled") &&
      active.getAttribute("aria-disabled") !== "true"
    ) {
      event.preventDefault();
      event.stopPropagation();
      active.click();
    }
    return;
  }
  if (event.key === " " || event.key === "Spacebar") {
    event.stopPropagation();
  }
}

function onMenuClick(event: MouseEvent) {
  const target = event.target as HTMLElement | null;
  const item = target?.closest<HTMLElement>('[role="menuitem"]');
  if (!item) return;
  if (item.hasAttribute("disabled") || item.getAttribute("aria-disabled") === "true") return;
  if (menuEl.value && !menuEl.value.contains(item)) return;
  close();
}

async function onOpened() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const seq = ++openSeq;
  detachListeners();
  const active = document.activeElement;
  restoreFocusTo = active instanceof HTMLElement && active !== document.body ? active : null;
  position.value = clampContextMenuPosition(
    props.anchor ?? { x: 0, y: 0 },
    { width: ESTIMATED_MENU_WIDTH, height: ESTIMATED_MENU_HEIGHT },
    { width: window.innerWidth, height: window.innerHeight }
  );
  await nextTick();
  if (seq !== openSeq || !props.open) return;
  updatePosition();
  attachListeners();
  if (props.keyboard) focusItem(0);
  else menuEl.value?.focus({ preventScroll: true });
}

function onClosed() {
  openSeq++;
  detachListeners();
  const active = typeof document !== "undefined" ? document.activeElement : null;
  const root = menuEl.value;
  const focusInMenu = Boolean(root && active instanceof Node && root.contains(active));
  if (
    restoreFocusTo &&
    restoreFocusTo.isConnected &&
    (focusInMenu || !active || active === document.body)
  ) {
    restoreFocusTo.focus({ preventScroll: true });
  }
  restoreFocusTo = null;
}

watch(
  () => props.open,
  (open) => {
    if (open) void onOpened();
    else onClosed();
  },
  { immediate: true, flush: "sync" }
);

onBeforeUnmount(() => {
  openSeq++;
  detachListeners();
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="menuEl"
      role="menu"
      tabindex="-1"
      :aria-label="label"
      class="context-menu"
      :style="menuStyle"
      @keydown="onMenuKeyDown"
      @click="onMenuClick"
      @contextmenu.prevent
    >
      <slot />
    </div>
  </Teleport>
</template>

<style scoped>
.context-menu {
  position: fixed;
  z-index: var(--z-context-menu);
  width: 13rem;
  max-height: calc(100vh - 16px);
  overflow-y: auto;
  padding-top: 0.375rem;
  padding-bottom: 0.375rem;
  border-radius: 0.75rem;
  border: 1px solid var(--border);
  background: var(--bg-elevated);
  box-shadow: var(--shadow-lg);
  backdrop-filter: blur(12px);
  font-size: 0.75rem;
  color: var(--text-primary);
  outline: none;
}
</style>
