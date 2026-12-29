<script setup lang="ts">
import { onUnmounted, ref } from "vue";
import { Trash2, X } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import { api } from "@/lib/tauri";
import GuideButton from "./GuideButton.vue";

const store = useWorkspaceStore();
const { t } = useI18n();

const DEFAULT_HEIGHT = 260;
const savedHeight = Number(localStorage.getItem("kestrel.transcriptHeight"));
const height = ref<number>(savedHeight > 0 ? savedHeight : DEFAULT_HEIGHT);
const drag = ref(false);

function clampHeight(h: number): number {
  const max = Math.max(220, Math.floor(window.innerHeight * 0.75));
  return Math.min(max, Math.max(120, Math.round(h)));
}

function startResize(e: PointerEvent) {
  e.preventDefault();
  stopResize?.();
  const startY = e.clientY;
  const startH = height.value;
  drag.value = true;
  document.body.style.cursor = "row-resize";
  document.body.style.userSelect = "none";
  const onMove = (ev: PointerEvent) => {
    height.value = clampHeight(startH - (ev.clientY - startY));
  };
  const cleanup = () => {
    drag.value = false;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    stopResize = null;
  };
  const onUp = () => {
    localStorage.setItem("kestrel.transcriptHeight", String(height.value));
    cleanup();
  };
  stopResize = cleanup;
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
}
let stopResize: (() => void) | null = null;
onUnmounted(() => stopResize?.());

function toggleTall() {
  const tall = Math.floor(window.innerHeight * 0.55);
  height.value = height.value > tall * 0.9 ? DEFAULT_HEIGHT : clampHeight(tall);
  localStorage.setItem("kestrel.transcriptHeight", String(height.value));
}

async function clear() {
  await api.clearTranscript();
  await store.refreshTranscript();
}
</script>

<template>
  <div
    v-if="store.showTranscript"
    class="shrink-0 flex flex-col overflow-hidden border-t"
    :style="{ height: height + 'px', background: 'var(--bg-window)', borderColor: 'var(--border)' }"
  >
    <!-- Draggable height handle -->
    <div
      class="transcript-resizer shrink-0"
      :class="{ active: drag }"
      :title="t('resizeTip')"
      @pointerdown="startResize"
      @dblclick="toggleTall"
    >
      <span class="transcript-grip" />
    </div>

    <div
      class="h-8 shrink-0 px-3 border-b flex items-center justify-between text-xs"
      style="background: var(--bg-subtle); border-color: var(--border-subtle)"
    >
      <span class="font-semibold">{{ t("transcriptTitle", { n: store.transcript.length }) }}</span>
      <div class="flex items-center gap-1">
        <button class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10" :title="t('clear')" @click="clear">
          <Trash2 class="w-3.5 h-3.5" />
        </button>
        <button
          class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
          :title="t('close')"
          @click="store.showTranscript = false"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>

    <div class="flex-1 overflow-y-auto p-2.5 space-y-2 font-mono-code text-[11px] select-text pane-isolated">
      <div
        v-if="store.transcript.length === 0"
        class="p-4 text-center flex flex-col items-center gap-2"
        style="color: var(--text-muted)"
      >
        <span>{{ t("noCommandsYet") }}</span>
        <GuideButton
          :question="t('guideQuestionEmpty')"
          :context="{ view: 'transcript', surface: 'empty-state' }"
        />
      </div>
      <div
        v-for="item in [...store.transcript].reverse()"
        :key="item.id"
        class="p-2.5 rounded-lg border"
        style="background: var(--bg-surface); border-color: var(--border-subtle)"
      >
        <div class="flex items-center justify-between gap-2">
          <span class="font-medium truncate flex items-center gap-1.5 min-w-0">
            <span
              class="px-1.5 py-0.5 rounded text-[9.5px] font-semibold shrink-0"
              :style="
                item.ok
                  ? 'background: var(--diff-add-bg); color: var(--success)'
                  : 'background: var(--diff-del-bg); color: var(--danger)'
              "
            >
              {{ item.ok ? "OK" : `ERR ${item.exitCode ?? "?"}` }}
            </span>
            <span class="truncate" style="color: var(--text-primary)">$ {{ item.command }}</span>
          </span>
          <span class="flex items-center gap-1.5 shrink-0">
            <GuideButton
              compact
              :question="t('guideQuestionCommand')"
              :context="{ view: 'transcript', command: item.command }"
            />
            <span
              class="tabular-nums px-1.5 py-0.5 rounded text-[10px]"
              style="background: var(--bg-subtle); color: var(--text-muted)"
            >
              {{ item.durationMs }}ms
            </span>
          </span>
        </div>
        <pre v-if="item.stderr" class="mt-1.5 text-danger whitespace-pre-wrap">{{ item.stderr }}</pre>
        <pre
          v-if="item.stdout && (item.stdout.trim() || item.stdout.length > 0)"
          class="mt-1.5 whitespace-pre-wrap"
          style="color: var(--text-secondary)"
        >{{ item.stdout }}</pre>
      </div>
    </div>
  </div>
</template>

<style scoped>
.transcript-resizer {
  height: 8px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: row-resize;
  flex-shrink: 0;
  transition: background-color 0.12s ease;
}
.transcript-resizer:hover,
.transcript-resizer.active {
  background: var(--bg-selected);
}
.transcript-grip {
  width: 44px;
  height: 3px;
  border-radius: 999px;
  background: var(--border);
  transition: background-color 0.12s ease, width 0.12s ease;
}
.transcript-resizer:hover .transcript-grip,
.transcript-resizer.active .transcript-grip {
  background: var(--accent);
  width: 64px;
}
</style>
