<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { FileCode2, X, Eye } from "lucide-vue-next";
import { computeVirtualWindow } from "@/lib/virtualWindow";
import { highlightCodeLine } from "@/lib/diff";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import type { BlameLine } from "@/types/svn";
import GuideButton from "./GuideButton.vue";

const store = useWorkspaceStore();
const { t } = useI18n();

const activeRev = ref<number | null>(null);
const revInput = ref<string>("");

const BLAME_ROW_HEIGHT = 20;
const BLAME_OVERSCAN = 30;
const BLAME_VIRTUAL_THRESHOLD = 150;
const blameScrollEl = ref<HTMLElement | null>(null);
const blameScrollTop = ref(0);
const blameViewportH = ref(600);
let blameScrollRaf = 0;
let blameResizeObs: ResizeObserver | null = null;

function onBlameScroll(e: Event) {
  const el = e.target as HTMLElement | null;
  if (!el || blameScrollRaf) return;
  blameScrollRaf = requestAnimationFrame(() => {
    blameScrollRaf = 0;
    blameScrollTop.value = el.scrollTop;
    if (el.clientHeight > 0) blameViewportH.value = el.clientHeight;
  });
}

watch(blameScrollEl, (el) => {
  blameResizeObs?.disconnect();
  blameResizeObs = null;
  if (!el) return;
  if (el.clientHeight > 0) blameViewportH.value = el.clientHeight;
  if (typeof ResizeObserver !== "undefined") {
    blameResizeObs = new ResizeObserver(() => {
      if (el.clientHeight > 0) blameViewportH.value = el.clientHeight;
    });
    blameResizeObs.observe(el);
  }
});

watch(
  () => [store.blamePath, store.blameRevision],
  () => {
    blameScrollTop.value = 0;
    if (blameScrollEl.value) blameScrollEl.value.scrollTop = 0;
  }
);

onBeforeUnmount(() => {
  if (blameScrollRaf) cancelAnimationFrame(blameScrollRaf);
  blameResizeObs?.disconnect();
});

const blameWindow = computed(() =>
  computeVirtualWindow(
    store.blameLines.length,
    blameScrollTop.value,
    blameViewportH.value,
    BLAME_ROW_HEIGHT,
    BLAME_OVERSCAN,
    BLAME_VIRTUAL_THRESHOLD
  )
);
const visibleBlameLines = computed(() =>
  store.blameLines.slice(blameWindow.value.start, blameWindow.value.end)
);

function shortDate(iso: string): string {
  if (!iso) return "";
  return iso.slice(0, 10);
}

function revColor(rev?: number | null): string {
  if (!rev) return "var(--text-muted)";
  const hue = (rev * 67) % 360;
  return `hsl(${hue} 65% 50%)`;
}

function revTint(rev?: number | null): string {
  if (!rev) return "transparent";
  const hue = (rev * 67) % 360;
  return `hsla(${hue}, 70%, 50%, 0.10)`;
}

function applyRevision() {
  const raw = revInput.value.trim();
  if (!raw) {
    store.blameRevision = null;
    store.blameInfo = null;
  } else {
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return;
    store.blameRevision = Math.floor(n);
  }
  store.reloadBlame();
}

function goPrevious() {
  const base = store.blameRevision ?? store.activeWc?.revision ?? 1;
  const next = Math.max(1, base - 1);
  store.blameRevision = next;
  revInput.value = String(next);
  store.reloadBlame();
}

function backToWorking() {
  store.blameRevision = null;
  store.blameInfo = null;
  revInput.value = "";
  store.reloadBlame();
}

function toggleIgnoreWs() {
  store.blameIgnoreWhitespace = !store.blameIgnoreWhitespace;
  store.reloadBlame();
}

function onRowClick(line: BlameLine) {
  if (!line.revision) return;
  activeRev.value = line.revision;
  store.loadRevisionInfo(line.revision);
}

const revisionSummary = computed(() => {
  if (store.blameRevision == null) return t("blameWorkingCopy");
  return `r${store.blameRevision}`;
});
</script>

<template>
  <div class="flex flex-col h-full overflow-hidden" style="background: var(--bg-surface)">
    <div
      class="h-10 shrink-0 px-3 border-b flex items-center justify-between gap-2"
      style="background: var(--bg-window); border-color: var(--border)"
    >
      <div class="text-xs font-mono-code truncate flex items-center gap-2">
        <span>{{ store.blamePath || t("blameEmptyHeader") }}</span>
        <span
          class="px-1.5 py-0.5 rounded text-[10px]"
          :style="store.blameRevision != null ? 'background: var(--bg-selected); color: var(--accent)' : 'background: var(--bg-subtle); color: var(--text-muted)'"
        >
          {{ revisionSummary }}
        </span>
      </div>
      <div class="flex items-center gap-1.5">
        <input
          v-model="revInput"
          type="number"
          min="1"
          :placeholder="t('blameRevPlaceholder')"
          class="w-20 h-7 px-2 rounded-md border text-xs font-mono-code outline-none"
          style="background: var(--bg-surface); border-color: var(--border)"
          @keydown.enter="applyRevision"
          @change="applyRevision"
        />
        <button
          v-if="store.blamePath"
          class="px-2 h-7 rounded-md border text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border); color: var(--text-secondary)"
          :title="t('blamePrevRev')"
          @click="goPrevious"
        >
          ← {{ t("blamePrevRev") }}
        </button>
        <button
          v-if="store.blameRevision != null"
          class="px-2 h-7 rounded-md border text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border); color: var(--text-secondary)"
          @click="backToWorking"
        >
          {{ t("blameBack") }}
        </button>
        <button
          class="px-2 h-7 rounded-md border text-xs font-medium flex items-center gap-1 hover:bg-black/5 dark:hover:bg-white/5"
          :style="
            store.blameIgnoreWhitespace
              ? 'border-color: var(--accent); color: var(--accent); background: var(--bg-selected)'
              : 'border-color: var(--border); color: var(--text-secondary)'
          "
          :title="t('ignoreWhitespaceLabel')"
          @click="toggleIgnoreWs"
        >
          <Eye class="w-3.5 h-3.5" />
          <span>{{ t("blameIgnoreWs") }}</span>
        </button>
        <button
          v-if="store.blamePath"
          class="px-2 h-7 rounded-md border text-xs font-medium flex items-center gap-1 hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border); color: var(--text-secondary)"
          :title="t('openInEditor')"
          @click="store.openInEditor(store.blamePath)"
        >
          <FileCode2 class="w-3.5 h-3.5" />
          <span class="hidden lg:inline">{{ t("openInEditor") }}</span>
        </button>
        <GuideButton :context="{ view: 'svn-blame' }" />
        <span class="text-xs tabular-nums" style="color: var(--text-muted)">
          {{ t("linesCount", { n: store.blameLines.length }) }}
        </span>
      </div>
    </div>

    <!-- Revision info strip -->
    <div
      v-if="store.blameInfo"
      class="px-3 py-2 border-b flex items-start gap-2 text-xs shrink-0"
      style="background: var(--bg-subtle); border-color: var(--border-subtle)"
    >
      <span
        class="px-1.5 py-0.5 rounded font-mono-code font-semibold shrink-0"
        :style="`color: ${revColor(store.blameInfo.revision)}; background: ${revTint(store.blameInfo.revision)}`"
      >
        r{{ store.blameInfo.revision }}
      </span>
      <div class="min-w-0 flex-1">
        <div class="font-medium">
          {{ store.blameInfo.author || t("unknownLabel") }}
          <span class="font-normal" style="color: var(--text-muted)">· {{ shortDate(store.blameInfo.date) }}</span>
        </div>
        <div class="mt-0.5 whitespace-pre-wrap" style="color: var(--text-secondary)">
          {{ store.blameInfo.message || t("noCommitMessage") }}
        </div>
      </div>
      <button class="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10" @click="store.blameInfo = null">
        <X class="w-3.5 h-3.5" />
      </button>
    </div>

    <div
      v-if="store.blameLoading"
      class="flex-1 flex items-center justify-center text-xs"
      style="color: var(--text-muted)"
    >
      {{ t("runningBlame") }}
    </div>

    <div
      v-else-if="store.blameLines.length === 0"
      class="flex-1 flex flex-col items-center justify-center gap-2 text-xs"
      style="color: var(--text-muted)"
    >
      <span>{{ t("blameEmptyBody") }}</span>
      <GuideButton
        :question="t('guideQuestionEmpty')"
        :context="{ view: 'svn-blame', surface: 'empty-state' }"
      />
    </div>

    <div
      v-else
      ref="blameScrollEl"
      class="flex-1 overflow-auto font-mono-code leading-5 select-text pane-isolated"
      style="font-size: var(--code-font-size, 12px)"
      @scroll.passive="onBlameScroll"
    >
      <table class="w-full border-collapse">
        <tbody>
          <tr v-if="blameWindow.topPad > 0" aria-hidden="true">
            <td colspan="5" :style="{ height: blameWindow.topPad + 'px', padding: 0, border: 0 }" />
          </tr>
          <tr
            v-for="line in visibleBlameLines"
            :key="line.lineNumber"
            class="cursor-pointer transition-colors hover:bg-black/5 dark:hover:bg-white/5"
            :style="activeRev === line.revision && line.revision ? `background: ${revTint(line.revision)}` : ''"
            @click="onRowClick(line)"
          >
            <td
              class="w-16 px-2 text-right tabular-nums text-[11px] border-r font-semibold"
              :style="`border-color: var(--border-subtle); color: ${revColor(line.revision)}`"
            >
              {{ line.revision ? `r${line.revision}` : "" }}
            </td>
            <td
              class="w-28 px-2 truncate text-[11px] border-r"
              style="border-color: var(--border-subtle); color: var(--text-secondary)"
            >
              {{ line.author }}
            </td>
            <td
              class="w-24 px-2 tabular-nums text-[11px] border-r"
              style="border-color: var(--border-subtle); color: var(--text-muted)"
            >
              {{ shortDate(line.date) }}
            </td>
            <td
              class="w-11 px-2 text-right tabular-nums text-[11px] border-r select-none"
              style="border-color: var(--border-subtle); color: var(--text-muted)"
            >
              {{ line.lineNumber }}
            </td>
            <td class="px-3 whitespace-pre"><span v-html="highlightCodeLine(line.content)" /></td>
          </tr>
          <tr v-if="blameWindow.bottomPad > 0" aria-hidden="true">
            <td colspan="5" :style="{ height: blameWindow.bottomPad + 'px', padding: 0, border: 0 }" />
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
