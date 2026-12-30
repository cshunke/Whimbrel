<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  Copy,
  ExternalLink,
  FileCode2,
  FileDiff,
  FileWarning,
  Image as ImageIcon,
  Loader2,
  Rows2,
  Search,
  WrapText,
  X,
} from "lucide-vue-next";
import {
  buildSplitRows,
  computeDiffStats,
  findSearchMatches,
  highlightCodeLine,
  highlightSearchHtml,
  parseUnifiedDiff,
  resolveSplitRowInlineDiff,
} from "@/lib/diff";
import { splitFilePath } from "@/lib/gitRefs";
import {
  captureScrollAnchor,
  computeVariableWindow,
  scrollOffsetForAnchor,
  scrollOffsetForRow,
} from "@/lib/virtualWindow";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import type { DiffResult } from "@/types/svn";

const store = useWorkspaceStore();
const { t } = useI18n();

const props = defineProps<{
  diff: DiffResult | null;
  loading?: boolean;
  emptyMessage?: string;
  allowExternalDiff?: boolean;
}>();

const mode = ref<"split" | "unified">(store.config.settings.defaultDiffMode || "split");
const wrapLines = ref(true);
const searchOpen = ref(false);
const searchQuery = ref("");
const activeSearchIdx = ref(0);
const searchInput = ref<HTMLInputElement | null>(null);
watch(
  () => store.config.settings.defaultDiffMode,
  (val) => {
    if (val) mode.value = val;
  }
);
const imageCompareMode = ref<"side-by-side" | "slider">("side-by-side");
const sliderPos = ref(50);

const HUNK_SCROLL_MARGIN = 16;

const scrollContainer = ref<HTMLElement | null>(null);
const scrollTop = ref(0);
const viewportHeight = ref(600);
const paneWidth = ref(0);
const activeHunkIdx = ref(0);
const pathCopied = ref(false);

// Per-row measured heights for the active view (missing entries fall back to an
// estimate). `appliedEstimate` mirrors the estimate the rendered DOM geometry
// was last computed with so anchor capture during invalidation uses old heights.
const rowHeights: Array<number | undefined> = [];
const heightsVersion = ref(0);
const uniformLineHeight = ref<number | null>(null);
const baseEstimateHeight = computed(() => {
  const fontSize = store.config.settings.fontSize || 12;
  const codeLineHeight = store.config.settings.codeLineHeight || 1.55;
  return Math.max(1, fontSize * codeLineHeight);
});
const estimatedHeight = computed(() =>
  !wrapLines.value && uniformLineHeight.value
    ? uniformLineHeight.value
    : baseEstimateHeight.value
);
let appliedEstimate = baseEstimateHeight.value;

let scrollRaf = 0;
let measureRaf = 0;
let scrollRestoreToken = 0;
let copiedTimer: ReturnType<typeof setTimeout> | null = null;

async function copyDiffPath() {
  const path = props.diff?.path;
  if (!path) return;
  try {
    await navigator.clipboard.writeText(path);
    pathCopied.value = true;
    if (copiedTimer) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      pathCopied.value = false;
    }, 1500);
  } catch {
    // ignore clipboard errors
  }
}

function applyScrollTop(nextTop: number) {
  const target = Math.max(0, nextTop);
  const token = ++scrollRestoreToken;
  scrollTop.value = target;
  nextTick(() => {
    if (token !== scrollRestoreToken) return;
    const el = scrollContainer.value;
    if (!el) return;
    if (Math.abs(el.scrollTop - target) > 0.5) el.scrollTop = target;
  });
}

function updateGeometry(mutate: () => boolean) {
  const el = scrollContainer.value;
  const total = activeRowCount.value;
  const anchor = el
    ? captureScrollAnchor(scrollTop.value, total, rowHeights, appliedEstimate)
    : null;
  const changed = mutate();
  const nextEstimate = estimatedHeight.value;
  const estimateChanged = nextEstimate !== appliedEstimate;
  appliedEstimate = nextEstimate;
  if (!changed && !estimateChanged) return;
  heightsVersion.value++;
  if (el && anchor) {
    applyScrollTop(scrollOffsetForAnchor(anchor, total, rowHeights, appliedEstimate));
  }
  scheduleMeasure();
}

function invalidateRowHeights() {
  updateGeometry(() => {
    const hadGeometry = rowHeights.length > 0 || uniformLineHeight.value !== null;
    rowHeights.length = 0;
    uniformLineHeight.value = null;
    return hadGeometry;
  });
}

function resetGeometry() {
  rowHeights.length = 0;
  uniformLineHeight.value = null;
  appliedEstimate = estimatedHeight.value;
  heightsVersion.value++;
}

function measureRenderedRows() {
  const el = scrollContainer.value;
  if (!el) return;
  const rows = el.querySelectorAll<HTMLElement>("tr[data-row-index]");
  if (rows.length === 0) return;
  const measured: Array<{ index: number; height: number }> = [];
  let measuredUniform: number | null = null;
  for (const row of Array.from(rows)) {
    const index = Number(row.dataset.rowIndex);
    if (!Number.isInteger(index) || index < 0) continue;
    const height = row.getBoundingClientRect().height;
    if (!(height > 0)) continue;
    const kind = row.dataset.rowKind ?? "code";
    if (!wrapLines.value && kind === "code") {
      if (measuredUniform === null) measuredUniform = height;
    } else {
      measured.push({ index, height });
    }
  }
  if (measuredUniform === null && measured.length === 0) return;
  updateGeometry(() => {
    let changed = false;
    for (const { index, height } of measured) {
      if (rowHeights[index] !== height) {
        rowHeights[index] = height;
        changed = true;
      }
    }
    if (
      !wrapLines.value &&
      measuredUniform !== null &&
      uniformLineHeight.value !== measuredUniform
    ) {
      uniformLineHeight.value = measuredUniform;
      changed = true;
    }
    return changed;
  });
}

function scheduleMeasure() {
  if (typeof requestAnimationFrame === "undefined" || !scrollContainer.value) return;
  if (measureRaf) return;
  measureRaf = requestAnimationFrame(() => {
    measureRaf = 0;
    measureRenderedRows();
  });
}

function onScroll(event: Event) {
  const el = event.target as HTMLElement | null;
  if (!el) return;
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    scrollRestoreToken++;
    scrollTop.value = el.scrollTop;
    if (el.clientHeight > 0) viewportHeight.value = el.clientHeight;
  });
}

let resizeObserver: ResizeObserver | null = null;
watch(scrollContainer, (el) => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  if (!el) return;
  if (el.clientHeight > 0) viewportHeight.value = el.clientHeight;
  if (el.clientWidth > 0) paneWidth.value = el.clientWidth;
  if (typeof ResizeObserver !== "undefined") {
    resizeObserver = new ResizeObserver(() => {
      if (el.clientHeight > 0) viewportHeight.value = el.clientHeight;
      if (el.clientWidth > 0 && el.clientWidth !== paneWidth.value) {
        paneWidth.value = el.clientWidth;
      }
    });
    resizeObserver.observe(el);
  }
  scheduleMeasure();
});

watch([() => props.diff, mode], () => {
  scrollTop.value = 0;
  activeHunkIdx.value = 0;
  activeSearchIdx.value = 0;
  resetGeometry();
  const el = scrollContainer.value;
  if (el) el.scrollTop = 0;
  nextTick(() => scheduleMeasure());
});

watch(wrapLines, () => {
  invalidateRowHeights();
  nextTick(() => scheduleMeasure());
});

watch(baseEstimateHeight, () => {
  invalidateRowHeights();
  nextTick(() => scheduleMeasure());
});

watch(paneWidth, () => {
  invalidateRowHeights();
  nextTick(() => scheduleMeasure());
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onWindowKeydown);
  if (scrollRaf) cancelAnimationFrame(scrollRaf);
  if (measureRaf) cancelAnimationFrame(measureRaf);
  if (copiedTimer) clearTimeout(copiedTimer);
  resizeObserver?.disconnect();
});

const unifiedLines = computed(() =>
  props.diff ? parseUnifiedDiff(props.diff.unifiedDiff) : []
);
const plainLines = computed(() =>
  props.diff?.plainContent != null
    ? props.diff.plainContent.replace(/\r\n/g, "\n").split("\n")
    : []
);
const diffStats = computed(() => computeDiffStats(unifiedLines.value));
const pathParts = computed(() => (props.diff?.path ? splitFilePath(props.diff.path) : null));
const splitRows = computed(() =>
  mode.value === "split" ? buildSplitRows(unifiedLines.value, { lazyInline: true }) : []
);

const viewKind = computed<"plain" | "split" | "unified" | "none">(() => {
  const d = props.diff;
  if (!d || d.isBinary || d.isImage) return "none";
  if (d.isUnchanged && d.plainContent != null) return "plain";
  if (unifiedLines.value.length === 0) return "none";
  return mode.value === "split" ? "split" : "unified";
});

const activeRowCount = computed(() => {
  switch (viewKind.value) {
    case "plain":
      return plainLines.value.length;
    case "split":
      return splitRows.value.length;
    case "unified":
      return unifiedLines.value.length;
    default:
      return 0;
  }
});

const hunkRowIndices = computed<number[]>(() => {
  const indices: number[] = [];
  if (mode.value === "split") {
    const rows = splitRows.value;
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].kind === "hunk") indices.push(i);
    }
  } else {
    const lines = unifiedLines.value;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].kind === "hunk") indices.push(i);
    }
  }
  return indices;
});

function computeRowWindow(total: number) {
  // Reading the version makes measurement updates refresh all window geometry.
  void heightsVersion.value;
  return computeVariableWindow(
    total,
    scrollTop.value,
    viewportHeight.value,
    rowHeights,
    appliedEstimate
  );
}

const plainWindow = computed(() => computeRowWindow(plainLines.value.length));
const visiblePlainLines = computed(() =>
  plainLines.value.slice(plainWindow.value.start, plainWindow.value.end)
);

const splitWindow = computed(() => computeRowWindow(splitRows.value.length));
const visibleSplitRows = computed(() =>
  splitRows.value.slice(splitWindow.value.start, splitWindow.value.end).map((row) => {
    if (row.kind !== "change" || row.leftKind !== "del" || row.rightKind !== "add") {
      return row;
    }
    const inline = resolveSplitRowInlineDiff(row);
    if (!inline.leftSegments && !inline.rightSegments) return row;
    return { ...row, leftSegments: inline.leftSegments, rightSegments: inline.rightSegments };
  })
);

const unifiedWindow = computed(() => computeRowWindow(unifiedLines.value.length));
const visibleUnifiedLines = computed(() =>
  unifiedLines.value.slice(unifiedWindow.value.start, unifiedWindow.value.end)
);

const activeWindowKey = computed(() => {
  switch (viewKind.value) {
    case "plain":
      return `plain:${plainWindow.value.start}:${plainWindow.value.end}`;
    case "split":
      return `split:${splitWindow.value.start}:${splitWindow.value.end}`;
    case "unified":
      return `unified:${unifiedWindow.value.start}:${unifiedWindow.value.end}`;
    default:
      return "none";
  }
});

watch(
  activeWindowKey,
  () => {
    scheduleMeasure();
  },
  { flush: "post" }
);

function jumpHunk(delta: 1 | -1) {
  const list = hunkRowIndices.value;
  if (list.length === 0) return;
  const next = (activeHunkIdx.value + delta + list.length) % list.length;
  activeHunkIdx.value = next;
  const offset = scrollOffsetForRow(
    list[next],
    activeRowCount.value,
    rowHeights,
    appliedEstimate
  );
  applyScrollTop(Math.max(0, offset - HUNK_SCROLL_MARGIN));
  scheduleMeasure();
}

const searchableRows = computed<string[]>(() => {
  switch (viewKind.value) {
    case "plain":
      return plainLines.value;
    case "split":
      return splitRows.value.map((row) =>
        row.kind === "hunk" ? "" : `${row.leftText}\n${row.rightText}`
      );
    case "unified":
      return unifiedLines.value.map((line) =>
        line.kind === "context" || line.kind === "add" || line.kind === "del"
          ? line.text
          : ""
      );
    default:
      return [];
  }
});

const searchRows = computed(() =>
  findSearchMatches(searchableRows.value, searchQuery.value)
);

const activeSearchRow = computed(() =>
  searchRows.value.length > 0
    ? searchRows.value[Math.min(activeSearchIdx.value, searchRows.value.length - 1)]
    : -1
);

function lineMatchesSearch(text: string): boolean {
  const needle = searchQuery.value.trim().toLowerCase();
  return Boolean(needle) && text.toLowerCase().includes(needle);
}

function renderCodeLine(text: string): string {
  return lineMatchesSearch(text)
    ? highlightSearchHtml(text, searchQuery.value)
    : highlightCodeLine(text);
}

function scrollToSearchMatch() {
  const rows = searchRows.value;
  if (rows.length === 0) return;
  const idx = ((activeSearchIdx.value % rows.length) + rows.length) % rows.length;
  activeSearchIdx.value = idx;
  const offset = scrollOffsetForRow(
    rows[idx],
    activeRowCount.value,
    rowHeights,
    appliedEstimate
  );
  applyScrollTop(Math.max(0, offset - 24));
  scheduleMeasure();
}

function jumpSearch(delta: 1 | -1) {
  if (searchRows.value.length === 0) return;
  activeSearchIdx.value =
    (activeSearchIdx.value + delta + searchRows.value.length) % searchRows.value.length;
  scrollToSearchMatch();
}

function openSearch() {
  if (viewKind.value === "none") return;
  searchOpen.value = true;
  nextTick(() => {
    searchInput.value?.focus();
    searchInput.value?.select();
  });
}

function closeSearch() {
  searchOpen.value = false;
  searchQuery.value = "";
  activeSearchIdx.value = 0;
}

watch(searchQuery, () => {
  activeSearchIdx.value = 0;
  nextTick(() => scrollToSearchMatch());
});

function onSearchKeydown(event: KeyboardEvent) {
  if (event.key === "Enter") {
    event.preventDefault();
    jumpSearch(event.shiftKey ? -1 : 1);
  } else if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    closeSearch();
  }
}

function onWindowKeydown(event: KeyboardEvent) {
  if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "f") return;
  const el = scrollContainer.value;
  if (!el || el.getBoundingClientRect().width === 0) return;
  if (viewKind.value === "none") return;
  event.preventDefault();
  openSearch();
}

onMounted(() => window.addEventListener("keydown", onWindowKeydown));
</script>

<template>
  <div class="flex flex-col h-full overflow-hidden" style="background: var(--bg-surface)">
    <!-- Diff Header -->
    <div
      class="h-10 shrink-0 px-3.5 border-b flex items-center justify-between gap-3"
      style="background: var(--bg-subtle); border-color: var(--border-subtle)"
    >
      <div class="flex items-center gap-2 min-w-0">
        <div v-if="pathParts" class="text-xs font-mono-code truncate flex items-baseline gap-1.5 min-w-0" :title="diff?.path">
          <span class="font-semibold shrink-0" style="color: var(--text-primary)">{{ pathParts.name }}</span>
          <span v-if="pathParts.dir" class="truncate text-[11px]" style="color: var(--text-muted)">{{ pathParts.dir }}</span>
        </div>
        <div v-else class="text-xs font-medium truncate" style="color: var(--text-muted)">
          {{ t("diffPreview") }}
        </div>
        <button
          v-if="diff?.path"
          class="p-1 rounded-md transition-colors hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
          :style="pathCopied ? 'color: var(--success)' : 'color: var(--text-muted)'"
          :title="pathCopied ? t('pathCopied') : t('copyRelPath')"
          @click="copyDiffPath"
        >
          <Check v-if="pathCopied" class="w-3 h-3" />
          <Copy v-else class="w-3 h-3" />
        </button>
        <div
          v-if="diff && !diff.isBinary && !diff.isUnchanged && (diffStats.additions > 0 || diffStats.deletions > 0)"
          class="flex items-center gap-1 shrink-0 font-mono-code text-[11px] tabular-nums"
        >
          <span
            v-if="diffStats.additions > 0"
            class="px-1.5 py-0.5 rounded font-semibold"
            style="background: var(--diff-add-bg); color: var(--success)"
          >+{{ diffStats.additions }}</span>
          <span
            v-if="diffStats.deletions > 0"
            class="px-1.5 py-0.5 rounded font-semibold"
            style="background: var(--diff-del-bg); color: var(--danger)"
          >-{{ diffStats.deletions }}</span>
        </div>
      </div>

      <div class="flex items-center gap-1.5 shrink-0">
        <div
          v-if="searchOpen && viewKind !== 'none'"
          class="flex items-center gap-1 px-1.5 h-6 rounded-md border"
          style="background: var(--bg-surface); border-color: var(--border)"
          data-guide-control="control-diff-find"
        >
          <Search class="w-3 h-3 shrink-0" style="color: var(--text-muted)" />
          <input
            ref="searchInput"
            v-model="searchQuery"
            type="search"
            class="w-28 min-w-0 bg-transparent outline-none text-[11px]"
            :placeholder="t('diffFindPlaceholder')"
            :aria-label="t('diffFind')"
            @keydown="onSearchKeydown"
          />
          <span class="text-[10px] font-mono-code tabular-nums shrink-0" style="color: var(--text-muted)">
            <template v-if="searchQuery.trim()">
              {{ searchRows.length > 0 ? `${activeSearchIdx + 1}/${searchRows.length}` : t("diffFindNoMatches") }}
            </template>
          </span>
          <button
            class="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30"
            :disabled="searchRows.length === 0"
            :title="t('diffFindPrev')"
            @click="jumpSearch(-1)"
          >
            <ChevronUp class="w-3 h-3" />
          </button>
          <button
            class="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30"
            :disabled="searchRows.length === 0"
            :title="t('diffFindNext')"
            @click="jumpSearch(1)"
          >
            <ChevronDown class="w-3 h-3" />
          </button>
          <button
            class="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
            :title="t('diffFindClose')"
            @click="closeSearch"
          >
            <X class="w-3 h-3" />
          </button>
        </div>
        <button
          v-else-if="viewKind !== 'none'"
          class="p-1 h-6 rounded-md border transition-colors hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border); color: var(--text-secondary); background: var(--bg-surface)"
          :title="t('diffFind')"
          data-guide-control="control-diff-find"
          @click="openSearch"
        >
          <Search class="w-3.5 h-3.5" />
        </button>
        <div
          v-if="diff && !diff.isBinary && !diff.isUnchanged && hunkRowIndices.length > 1"
          class="inline-flex items-center rounded-md border h-6 overflow-hidden"
          style="background: var(--bg-surface); border-color: var(--border)"
        >
          <button
            class="px-1 h-full flex items-center hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            style="color: var(--text-secondary)"
            :title="t('prevHunk')"
            @click="jumpHunk(-1)"
          >
            <ChevronUp class="w-3.5 h-3.5" />
          </button>
          <span
            class="px-1.5 text-[10.5px] font-mono-code tabular-nums border-x"
            style="border-color: var(--border-subtle); color: var(--text-muted)"
          >
            {{ Math.min(activeHunkIdx + 1, hunkRowIndices.length) }}/{{ hunkRowIndices.length }}
          </span>
          <button
            class="px-1 h-full flex items-center hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            style="color: var(--text-secondary)"
            :title="t('nextHunk')"
            @click="jumpHunk(1)"
          >
            <ChevronDown class="w-3.5 h-3.5" />
          </button>
        </div>
        <button
          v-if="diff && !diff.isImage && (allowExternalDiff || diff.isUnchanged)"
          class="px-2 h-6 rounded-md text-[11px] font-medium flex items-center gap-1 border transition-colors hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border); color: var(--text-secondary); background: var(--bg-surface)"
          :title="t('openInEditor')"
          @click="store.openInEditor(diff.path)"
        >
          <FileCode2 class="w-3 h-3" />
          <span>{{ t("openInEditor") }}</span>
        </button>

        <div
          v-if="diff && !diff.isBinary && !diff.isImage && (!diff.isUnchanged || diff.plainContent != null)"
          class="flex items-center gap-1.5"
        >
          <button
            v-if="allowExternalDiff && store.config.settings.externalDiffTool && !diff.isUnchanged"
            class="px-2 h-6 rounded-md text-[11px] font-medium flex items-center gap-1 border transition-colors hover:bg-black/5 dark:hover:bg-white/5"
            style="border-color: var(--border); color: var(--text-secondary); background: var(--bg-surface)"
            @click="store.openExternalDiff(diff.path)"
          >
            <ExternalLink class="w-3 h-3" />
            <span>{{ t("openExternalDiff") }}</span>
          </button>
          <button
            class="px-2 h-6 rounded-md text-[11px] font-medium flex items-center gap-1 border transition-colors"
            :style="
              wrapLines
                ? 'background: var(--bg-selected); color: var(--accent); border-color: transparent'
                : 'border-color: transparent; color: var(--text-muted)'
            "
            :aria-pressed="wrapLines"
            :title="wrapLines ? t('wrapLinesOn') : t('wrapLinesOff')"
            @click="wrapLines = !wrapLines"
          >
            <WrapText class="w-3.5 h-3.5" />
          </button>
          <div
            v-if="!diff.isUnchanged"
            class="inline-flex items-center p-0.5 rounded-md border"
            style="background: var(--bg-window); border-color: var(--border-subtle)"
          >
            <button
              class="px-2 py-0.5 rounded text-[11px] font-medium flex items-center gap-1 transition-all"
              :style="
                mode === 'split'
                  ? 'background: var(--bg-elevated); color: var(--text-primary); box-shadow: var(--shadow-sm)'
                  : 'color: var(--text-muted)'
              "
              :aria-pressed="mode === 'split'"
              @click="mode = 'split'"
            >
              <Columns2 class="w-3 h-3" />
              <span>{{ t("split") }}</span>
            </button>
            <button
              class="px-2 py-0.5 rounded text-[11px] font-medium flex items-center gap-1 transition-all"
              :style="
                mode === 'unified'
                  ? 'background: var(--bg-elevated); color: var(--text-primary); box-shadow: var(--shadow-sm)'
                  : 'color: var(--text-muted)'
              "
              :aria-pressed="mode === 'unified'"
              @click="mode = 'unified'"
            >
              <Rows2 class="w-3 h-3" />
              <span>{{ t("unified") }}</span>
            </button>
          </div>
        </div>

        <div v-else-if="diff?.isImage" class="flex items-center gap-1">
        <button
          class="px-2 py-0.5 rounded text-[11px] font-medium"
          :style="
            imageCompareMode === 'side-by-side'
              ? 'background: var(--bg-surface); color: var(--text-primary); border: 1px solid var(--border)'
              : 'color: var(--text-muted)'
          "
          @click="imageCompareMode = 'side-by-side'"
        >
          {{ t("sideBySide") }}
        </button>
        <button
          class="px-2 py-0.5 rounded text-[11px] font-medium"
          :style="
            imageCompareMode === 'slider'
              ? 'background: var(--bg-surface); color: var(--text-primary); border: 1px solid var(--border)'
              : 'color: var(--text-muted)'
          "
          @click="imageCompareMode = 'slider'"
        >
          {{ t("slider") }}
        </button>
      </div>
      </div>
    </div>

    <!-- Body -->
    <div v-if="loading && !diff" class="flex-1 flex flex-col items-center justify-center gap-2 text-xs" style="color: var(--text-muted)">
      <Loader2 class="w-4 h-4 animate-spin opacity-70" style="color: var(--accent)" />
      <span>{{ t("loadingDiff") }}</span>
    </div>

    <div
      v-else-if="!diff"
      class="flex-1 flex flex-col items-center justify-center gap-2 text-xs"
      style="color: var(--text-muted)"
    >
      <FileDiff class="w-7 h-7 opacity-35" />
      <span>{{ emptyMessage || t("selectFileToDiff") }}</span>
    </div>

    <!-- Image Diff -->
    <div v-else-if="diff.isImage" class="flex-1 overflow-auto p-4">
      <div v-if="imageCompareMode === 'side-by-side'" class="grid grid-cols-2 gap-4 h-full">
        <div class="flex flex-col border rounded-lg overflow-hidden" style="border-color: var(--border)">
          <div class="px-3 py-1.5 text-[11px] font-medium border-b" style="background: var(--bg-subtle); border-color: var(--border)">
            {{ t("baseRepo") }}
          </div>
          <div class="flex-1 flex items-center justify-center p-4 bg-black/5 dark:bg-white/5">
            <img v-if="diff.baseImageDataUrl" :src="diff.baseImageDataUrl" class="max-h-full max-w-full object-contain rounded" />
            <span v-else class="text-xs flex items-center gap-1" style="color: var(--text-muted)">
              <ImageIcon class="w-4 h-4" /> {{ t("newImageNoBase") }}
            </span>
          </div>
        </div>
        <div class="flex flex-col border rounded-lg overflow-hidden" style="border-color: var(--border)">
          <div class="px-3 py-1.5 text-[11px] font-medium border-b" style="background: var(--bg-subtle); border-color: var(--border)">
            {{ t("workingCopy") }}
          </div>
          <div class="flex-1 flex items-center justify-center p-4 bg-black/5 dark:bg-white/5">
            <img v-if="diff.workingImageDataUrl" :src="diff.workingImageDataUrl" class="max-h-full max-w-full object-contain rounded" />
            <span v-else class="text-xs" style="color: var(--text-muted)">{{ t("deletedInWc") }}</span>
          </div>
        </div>
      </div>

      <div v-else class="flex flex-col items-center gap-3">
        <div class="relative inline-block max-w-full border rounded-lg overflow-hidden" style="border-color: var(--border)">
          <img
            v-if="diff.workingImageDataUrl"
            :src="diff.workingImageDataUrl"
            class="block max-h-[60vh] object-contain"
          />
          <div
            v-if="diff.baseImageDataUrl"
            class="absolute inset-0 overflow-hidden"
            :style="{ width: sliderPos + '%' }"
          >
            <img :src="diff.baseImageDataUrl" class="block max-h-[60vh] object-contain max-w-none" />
          </div>
        </div>
        <div class="flex items-center gap-2 w-72 text-xs" style="color: var(--text-secondary)">
          <span>{{ t("baseLabel") }}</span>
          <input v-model="sliderPos" type="range" min="0" max="100" class="flex-1" />
          <span>{{ t("workingCopy") }}</span>
        </div>
      </div>
    </div>

    <!-- Binary Non-Image -->
    <div
      v-else-if="diff.isBinary"
      class="flex-1 flex flex-col items-center justify-center gap-2 text-xs"
      style="color: var(--text-muted)"
    >
      <FileWarning class="w-7 h-7 opacity-60" />
      <span>{{ t("binaryDiffNotice") }}</span>
    </div>

    <!-- Unchanged File Preview (full-width clean code view) -->
    <div
      v-else-if="diff.isUnchanged && diff.plainContent != null"
      ref="scrollContainer"
      class="flex-1 overflow-auto font-mono-code select-text pane-isolated"
      style="font-size: var(--code-font-size, 12px); line-height: var(--code-line-height, 1.55)"
      @scroll.passive="onScroll"
    >
      <table class="border-collapse" :class="wrapLines ? 'w-full table-fixed' : 'min-w-full'">
        <colgroup>
          <col class="w-12" />
          <col />
        </colgroup>
        <tbody>
          <tr v-if="plainWindow.topPad > 0" aria-hidden="true">
            <td colspan="2" :style="{ height: plainWindow.topPad + 'px', padding: 0, border: 0 }" />
          </tr>
          <tr
            v-for="(line, idx) in visiblePlainLines"
            :key="plainWindow.start + idx"
            :data-row-index="plainWindow.start + idx"
            :data-row-kind="line.length > 0 ? 'code' : 'empty'"
            :class="{ 'diff-search-current-row': plainWindow.start + idx === activeSearchRow }"
          >
            <td
              class="w-12 px-2.5 text-right align-top tabular-nums select-none text-[11px] border-r"
              style="border-color: var(--border-subtle); color: var(--text-muted)"
            >
              {{ plainWindow.start + idx + 1 }}
            </td>
            <td
              class="px-3"
              :class="wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'"
            ><span v-html="renderCodeLine(line)" /></td>
          </tr>
          <tr v-if="plainWindow.bottomPad > 0" aria-hidden="true">
            <td colspan="2" :style="{ height: plainWindow.bottomPad + 'px', padding: 0, border: 0 }" />
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Empty text diff -->
    <div
      v-else-if="unifiedLines.length === 0"
      class="flex-1 flex items-center justify-center text-xs"
      style="color: var(--text-muted)"
    >
      {{ t("noTextDiff") }}
    </div>

    <!-- Side-by-Side Diff -->
    <div
      v-else-if="mode === 'split'"
      ref="scrollContainer"
      class="flex-1 overflow-auto font-mono-code select-text pane-isolated"
      style="font-size: var(--code-font-size, 12px); line-height: var(--code-line-height, 1.55)"
      @scroll.passive="onScroll"
    >
      <table class="border-collapse" :class="wrapLines ? 'w-full table-fixed' : 'min-w-full'">
        <colgroup>
          <col class="w-11" />
          <col :style="wrapLines ? 'width: calc(50% - 44px)' : undefined" :class="wrapLines ? '' : 'min-w-[320px] w-1/2'" />
          <col class="w-11" />
          <col :style="wrapLines ? 'width: calc(50% - 44px)' : undefined" :class="wrapLines ? '' : 'min-w-[320px] w-1/2'" />
        </colgroup>
        <tbody>
          <tr v-if="splitWindow.topPad > 0" aria-hidden="true">
            <td colspan="4" :style="{ height: splitWindow.topPad + 'px', padding: 0, border: 0 }" />
          </tr>
          <tr
            v-for="(row, idx) in visibleSplitRows"
            :key="splitWindow.start + idx"
            :data-row-index="splitWindow.start + idx"
            :class="{ 'diff-search-current-row': splitWindow.start + idx === activeSearchRow }"
            :data-row-kind="
              row.kind === 'hunk'
                ? 'hunk'
                : row.leftText.length > 0 || row.rightText.length > 0
                  ? 'code'
                  : 'empty'
            "
          >
            <template v-if="row.kind === 'hunk'">
              <td
                colspan="4"
                class="px-3 py-0.5 text-[11px] border-y"
                style="background: var(--diff-hunk-bg); border-color: var(--border-subtle); color: var(--accent)"
              >
                <slot v-if="row.hunkIndex != null" name="hunk" :index="row.hunkIndex" />
                {{ row.leftText }}
              </td>
            </template>
            <template v-else>
              <td
                class="px-2 text-right align-top tabular-nums select-none text-[11px] border-r"
                :style="{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                  background: row.leftKind === 'del' ? 'var(--diff-del-gutter)' : 'transparent',
                }"
              >
                {{ row.leftNum ?? "" }}
              </td>
              <td
                class="px-2 border-r align-top"
                :class="wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'"
                :style="{
                  borderColor: 'var(--border)',
                  background:
                    row.leftKind === 'del'
                      ? 'var(--diff-del-bg)'
                      : row.leftKind === 'empty'
                        ? 'var(--diff-empty-bg)'
                        : 'transparent',
                }"
              >
                <template v-if="row.leftSegments && !lineMatchesSearch(row.leftText)">
                  <span
                    v-for="(seg, si) in row.leftSegments"
                    :key="si"
                    :style="seg.changed ? 'background: var(--diff-del-word); border-radius: 2px' : ''"
                    v-html="highlightCodeLine(seg.text)"
                  />
                </template>
                <span v-else v-html="renderCodeLine(row.leftText)" />
              </td>
              <td
                class="px-2 text-right align-top tabular-nums select-none text-[11px] border-r"
                :style="{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                  background: row.rightKind === 'add' ? 'var(--diff-add-gutter)' : 'transparent',
                }"
              >
                {{ row.rightNum ?? "" }}
              </td>
              <td
                class="px-2 align-top"
                :class="wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'"
                :style="{
                  background:
                    row.rightKind === 'add'
                      ? 'var(--diff-add-bg)'
                      : row.rightKind === 'empty'
                        ? 'var(--diff-empty-bg)'
                        : 'transparent',
                }"
              >
                <template v-if="row.rightSegments && !lineMatchesSearch(row.rightText)">
                  <span
                    v-for="(seg, si) in row.rightSegments"
                    :key="si"
                    :style="seg.changed ? 'background: var(--diff-add-word); border-radius: 2px' : ''"
                    v-html="highlightCodeLine(seg.text)"
                  />
                </template>
                <span v-else v-html="renderCodeLine(row.rightText)" />
              </td>
            </template>
          </tr>
          <tr v-if="splitWindow.bottomPad > 0" aria-hidden="true">
            <td colspan="4" :style="{ height: splitWindow.bottomPad + 'px', padding: 0, border: 0 }" />
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Unified Diff -->
    <div
      v-else
      ref="scrollContainer"
      class="flex-1 overflow-auto font-mono-code select-text pane-isolated"
      style="font-size: var(--code-font-size, 12px); line-height: var(--code-line-height, 1.55)"
      @scroll.passive="onScroll"
    >
      <table class="border-collapse" :class="wrapLines ? 'w-full table-fixed' : 'min-w-full'">
        <colgroup>
          <col class="w-11" />
          <col class="w-11" />
          <col />
        </colgroup>
        <tbody>
          <tr v-if="unifiedWindow.topPad > 0" aria-hidden="true">
            <td colspan="3" :style="{ height: unifiedWindow.topPad + 'px', padding: 0, border: 0 }" />
          </tr>
          <tr
            v-for="(line, idx) in visibleUnifiedLines"
            :key="unifiedWindow.start + idx"
            :data-row-index="unifiedWindow.start + idx"
            :class="{ 'diff-search-current-row': unifiedWindow.start + idx === activeSearchRow }"
            :data-row-kind="
              line.kind === 'hunk'
                ? 'hunk'
                : line.kind === 'meta'
                  ? 'meta'
                  : line.text.length > 0
                    ? 'code'
                    : 'empty'
            "
          >
            <template v-if="line.kind === 'hunk'">
              <td
                colspan="3"
                class="px-3 py-0.5 text-[11px] border-y"
                style="background: var(--diff-hunk-bg); border-color: var(--border-subtle); color: var(--accent)"
              >
                <slot v-if="line.hunkIndex != null" name="hunk" :index="line.hunkIndex" />
                {{ line.text }}
              </td>
            </template>
            <template v-else-if="line.kind === 'meta'">
              <td colspan="3" class="px-3 py-0.5 text-[11px]" style="color: var(--text-muted)">
                {{ line.text }}
              </td>
            </template>
            <template v-else>
              <td
                class="w-11 px-2 text-right align-top tabular-nums select-none text-[11px]"
                :style="{
                  color: 'var(--text-muted)',
                  background:
                    line.kind === 'del'
                      ? 'var(--diff-del-gutter)'
                      : line.kind === 'add'
                        ? 'var(--diff-add-gutter)'
                        : 'transparent',
                }"
              >
                {{ line.oldNum ?? "" }}
              </td>
              <td
                class="w-11 px-2 text-right align-top tabular-nums select-none text-[11px] border-r"
                :style="{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)',
                  background:
                    line.kind === 'del'
                      ? 'var(--diff-del-gutter)'
                      : line.kind === 'add'
                        ? 'var(--diff-add-gutter)'
                        : 'transparent',
                }"
              >
                {{ line.newNum ?? "" }}
              </td>
              <td
                class="px-2"
                :class="wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'"
                :style="{
                  background:
                    line.kind === 'add'
                      ? 'var(--diff-add-bg)'
                      : line.kind === 'del'
                        ? 'var(--diff-del-bg)'
                        : 'transparent',
                }"
              >
                <span class="inline-block w-3 select-none opacity-60">{{
                  line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "
                }}</span><span v-html="renderCodeLine(line.text)" />
              </td>
            </template>
          </tr>
          <tr v-if="unifiedWindow.bottomPad > 0" aria-hidden="true">
            <td colspan="3" :style="{ height: unifiedWindow.bottomPad + 'px', padding: 0, border: 0 }" />
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
:deep(.diff-search-hit) {
  background: var(--warning);
  color: var(--bg-surface);
  border-radius: 2px;
}
.diff-search-current-row td {
  box-shadow: inset 0 0 0 2px var(--accent);
}
</style>
