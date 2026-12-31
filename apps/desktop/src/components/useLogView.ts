import { computed, onBeforeUnmount, ref, watch } from "vue";
import { splitFilePath } from "@/lib/gitRefs";
import { computeVirtualWindow } from "@/lib/virtualWindow";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import type { LogEntry } from "@/types/svn";

export function useLogView() {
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

  return {
    store,
    t,
    selectedEntry,
    selectedFilePath,
    selectRevision,
    selectRevisionFile,
    authorFilter,
    dateFrom,
    dateTo,
    authors,
    visibleEntries,
    LOG_ROW_HEIGHT,
    LOG_OVERSCAN,
    LOG_VIRTUAL_THRESHOLD,
    logScrollEl,
    logScrollTop,
    logViewportH,
    logScrollRaf,
    logResizeObs,
    onLogScroll,
    logWindow,
    renderedEntries,
    prevEntry,
    compareWithPrevious,
    showRangePopover,
    rangeFrom,
    rangeTo,
    openRangePopover,
    submitRangeSummary,
    showComparePopover,
    compareFrom,
    compareTo,
    openComparePopover,
    submitCompareDiff,
    confirmUndo,
    highlightParts,
    firstLine,
    restBody,
    formatDateTime,
    actionClass,
  };
}
