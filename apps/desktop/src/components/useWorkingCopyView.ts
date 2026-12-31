import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { open, save } from "@tauri-apps/plugin-dialog";
import { splitFilePath } from "@/lib/gitRefs";
import { computeVirtualWindow } from "@/lib/virtualWindow";
import { buildStatusTreeRows, statusBadge, type StatusTreeRow } from "@/lib/statusTree";
import {
  contextMenuOpenSource,
  isContextMenuKeyEvent,
  type ContextMenuOpenSource,
} from "@/lib/contextMenu";
import { resolveChangesListKey, type KeyboardTargetLike } from "@/lib/changesKeyboard";
import { isSvnConflicted, isSvnTextConflict } from "@/lib/svnConflict";
import { useWorkspaceStore, type StatusFilter } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import { api } from "@/lib/tauri";
import type { StatusEntry } from "@/types/svn";

export function useWorkingCopyView() {
  const store = useWorkspaceStore();
  const { t } = useI18n();

  const changelistInput = ref("");
  const changelistTarget = ref<string | null>(null);

  const changelistNames = computed(() => {
    const set = new Set<string>();
    for (const e of store.statusEntries) {
      if (e.changelist) set.add(e.changelist);
    }
    return Array.from(set).sort();
  });

  async function setChangelistFilter(value: string) {
    store.statusChangelistFilter = value || null;
    await store.refreshStatus();
  }

  function commitChangelist(name: string) {
    const paths = store.statusEntries
      .filter((e) => e.changelist === name && e.itemStatus !== "normal" && e.itemStatus !== "unversioned")
      .map((e) => e.path);
    if (paths.length === 0) return;
    store.checkedPaths = new Set(paths);
    store.showCommitModal = true;
  }

  // Context menu
  const ctxMenu = ref<(ContextMenuOpenSource & { entry: StatusEntry }) | null>(null);
  function openContextMenu(e: MouseEvent | KeyboardEvent, entry: StatusEntry) {
    if (e instanceof KeyboardEvent && !isContextMenuKeyEvent(e)) return;
    e.preventDefault();
    if (e instanceof KeyboardEvent) e.stopPropagation();
    store.selectFile(entry.path);
    ctxMenu.value = { ...contextMenuOpenSource(e), entry };
  }

  const filters = computed<{ id: StatusFilter; label: string }[]>(() => [
    { id: "changed", label: t("filterChanged") },
    { id: "conflicted", label: t("filterConflicted") },
    { id: "unversioned", label: t("filterUnversioned") },
    { id: "locked", label: t("filterLocked") },
    { id: "all", label: t("filterAll") },
  ]);

  const expandedDirs = ref<Set<string>>(new Set());

  function toggleDir(dirPath: string) {
    const next = new Set(expandedDirs.value);
    if (next.has(dirPath)) next.delete(dirPath);
    else next.add(dirPath);
    expandedDirs.value = next;
  }

  async function setFilter(id: StatusFilter) {
    store.statusFilter = id;
    store.selectedFilePath = null;
    store.currentDiff = null;
    await store.refreshStatus();
  }

  async function setViewMode(mode: "flat" | "tree") {
    await store.setStatusViewMode(mode);
    await store.refreshStatus();
  }

  function onSearchChange() {
    const visible = new Set(store.filteredStatus.map((e) => e.path));
    if (store.selectedFilePath && !visible.has(store.selectedFilePath)) {
      store.selectedFilePath = null;
      store.currentDiff = null;
    }
  }

  async function clearStatusFilters() {
    store.clearStatusFilters();
    onSearchChange();
    await store.refreshStatus();
  }

  const treeRows = computed<StatusTreeRow<StatusEntry>[]>(() => {
    if (store.statusViewMode !== "tree") return [];
    return buildStatusTreeRows(
      store.filteredStatus,
      expandedDirs.value,
      store.searchQuery.trim().length > 0
    );
  });

  function handleTreeRowClick(row: StatusTreeRow<StatusEntry>) {
    if (row.isDir) {
      toggleDir(row.path);
    } else {
      store.selectFile(row.path);
    }
  }

  const groupedEntries = computed(() => {
    const groups = new Map<string, StatusEntry[]>();
    groups.set("", []);
    for (const e of store.filteredStatus) {
      const key = e.changelist || "";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(e);
    }
    const out: { name: string; entries: StatusEntry[] }[] = [];
    for (const [name, entries] of groups.entries()) {
      if (entries.length > 0 || name === "") {
        out.push({ name, entries });
      }
    }
    return out;
  });

  function depthIndent(path: string): number {
    if (store.statusViewMode !== "tree") return 0;
    return Math.max(0, path.split("/").length - 1) * 14;
  }

  function displayName(path: string): string {
    if (store.statusViewMode !== "tree") return path;
    const parts = path.split("/");
    return parts[parts.length - 1] || path;
  }

  async function applyChangelist() {
    if (!changelistTarget.value || !changelistInput.value.trim()) return;
    await store.assignChangelist(changelistInput.value.trim(), [changelistTarget.value]);
    changelistTarget.value = null;
    changelistInput.value = "";
  }

  function revealFile(relPath: string) {
    if (!store.activeWc) return;
    api.revealInFinder(`${store.activeWc.path}/${relPath}`).catch((e) => store.handleError(e));
  }

  function confirmRevert(paths: string[]) {
    store.askConfirm({
      title: t("confirmTitleRevert"),
      description: t("confirmDescRevert", { n: paths.length }),
      confirmLabel: t("confirmRevert"),
      danger: true,
      onConfirm: () => store.revertFiles(paths),
    });
  }

  function confirmDelete(paths: string[]) {
    store.askConfirm({
      title: t("confirmTitleDelete"),
      description: t("confirmDescDelete", { n: paths.length }),
      confirmLabel: t("confirmDelete"),
      danger: true,
      onConfirm: () => store.deleteFiles(paths, false),
    });
  }

  async function exportPatch(paths: string[]) {
    const dest = await save({
      title: t("createPatch"),
      defaultPath: "changes.patch",
      filters: [{ name: "Patch", extensions: ["patch", "diff"] }],
    });
    if (typeof dest === "string" && dest) {
      await store.createPatch(paths, dest);
    }
  }

  async function importPatch() {
    const file = await open({
      title: t("applyPatch"),
      multiple: false,
      filters: [{ name: "Patch", extensions: ["patch", "diff"] }],
    });
    if (typeof file === "string" && file) {
      await store.applyPatch(file);
    }
  }

  async function copyPath(relPath: string) {
    try {
      await navigator.clipboard.writeText(relPath);
      store.notify("info", t("pathCopied"));
    } catch {
      // ignore
    }
  }

  const listScrollEl = ref<HTMLElement | null>(null);
  const listScrollTop = ref(0);
  const listViewportHeight = ref(560);
  let listScrollRaf = 0;

  function onListScroll(event: Event) {
    const el = event.target as HTMLElement | null;
    if (!el || listScrollRaf) return;
    listScrollRaf = requestAnimationFrame(() => {
      listScrollRaf = 0;
      listScrollTop.value = el.scrollTop;
      if (el.clientHeight > 0) listViewportHeight.value = el.clientHeight;
    });
  }

  const isSingleFlatGroup = computed(
    () => store.statusViewMode !== "tree" && groupedEntries.value.length === 1 && !groupedEntries.value[0].name
  );

  const flatWindow = computed(() =>
    isSingleFlatGroup.value
      ? computeVirtualWindow(
          groupedEntries.value[0].entries.length,
          listScrollTop.value,
          listViewportHeight.value,
          38,
          15,
          120
        )
      : null
  );

  // Keyboard navigation (↑/↓ to navigate, Space to check)
  function scrollPathIntoView(path: string) {
    nextTick(() => {
      const nodes = document.querySelectorAll<HTMLElement>("[data-wc-path]");
      for (const node of nodes) {
        if (node.dataset.wcPath === path) {
          node.scrollIntoView({ block: "nearest" });
          return;
        }
      }
      if (isSingleFlatGroup.value && listScrollEl.value) {
        const idx = groupedEntries.value[0].entries.findIndex((e) => e.path === path);
        if (idx >= 0) listScrollEl.value.scrollTop = Math.max(0, idx * 38 - 100);
      }
    });
  }

  function onListKeyDown(e: KeyboardEvent) {
    const target = (
      e.target instanceof HTMLElement ? e.target : document.activeElement
    ) as KeyboardTargetLike | null;
    const action = resolveChangesListKey(e.key, target);
    if (store.anyModalOpen) return;
    if (!action) return;
    const items = store.filteredStatus;
    if (items.length === 0) return;
    const idx = items.findIndex((i) => i.path === store.selectedFilePath);
    if (action === "next") {
      e.preventDefault();
      const next = items[Math.min(items.length - 1, idx + 1)];
      if (next) {
        store.selectFile(next.path);
        scrollPathIntoView(next.path);
      }
    } else if (action === "previous") {
      e.preventDefault();
      const prev = items[Math.max(0, idx <= 0 ? 0 : idx - 1)];
      if (prev) {
        store.selectFile(prev.path);
        scrollPathIntoView(prev.path);
      }
    } else if (action === "toggle" && store.selectedFilePath) {
      e.preventDefault();
      store.toggleChecked(store.selectedFilePath);
    }
  }

  onMounted(() => window.addEventListener("keydown", onListKeyDown));
  onUnmounted(() => {
    window.removeEventListener("keydown", onListKeyDown);
    if (listScrollRaf) cancelAnimationFrame(listScrollRaf);
  });

  return {
    store,
    t,
    changelistInput,
    changelistTarget,
    changelistNames,
    setChangelistFilter,
    commitChangelist,
    ctxMenu,
    openContextMenu,
    filters,
    expandedDirs,
    toggleDir,
    setFilter,
    setViewMode,
    onSearchChange,
    clearStatusFilters,
    treeRows,
    handleTreeRowClick,
    groupedEntries,
    depthIndent,
    displayName,
    applyChangelist,
    revealFile,
    confirmRevert,
    confirmDelete,
    exportPatch,
    importPatch,
    copyPath,
    listScrollEl,
    listScrollTop,
    listViewportHeight,
    listScrollRaf,
    onListScroll,
    isSingleFlatGroup,
    flatWindow,
    scrollPathIntoView,
    onListKeyDown,
  };
}
