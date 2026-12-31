import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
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

export interface DiffViewerProps {
  diff: DiffResult | null;
  loading?: boolean;
  emptyMessage?: string;
  allowExternalDiff?: boolean;
}

export function useDiffViewer(props: DiffViewerProps) {
  const store = useWorkspaceStore();
  const { t } = useI18n();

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

  return {
    store,
    t,
    mode,
    wrapLines,
    searchOpen,
    searchQuery,
    activeSearchIdx,
    searchInput,
    imageCompareMode,
    sliderPos,
    HUNK_SCROLL_MARGIN,
    scrollContainer,
    scrollTop,
    viewportHeight,
    paneWidth,
    activeHunkIdx,
    pathCopied,
    rowHeights,
    heightsVersion,
    uniformLineHeight,
    baseEstimateHeight,
    estimatedHeight,
    appliedEstimate,
    scrollRaf,
    measureRaf,
    scrollRestoreToken,
    copiedTimer,
    copyDiffPath,
    applyScrollTop,
    updateGeometry,
    invalidateRowHeights,
    resetGeometry,
    measureRenderedRows,
    scheduleMeasure,
    onScroll,
    resizeObserver,
    unifiedLines,
    plainLines,
    diffStats,
    pathParts,
    splitRows,
    viewKind,
    activeRowCount,
    hunkRowIndices,
    computeRowWindow,
    plainWindow,
    visiblePlainLines,
    splitWindow,
    visibleSplitRows,
    unifiedWindow,
    visibleUnifiedLines,
    activeWindowKey,
    jumpHunk,
    searchableRows,
    searchRows,
    activeSearchRow,
    lineMatchesSearch,
    renderCodeLine,
    scrollToSearchMatch,
    jumpSearch,
    openSearch,
    closeSearch,
    onSearchKeydown,
    onWindowKeydown,
  };
}
