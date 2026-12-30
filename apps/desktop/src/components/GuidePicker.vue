<script setup lang="ts">
import { onBeforeUnmount, watch } from "vue";
import { HelpCircle } from "lucide-vue-next";
import { useGuideStore } from "@/stores/guide";
import { useAssistantStore } from "@/stores/assistant";
import { useI18n } from "@/lib/i18n";
import { guideContextFromElement, guidePickTargetElement } from "@/lib/guidePick";

const guide = useGuideStore();
const assistant = useAssistantStore();
const { t } = useI18n();

const SWALLOWED_EVENTS = ["pointerdown", "mousedown", "pointerup", "mouseup", "click"] as const;
let highlighted: Element | null = null;

function clearHighlight() {
  if (!highlighted) return;
  highlighted.classList.remove("guide-pick-highlight");
  highlighted = null;
}

function hostFor(target: EventTarget | null): Element | null {
  if (typeof Element === "undefined" || !(target instanceof Element)) return null;
  return guidePickTargetElement(target) as Element | null;
}

function onPointerMove(e: Event) {
  const host = hostFor(e.target);
  if (host === highlighted) return;
  clearHighlight();
  if (host) {
    host.classList.add("guide-pick-highlight");
    highlighted = host;
  }
}

function onSwallow(e: Event) {
  if (
    typeof Element !== "undefined" &&
    e.target instanceof Element &&
    e.target.closest("[data-guide-pick-toggle]")
  ) {
    return;
  }
  e.preventDefault();
  e.stopPropagation();
  if (e.type !== "click") return;
  clearHighlight();
  const context =
    typeof Element !== "undefined" && e.target instanceof Element
      ? guideContextFromElement(e.target)
      : null;
  // Clicking anywhere explains the best matching target, falling back to the active view.
  void guide.askPicked(context ?? {});
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  e.preventDefault();
  e.stopImmediatePropagation();
  guide.stopPicking();
}

function attach() {
  if (typeof document === "undefined") return;
  document.documentElement.classList.add("guide-picking");
  document.addEventListener("pointermove", onPointerMove, true);
  for (const type of SWALLOWED_EVENTS) document.addEventListener(type, onSwallow, true);
  window.addEventListener("keydown", onKeyDown, true);
}

function detach() {
  clearHighlight();
  if (typeof document === "undefined") return;
  document.documentElement.classList.remove("guide-picking");
  document.removeEventListener("pointermove", onPointerMove, true);
  for (const type of SWALLOWED_EVENTS) document.removeEventListener(type, onSwallow, true);
  window.removeEventListener("keydown", onKeyDown, true);
}

watch(
  () => guide.picking,
  (picking, wasPicking) => {
    if (picking) attach();
    else if (wasPicking) detach();
  }
);

onBeforeUnmount(detach);
</script>

<template>
  <button
    type="button"
    data-guide-pick-toggle
    class="guide-pick-toggle"
    :class="{ active: guide.picking, shifted: assistant.showPanel }"
    :style="{
      right: assistant.showPanel
        ? `calc(min(${assistant.panelWidth}px, 42vw) + 14px)`
        : undefined,
    }"
    :title="t('guideOpenTip')"
    :aria-label="t('guideOpenTip')"
    :aria-pressed="guide.picking"
    @click="guide.togglePicking()"
  >
    <HelpCircle class="w-4 h-4" />
  </button>

  <div v-if="guide.picking" class="guide-pick-hint" role="status">
    <HelpCircle class="w-3.5 h-3.5 shrink-0" />
    <span>{{ t("guidePickHint") }}</span>
  </div>
</template>

<style scoped>
.guide-pick-toggle {
  position: fixed;
  right: 14px;
  bottom: 14px;
  z-index: 65;
  width: 34px;
  height: 34px;
  border-radius: 9999px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--border);
  background: var(--bg-elevated);
  color: var(--text-secondary);
  box-shadow: var(--shadow-md);
  transition: background-color 0.12s ease, color 0.12s ease, border-color 0.12s ease,
    right 360ms cubic-bezier(0.22, 1, 0.36, 1);
}
@media (prefers-reduced-motion: reduce) {
  .guide-pick-toggle {
    transition: none;
  }
}
.guide-pick-toggle:hover {
  color: var(--accent);
  border-color: var(--accent);
}
.guide-pick-toggle.active {
  background: var(--accent);
  border-color: var(--accent);
  color: #fff;
}
.guide-pick-hint {
  position: fixed;
  top: 56px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 80;
  pointer-events: none;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 9999px;
  border: 1px solid var(--border);
  background: var(--bg-elevated);
  color: var(--text-primary);
  font-size: 11.5px;
  font-weight: 500;
  box-shadow: var(--shadow-md);
  white-space: nowrap;
}
</style>

<style>
html.guide-picking,
html.guide-picking * {
  cursor: crosshair !important;
}
html.guide-picking [data-guide-pick-toggle] {
  cursor: pointer !important;
}
.guide-pick-highlight {
  outline: 2px solid var(--accent) !important;
  outline-offset: 2px !important;
}
</style>
