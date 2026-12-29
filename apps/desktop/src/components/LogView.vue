<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { Search, X, Sparkles, ChevronDown, Network, GitCompare, Undo2 } from "lucide-vue-next";
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from "reka-ui";
import { splitFilePath } from "@/lib/gitRefs";
import { computeVirtualWindow } from "@/lib/virtualWindow";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import type { LogEntry } from "@/types/svn";
import DiffViewer from "./DiffViewer.vue";
import FileTypeIcon from "./FileTypeIcon.vue";
import GuideButton from "./GuideButton.vue";

const store = useWorkspaceStore();
const { t } = useI18n();

const selectedEntry = computed(
  () => store.logEntries.find((e) => e.revision === store.selectedLogRev) ?? null
);
const selectedFilePath = ref<string | null>(null);
watch(
  () => store.selectedLogRev,
  () => {
    selectedFilePath.value = null;
  }
);

function selectRevision(rev: number) {
  selectedFilePath.value = null;
  store.selectLogRevision(rev);
}

function selectRevisionFile(rev: number, path: string) {
  if (selectedFilePath.value === path) {
    selectedFilePath.value = null;
    store.selectLogRevision(rev, null);
  } else {
    selectedFilePath.value = path;
    store.selectLogRevision(rev, path);
  }
}

// Filters
const authorFilter = ref("");
const dateFrom = ref("");
const dateTo = ref("");

const authors = computed(() => {
  const set = new Set<string>();
  for (const e of store.logEntries) {
    if (e.author) set.add(e.author);
  }
  return Array.from(set).sort();
});

const visibleEntries = computed(() => {
  return store.logEntries.filter((e) => {
    if (authorFilter.value && e.author !== authorFilter.value) return false;
    if (dateFrom.value && e.date.slice(0, 10) < dateFrom.value) return false;
    if (dateTo.value && e.date.slice(0, 10) > dateTo.value) return false;
    return true;
  });
});

const LOG_ROW_HEIGHT = 32;
const LOG_OVERSCAN = 20;
const LOG_VIRTUAL_THRESHOLD = 100;
const logScrollEl = ref<HTMLElement | null>(null);
const logScrollTop = ref(0);
const logViewportH = ref(360);
let logScrollRaf = 0;
let logResizeObs: ResizeObserver | null = null;

function onLogScroll(e: Event) {
  const el = e.target as HTMLElement | null;
  if (!el || logScrollRaf) return;
  logScrollRaf = requestAnimationFrame(() => {
    logScrollRaf = 0;
    logScrollTop.value = el.scrollTop;
    if (el.clientHeight > 0) logViewportH.value = el.clientHeight;
  });
}

watch(logScrollEl, (el) => {
  logResizeObs?.disconnect();
  logResizeObs = null;
  if (!el) return;
  if (el.clientHeight > 0) logViewportH.value = el.clientHeight;
  if (typeof ResizeObserver !== "undefined") {
    logResizeObs = new ResizeObserver(() => {
      if (el.clientHeight > 0) logViewportH.value = el.clientHeight;
    });
    logResizeObs.observe(el);
  }
});

onBeforeUnmount(() => {
  if (logScrollRaf) cancelAnimationFrame(logScrollRaf);
  logResizeObs?.disconnect();
});

const logWindow = computed(() =>
  computeVirtualWindow(
    visibleEntries.value.length,
    logScrollTop.value,
    logViewportH.value,
    LOG_ROW_HEIGHT,
    LOG_OVERSCAN,
    LOG_VIRTUAL_THRESHOLD
  )
);
const renderedEntries = computed(() =>
  visibleEntries.value.slice(logWindow.value.start, logWindow.value.end)
);

function prevEntry(entry: LogEntry): LogEntry | null {
  const idx = store.logEntries.findIndex((e) => e.revision === entry.revision);
  if (idx < 0) return null;
  return store.logEntries[idx + 1] ?? null;
}

function compareWithPrevious(entry: LogEntry) {
  const prev = prevEntry(entry);
  if (!prev) return;
  store.loadLogRangeDiff(prev.revision, entry.revision);
}

// AI + Compare range popovers
const showRangePopover = ref(false);
const rangeFrom = ref<number | null>(null);
const rangeTo = ref<number | null>(null);

function openRangePopover() {
  showRangePopover.value = !showRangePopover.value;
  if (showRangePopover.value) {
    const latest = store.logEntries[0]?.revision ?? store.selectedLogRev ?? 0;
    rangeTo.value = latest;
    rangeFrom.value = store.selectedLogRev ?? store.logEntries[1]?.revision ?? latest;
  }
}

function submitRangeSummary() {
  if (rangeFrom.value == null || rangeTo.value == null) return;
  showRangePopover.value = false;
  store.summarizeAiRevisions(rangeFrom.value, rangeTo.value);
}

const showComparePopover = ref(false);
const compareFrom = ref<number | null>(null);
const compareTo = ref<number | null>(null);

function openComparePopover() {
  showComparePopover.value = !showComparePopover.value;
  if (showComparePopover.value) {
    const latest = store.logEntries[0]?.revision ?? store.selectedLogRev ?? 0;
    compareTo.value = latest;
    compareFrom.value = store.selectedLogRev ?? store.logEntries[1]?.revision ?? latest;
  }
}

function submitCompareDiff() {
  if (compareFrom.value == null || compareTo.value == null) return;
  showComparePopover.value = false;
  store.loadLogRangeDiff(compareFrom.value, compareTo.value);
}

function confirmUndo(entry: LogEntry) {
  store.askConfirm({
    title: t("undoRevisionTitle", { rev: entry.revision }),
    description: t("undoRevisionDesc", { rev: entry.revision }),
    confirmLabel: t("undoRevisionBtn"),
    danger: true,
    onConfirm: () => store.reverseMergeRevision(entry.revision, store.logFilePath),
  });
}

function highlightParts(text: string, query: string): { text: string; hit: boolean }[] {
  const q = query.trim();
  if (!q) return [{ text, hit: false }];
  const lower = text.toLowerCase();
  const target = q.toLowerCase();
  const parts: { text: string; hit: boolean }[] = [];
  let pos = 0;
  while (pos < text.length) {
    const idx = lower.indexOf(target, pos);
    if (idx < 0) {
      parts.push({ text: text.slice(pos), hit: false });
      break;
    }
    if (idx > pos) parts.push({ text: text.slice(pos, idx), hit: false });
    parts.push({ text: text.slice(idx, idx + q.length), hit: true });
    pos = idx + q.length;
  }
  return parts;
}

function firstLine(msg: string): string {
  return (msg || "").split(/\r?\n/, 1)[0]?.trim() || "";
}

function restBody(msg: string): string {
  const idx = (msg || "").indexOf("\n");
  if (idx < 0) return "";
  return msg.slice(idx + 1).trim();
}

function formatDateTime(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace("T", " ");
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function actionClass(action: string): string {
  switch (action) {
    case "A":
      return "bg-success/20 text-success";
    case "D":
      return "bg-danger/20 text-danger";
    case "M":
      return "bg-warning/20 text-warning";
    default:
      return "bg-info/20 text-info";
  }
}
</script>

<template>
  <div class="log-view flex flex-col h-full overflow-hidden text-xs" @click="showRangePopover = false; showComparePopover = false">
    <!-- Search & filter bar -->
    <div
      class="min-h-10 shrink-0 px-3 py-1.5 border-b flex items-center justify-between gap-2 flex-wrap"
      style="background: var(--bg-window); border-color: var(--border)"
    >
      <div class="flex items-center gap-2 min-w-0 flex-wrap flex-1">
        <div
          class="flex items-center gap-1.5 px-2 h-7 rounded-md border flex-1 min-w-40 max-w-xs"
          style="background: var(--bg-surface); border-color: var(--border)"
        >
          <Search class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
          <input
            v-model="store.logSearch"
            type="text"
            :placeholder="t('logSearchPlaceholder')"
            class="bg-transparent outline-none text-xs w-full"
            @keydown.enter="store.loadLog()"
          />
        </div>

        <select
          v-model="authorFilter"
          class="h-7 px-1.5 rounded-md border text-xs outline-none max-w-[130px]"
          style="background: var(--bg-surface); border-color: var(--border); color: var(--text-secondary)"
        >
          <option value="">{{ t("logAllAuthors") }}</option>
          <option v-for="a in authors" :key="a" :value="a">{{ a }}</option>
        </select>

        <div class="hidden lg:flex items-center gap-1 text-xs" style="color: var(--text-muted)">
          <input
            v-model="dateFrom"
            type="date"
            class="h-7 px-1.5 rounded-md border text-xs outline-none"
            style="background: var(--bg-surface); border-color: var(--border)"
            :title="t('aiRangeFrom')"
          />
          <span>–</span>
          <input
            v-model="dateTo"
            type="date"
            class="h-7 px-1.5 rounded-md border text-xs outline-none"
            style="background: var(--bg-surface); border-color: var(--border)"
            :title="t('aiRangeTo')"
          />
        </div>

        <div
          v-if="store.logFilePath || store.logRemoteUrl"
          class="px-2 py-1 rounded-md text-[11px] flex items-center gap-1.5 font-mono-code max-w-sm truncate"
          style="background: var(--bg-selected); color: var(--accent)"
        >
          <span class="truncate">
            {{
              store.logRemoteUrl
                ? store.logRemoteUrl
                : t("fileHistoryFilter", { path: store.logFilePath || "" })
            }}
          </span>
          <button
            class="hover:opacity-70 shrink-0"
            :title="t('clearFilter')"
            @click="store.clearFileHistoryFilter()"
          >
            <X class="w-3 h-3" />
          </button>
        </div>
      </div>

      <div class="flex items-center gap-1.5 shrink-0">
        <!-- Compare range diff -->
        <div class="relative">
          <button
            class="px-2 h-7 rounded-md border text-xs font-medium flex items-center gap-1 hover:bg-black/5 dark:hover:bg-white/5"
            style="border-color: var(--border); color: var(--text-secondary)"
            @click.stop="openComparePopover"
          >
            <GitCompare class="w-3.5 h-3.5" />
            <span class="hidden xl:inline">{{ t("logCompareBtn") }}</span>
            <ChevronDown class="w-3 h-3 opacity-60" />
          </button>
          <div
            v-if="showComparePopover"
            class="absolute right-0 mt-1 z-50 w-64 p-3 rounded-lg border shadow-xl space-y-2.5"
            style="background: var(--bg-surface); border-color: var(--border)"
            @click.stop
          >
            <div class="text-xs font-semibold">{{ t("logCompareTitle") }}</div>
            <div class="grid grid-cols-2 gap-2">
              <label class="space-y-1">
                <span class="text-[11px]" style="color: var(--text-muted)">{{ t("aiRangeFrom") }}</span>
                <select
                  v-model.number="compareFrom"
                  class="w-full h-7 px-1.5 rounded border text-xs font-mono-code outline-none"
                  style="background: var(--bg-window); border-color: var(--border)"
                >
                  <option v-for="e in visibleEntries" :key="e.revision" :value="e.revision">r{{ e.revision }}</option>
                </select>
              </label>
              <label class="space-y-1">
                <span class="text-[11px]" style="color: var(--text-muted)">{{ t("aiRangeTo") }}</span>
                <select
                  v-model.number="compareTo"
                  class="w-full h-7 px-1.5 rounded border text-xs font-mono-code outline-none"
                  style="background: var(--bg-window); border-color: var(--border)"
                >
                  <option v-for="e in visibleEntries" :key="e.revision" :value="e.revision">r{{ e.revision }}</option>
                </select>
              </label>
            </div>
            <button
              class="w-full py-1.5 rounded-md text-xs font-medium text-white disabled:opacity-40"
              style="background: var(--accent)"
              :disabled="compareFrom == null || compareTo == null"
              @click="submitCompareDiff"
            >
              {{ t("logCompareShow") }}
            </button>
          </div>
        </div>

        <button
          class="px-2 h-7 rounded-md border text-xs font-medium flex items-center gap-1 hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border); color: var(--text-secondary)"
          :title="t('revisionGraph')"
          @click="store.showRevisionGraph = true"
        >
          <Network class="w-3.5 h-3.5" />
          <span class="hidden xl:inline">{{ t("revisionGraph") }}</span>
        </button>

        <select
          v-model="store.summaryPerspective"
          class="h-7 px-1.5 rounded-md border text-xs outline-none max-w-[110px]"
          style="background: var(--bg-surface); border-color: var(--border); color: var(--text-secondary)"
          :title="t('perspectiveLabel')"
        >
          <option value="general">{{ t("perspectiveGeneral") }}</option>
          <option value="review">{{ t("perspectiveReview") }}</option>
          <option value="release">{{ t("perspectiveRelease") }}</option>
          <option value="testing">{{ t("perspectiveTesting") }}</option>
          <option value="risk">{{ t("perspectiveRisk") }}</option>
          <option value="report">{{ t("perspectiveReport") }}</option>
        </select>

        <!-- AI summarize range -->
        <div class="relative">
          <button
            class="px-2 h-7 rounded-md border text-xs font-medium flex items-center gap-1 hover:bg-black/5 dark:hover:bg-white/5"
            style="border-color: var(--border); color: var(--text-secondary)"
            @click.stop="openRangePopover"
          >
            <Sparkles class="w-3.5 h-3.5" />
            <span class="hidden xl:inline">{{ t("aiRangeBtn") }}</span>
            <ChevronDown class="w-3 h-3 opacity-60" />
          </button>
          <div
            v-if="showRangePopover"
            class="absolute right-0 mt-1 z-50 w-64 p-3 rounded-lg border shadow-xl space-y-2.5"
            style="background: var(--bg-surface); border-color: var(--border)"
            @click.stop
          >
            <div class="text-xs font-semibold">{{ t("aiRangeTitle") }}</div>
            <div class="grid grid-cols-2 gap-2">
              <label class="space-y-1">
                <span class="text-[11px]" style="color: var(--text-muted)">{{ t("aiRangeFrom") }}</span>
                <select
                  v-model.number="rangeFrom"
                  class="w-full h-7 px-1.5 rounded border text-xs font-mono-code outline-none"
                  style="background: var(--bg-window); border-color: var(--border)"
                >
                  <option v-for="e in visibleEntries" :key="e.revision" :value="e.revision">r{{ e.revision }}</option>
                </select>
              </label>
              <label class="space-y-1">
                <span class="text-[11px]" style="color: var(--text-muted)">{{ t("aiRangeTo") }}</span>
                <select
                  v-model.number="rangeTo"
                  class="w-full h-7 px-1.5 rounded border text-xs font-mono-code outline-none"
                  style="background: var(--bg-window); border-color: var(--border)"
                >
                  <option v-for="e in visibleEntries" :key="e.revision" :value="e.revision">r{{ e.revision }}</option>
                </select>
              </label>
            </div>
            <button
              class="w-full py-1.5 rounded-md text-xs font-medium text-white disabled:opacity-40"
              style="background: var(--accent)"
              :disabled="rangeFrom == null || rangeTo == null"
              @click="submitRangeSummary"
            >
              {{ t("aiSummarizeBtn") }}
            </button>
          </div>
        </div>

        <GuideButton :context="{ view: 'svn-log' }" />
        <span class="text-xs tabular-nums" style="color: var(--text-muted)">
          {{ t("revisionsCount", { n: visibleEntries.length }) }}
        </span>
      </div>
    </div>

    <!-- Unified Top-Bottom Split (Matches GitHistoryView) -->
    <SplitterGroup direction="vertical" class="flex-1 min-h-0">
      <!-- Top (40%): Full-width Revision Table -->
      <SplitterPanel :default-size="40" :min-size="18" style="background: var(--bg-surface)">
        <div
          ref="logScrollEl"
          class="h-full overflow-auto pane-isolated"
          @scroll.passive="onLogScroll"
        >
          <div v-if="store.logLoading && visibleEntries.length === 0" class="p-6 text-center muted">
            {{ t("loadingLog") }}
          </div>
          <div v-else-if="visibleEntries.length === 0" class="p-6 text-center muted flex flex-col items-center gap-2">
            <span>{{ t("noLogEntries") }}</span>
            <GuideButton
              :question="t('guideQuestionEmpty')"
              :context="{ view: 'svn-log', surface: 'empty-state' }"
            />
          </div>

          <div v-if="logWindow.topPad > 0" :style="{ height: logWindow.topPad + 'px' }" aria-hidden="true" />
          <button
            v-for="entry in renderedEntries"
            :key="entry.revision"
            type="button"
            class="log-row flex items-center gap-3 w-full px-3 h-8 text-left border-b transition-colors"
            :class="{ selected: store.selectedLogRev === entry.revision }"
            :title="entry.message || t('noCommitMessage')"
            @click="selectRevision(entry.revision)"
          >
            <span
              class="px-1.5 py-0.5 rounded text-[11px] font-semibold font-mono-code tabular-nums shrink-0"
              style="background: var(--bg-subtle); color: var(--accent)"
            >
              r{{ entry.revision }}
            </span>
            <span class="flex-1 min-w-0 truncate font-medium">
              <template v-if="!entry.message">{{ t("noCommitMessage") }}</template>
              <template v-else>
                <span
                  v-for="(part, idx) in highlightParts(firstLine(entry.message), store.logSearch)"
                  :key="idx"
                  :style="part.hit ? 'background: rgba(250, 204, 21, 0.4); border-radius: 2px' : ''"
                >{{ part.text }}</span>
              </template>
            </span>
            <span class="truncate muted w-[14%]" :title="entry.author || t('unknownLabel')">
              {{ entry.author || t("unknownLabel") }}
            </span>
            <span class="muted tabular-nums shrink-0" :title="formatDateTime(entry.date)">
              {{ entry.date.slice(0, 10) }}
            </span>
            <span class="muted tabular-nums shrink-0 w-14 text-right">
              {{ t("filesCount", { n: entry.paths.length }) }}
            </span>
          </button>

          <div v-if="logWindow.bottomPad > 0" :style="{ height: logWindow.bottomPad + 'px' }" aria-hidden="true" />
          <div v-if="store.logHasMore" class="p-2.5 text-center">
            <button
              class="px-3 py-1 rounded-md border text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-40"
              style="border-color: var(--border)"
              :disabled="store.logLoading"
              @click="store.loadLog(undefined, true)"
            >
              {{ store.logLoading ? t("loadingLog") : t("loadMore") }}
            </button>
          </div>
        </div>
      </SplitterPanel>

      <SplitterResizeHandle class="handle h-1" />

      <!-- Bottom (60%): Changed Files (Left 24%) + Commit Details & DiffViewer (Right 76%) -->
      <SplitterPanel :default-size="60" :min-size="25">
        <SplitterGroup direction="horizontal">
          <SplitterPanel :default-size="24" :min-size="15" class="flex flex-col min-w-0" style="background: var(--bg-surface)">
            <div
              class="toolbar flex items-center justify-between gap-2 px-3 h-8 shrink-0 border-b font-semibold text-[11.5px]"
              style="border-color: var(--border-subtle)"
            >
              <span class="truncate">
                {{ selectedEntry ? t("filesCount", { n: selectedEntry.paths.length }) : t("filesCount", { n: 0 }) }}
              </span>
              <span v-if="selectedEntry" class="font-mono-code muted shrink-0">r{{ selectedEntry.revision }}</span>
            </div>
            <div class="flex-1 overflow-auto">
              <button
                v-for="p in selectedEntry?.paths ?? []"
                :key="p.path + p.action"
                type="button"
                class="log-row flex items-center gap-2 w-full px-2.5 py-1.5 text-left"
                :class="{ selected: selectedFilePath === p.path }"
                :title="p.copyfromPath ? `${p.path} ← r${p.copyfromRev} ${p.copyfromPath}` : p.path"
                @click="selectedEntry && selectRevisionFile(selectedEntry.revision, p.path)"
              >
                <span
                  class="w-4 h-4 rounded text-[10px] font-bold flex items-center justify-center shrink-0 font-mono-code"
                  :class="actionClass(p.action)"
                >
                  {{ p.action }}
                </span>
                <FileTypeIcon :name="p.path" :size="14" />
                <span class="min-w-0 flex-1 leading-tight">
                  <span class="block truncate font-medium">{{ splitFilePath(p.path).name }}</span>
                  <span v-if="splitFilePath(p.path).dir" class="block truncate text-[10.5px] muted">
                    {{ splitFilePath(p.path).dir }}
                  </span>
                </span>
              </button>
            </div>
          </SplitterPanel>

          <SplitterResizeHandle class="handle w-1" />

          <SplitterPanel :default-size="76" :min-size="40" class="flex flex-col min-w-0 min-h-0">
            <!-- Compact Revision Details Header -->
            <div
              v-if="selectedEntry"
              class="toolbar px-3 py-2 border-b shrink-0 select-text"
              style="border-color: var(--border-subtle)"
            >
              <div class="flex items-start justify-between gap-2">
                <div class="font-semibold text-[12.5px] leading-snug break-words min-w-0 flex-1">
                  {{ firstLine(selectedEntry.message) || t("noCommitMessage") }}
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button
                    v-if="prevEntry(selectedEntry)"
                    class="px-2 py-0.5 rounded-md border text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/5"
                    style="border-color: var(--border); color: var(--text-secondary)"
                    @click="compareWithPrevious(selectedEntry)"
                  >
                    {{ t("logComparePrev") }}
                  </button>
                  <button
                    class="px-2 py-0.5 rounded-md border text-[11px] font-medium flex items-center gap-1 hover:bg-black/5 dark:hover:bg-white/5"
                    style="border-color: var(--border); color: var(--accent)"
                    @click="store.summarizeAiRevisions(selectedEntry.revision, selectedEntry.revision)"
                  >
                    <Sparkles class="w-3 h-3" />
                    <span>{{ t("aiSummarizeBtn") }}</span>
                  </button>
                  <button
                    v-if="!store.logRemoteUrl && store.activeWc"
                    class="px-2 py-0.5 rounded-md border text-[11px] font-medium flex items-center gap-1 hover:bg-warning/10"
                    style="border-color: var(--border); color: var(--warning)"
                    @click="confirmUndo(selectedEntry)"
                  >
                    <Undo2 class="w-3 h-3" />
                    <span>{{ t("undoRevisionBtn") }}</span>
                  </button>
                </div>
              </div>
              <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1 text-[11px] muted">
                <span class="font-mono-code font-semibold" style="color: var(--accent)">r{{ selectedEntry.revision }}</span>
                <span>{{ selectedEntry.author || t("unknownLabel") }}</span>
                <span class="tabular-nums">{{ formatDateTime(selectedEntry.date) }}</span>
              </div>
              <pre
                v-if="restBody(selectedEntry.message)"
                class="mt-1.5 pt-1.5 border-t max-h-24 overflow-y-auto whitespace-pre-wrap font-sans text-[11.5px] leading-relaxed"
                style="border-color: var(--border-subtle); color: var(--text-secondary)"
              >{{ restBody(selectedEntry.message) }}</pre>
            </div>

            <!-- Range compare banner -->
            <div
              v-if="store.logRangeDiff"
              class="px-3 py-1.5 border-b flex items-center justify-between text-xs shrink-0"
              style="background: var(--bg-selected); border-color: var(--border); color: var(--accent)"
            >
              <span class="font-mono-code">{{ t("logCompareBanner", { range: store.logCompareLabel || "" }) }}</span>
              <button class="hover:opacity-70" @click="store.clearLogRangeDiff()">
                <X class="w-3.5 h-3.5" />
              </button>
            </div>

            <div class="flex-1 min-h-0 overflow-hidden">
              <DiffViewer
                :diff="store.logRangeDiff ?? store.logDiff"
                :empty-message="t('selectRevToDiff')"
              />
            </div>
          </SplitterPanel>
        </SplitterGroup>
      </SplitterPanel>
    </SplitterGroup>
  </div>
</template>

<style scoped>
.toolbar { background: var(--bg-window); }
.muted { color: var(--text-muted); }
.log-row { border-color: var(--border-subtle); }
.log-row:hover { background: var(--bg-hover); }
.log-row.selected, .log-row.selected:hover {
  background: var(--bg-selected);
  color: var(--accent);
}
.handle { flex-shrink: 0; background: var(--border-subtle); }
.handle:hover, .handle:focus-visible, .handle[data-state=drag] { background: var(--accent); }
</style>
