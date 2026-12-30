<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  List,
  FolderTree,
  Lock,
  Unlock,
  Plus,
  Trash2,
  RotateCcw,
  Search,
  Tag,
  FileCode2,
  FolderOpen,
  AlertTriangle,
  FileDiff,
  Archive,
  Activity,
  History,
  EyeOff,
  FileCog,
  Copy,
  X,
} from "lucide-vue-next";
import { open, save } from "@tauri-apps/plugin-dialog";
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from "reka-ui";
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
import DiffViewer from "./DiffViewer.vue";
import FileTypeIcon from "./FileTypeIcon.vue";
import ContextMenu from "./ContextMenu.vue";
import ContextMenuItem from "./ContextMenuItem.vue";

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
</script>

<template>
  <div class="flex flex-col h-full overflow-hidden" data-guide-view="svn-changes">
    <!-- Filter & Search Bar -->
    <div
      class="h-10 shrink-0 px-3 border-b flex items-center justify-between gap-2"
      style="background: var(--bg-window); border-color: var(--border)"
    >
      <div
        class="flex items-center p-0.5 rounded-lg border gap-0.5"
        style="background: var(--bg-subtle); border-color: var(--border-subtle)"
        data-guide-control="control-svn-filters"
      >
        <button
          v-for="f in filters"
          :key="f.id"
          class="px-2.5 py-0.5 rounded-md text-xs font-medium transition-all"
          :style="
            store.statusFilter === f.id
              ? 'background: var(--bg-elevated); color: var(--accent); box-shadow: var(--shadow-sm)'
              : 'color: var(--text-muted)'
          "
          @click="setFilter(f.id)"
        >
          {{ f.label }}
        </button>
      </div>

      <div class="flex items-center gap-2">
        <button
          v-if="store.conflictCount > 0"
          class="px-2 h-7 rounded-md border text-[11px] font-medium flex items-center gap-1 hover:bg-danger/10"
          style="border-color: var(--danger); color: var(--danger)"
          :title="t('resolveConflictsTitle')"
          data-guide-control="op-resolve-conflicts"
          @click="store.openResolveConflicts(store.selectedFilePath)"
        >
          <AlertTriangle class="w-3.5 h-3.5" />
          <span>{{ t("resolveConflictsButton", { n: store.conflictCount }) }}</span>
        </button>
        <button
          class="px-2 h-7 rounded-md border text-[11px] font-medium flex items-center gap-1 hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border); color: var(--text-secondary)"
          :title="t('applyPatch')"
          data-guide-control="op-patch"
          @click="importPatch"
        >
          <FileDiff class="w-3.5 h-3.5" />
          <span>{{ t("patchBtn") }}</span>
        </button>

        <select
          v-if="changelistNames.length > 0"
          class="h-7 px-1.5 rounded-md border text-[11px] outline-none max-w-[120px]"
          style="background: var(--bg-surface); border-color: var(--border); color: var(--text-secondary)"
          :value="store.statusChangelistFilter ?? ''"
          :title="t('filterChangelist')"
          @change="setChangelistFilter(($event.target as HTMLSelectElement).value)"
        >
          <option value="">{{ t("filterChangelist") }}</option>
          <option v-for="cl in changelistNames" :key="cl" :value="cl">{{ cl }}</option>
        </select>

        <button
          class="p-1.5 h-7 rounded-md border hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border); color: var(--text-secondary)"
          :title="t('shelvesTitle')"
          data-guide-control="op-shelves"
          @click="store.openShelves()"
        >
          <Archive class="w-3.5 h-3.5" />
        </button>

        <button
          class="p-1.5 h-7 rounded-md border hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border); color: var(--text-secondary)"
          :title="t('healthTitle')"
          data-guide-control="op-health"
          @click="store.checkHealth()"
        >
          <Activity class="w-3.5 h-3.5" />
        </button>

        <div
          class="flex items-center gap-1.5 px-2 h-7 rounded-md border w-48"
          style="background: var(--bg-surface); border-color: var(--border)"
          data-guide-control="control-svn-search"
        >
          <Search class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
          <input
            v-model="store.searchQuery"
            type="text"
            :placeholder="t('filterPlaceholder')"
            class="bg-transparent outline-none text-xs w-full min-w-0"
            @input="onSearchChange"
          />
          <button
            v-if="store.searchQuery"
            class="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
            style="color: var(--text-muted)"
            :title="t('clear')"
            @click="store.searchQuery = ''; onSearchChange()"
          >
            <X class="w-3 h-3" />
          </button>
        </div>

        <div
          class="flex items-center p-0.5 rounded-md border gap-0.5"
          style="background: var(--bg-subtle); border-color: var(--border-subtle)"
          data-guide-control="control-svn-view-mode"
        >
          <button
            class="p-1 rounded transition-all"
            :style="
              store.statusViewMode === 'flat'
                ? 'background: var(--bg-elevated); color: var(--accent); box-shadow: var(--shadow-sm)'
                : 'color: var(--text-muted)'
            "
            :title="t('flatList')"
            @click="setViewMode('flat')"
          >
            <List class="w-3.5 h-3.5" />
          </button>
          <button
            class="p-1 rounded transition-all"
            :style="
              store.statusViewMode === 'tree'
                ? 'background: var(--bg-elevated); color: var(--accent); box-shadow: var(--shadow-sm)'
                : 'color: var(--text-muted)'
            "
            :title="t('dirTree')"
            @click="setViewMode('tree')"
          >
            <FolderTree class="w-3.5 h-3.5" />
          </button>
        </div>

      </div>
    </div>

    <!-- Resizable Split Workspace: File List (Left 24%) + Diff Viewer (Right 76%) -->
    <SplitterGroup direction="horizontal" class="flex-1 min-h-0 min-w-0">
      <SplitterPanel
        :default-size="24"
        :min-size="16"
        :max-size="45"
        class="flex flex-col min-w-0 min-h-0 overflow-hidden"
        style="background: var(--bg-surface)"
      >
        <div
          class="h-8 shrink-0 px-3 border-b flex items-center justify-between text-[11px]"
          style="background: var(--bg-subtle); border-color: var(--border-subtle); color: var(--text-muted)"
        >
          <span class="tabular-nums">{{ t("itemsCount", { n: store.filteredStatus.length }) }}</span>
          <div class="flex items-center gap-2">
            <button class="hover:underline" @click="store.checkAllVisible()">{{ t("selectAll") }}</button>
            <button v-if="store.checkedPaths.size > 0" class="hover:underline" @click="store.clearChecked()">
              {{ t("clearCount", { n: store.checkedPaths.size }) }}
            </button>
          </div>
        </div>

        <!-- Inline Changelist Assignment Prompt -->
        <div
          v-if="changelistTarget"
          class="px-3 py-2 border-b flex items-center gap-1.5 text-xs"
          style="background: var(--bg-selected); border-color: var(--border)"
        >
          <Tag class="w-3.5 h-3.5 shrink-0" style="color: var(--accent)" />
          <input
            v-model="changelistInput"
            type="text"
            :placeholder="t('changelistPlaceholder')"
            class="flex-1 bg-transparent outline-none text-xs"
            @keydown.enter="applyChangelist"
            @keydown.esc.stop="changelistTarget = null"
            @blur="!changelistInput.trim() && (changelistTarget = null)"
          />
          <button
            class="px-2 py-0.5 rounded text-[11px] font-medium text-white"
            style="background: var(--accent)"
            @mousedown.prevent
            @click="applyChangelist"
          >
            {{ t("save") }}
          </button>
        </div>

        <div ref="listScrollEl" class="flex-1 overflow-y-auto" @scroll.passive="onListScroll">
          <div
            v-if="store.filteredStatus.length === 0"
            class="p-6 text-center text-xs flex flex-col items-center gap-2"
            style="color: var(--text-muted)"
            data-guide-surface="empty-state"
          >
            <template v-if="store.statusNoMatches">
              <span>{{ t("wcNoMatches") }}</span>
              <button
                class="px-2.5 py-1 rounded-md border text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/5"
                style="border-color: var(--border); color: var(--text-secondary)"
                @click="clearStatusFilters"
              >
                {{ t("wcClearFilters") }}
              </button>
            </template>
            <span v-else>{{ t("wcClean") }}</span>
          </div>

          <!-- Real Collapsible Tree Mode -->
          <template v-if="store.statusViewMode === 'tree'">
            <div
              v-for="row in treeRows"
              :key="row.path"
              class="group px-2.5 py-1.5 border-b flex items-center gap-1.5 cursor-pointer transition-colors"
              :data-wc-path="row.path"
              :style="{
                borderColor: 'var(--border-subtle)',
                background:
                  store.selectedFilePath === row.path ? 'var(--bg-selected)' : 'transparent',
                paddingLeft: `${8 + row.depth * 16}px`,
              }"
              tabindex="0"
              :data-guide-control="row.entry && isSvnConflicted(row.entry) ? 'control-svn-resolve-buttons' : 'control-svn-row-actions'"
              @click="handleTreeRowClick(row)"
              @keydown="row.entry && openContextMenu($event, row.entry)"
              @contextmenu="row.entry && openContextMenu($event, row.entry)"
            >
              <button
                v-if="row.isDir"
                class="w-4 h-4 flex items-center justify-center shrink-0 rounded hover:bg-black/10 dark:hover:bg-white/10"
                @click.stop="toggleDir(row.path)"
              >
                <ChevronDown
                  v-if="expandedDirs.has(row.path) || store.searchQuery.trim().length > 0"
                  class="w-3.5 h-3.5"
                  style="color: var(--text-muted)"
                />
                <ChevronRight v-else class="w-3.5 h-3.5" style="color: var(--text-muted)" />
              </button>
              <span v-else class="w-4 shrink-0" />

              <input
                v-if="row.entry && row.entry.itemStatus !== 'normal' && row.entry.itemStatus !== 'unversioned'"
                type="checkbox"
                class="rounded accent-blue-600 shrink-0"
                data-guide-control="control-svn-checkbox"
                :checked="store.checkedPaths.has(row.path)"
                @click.stop
                @change="store.toggleChecked(row.path)"
              />

              <span
                v-if="row.entry && (row.entry.itemStatus !== 'normal' || isSvnConflicted(row.entry))"
                class="w-4 h-4 rounded text-[10px] font-bold flex items-center justify-center shrink-0 font-mono-code"
                :class="statusBadge(row.entry).cls"
              >
                {{ statusBadge(row.entry).label }}
              </span>

              <Folder
                v-if="row.isDir"
                class="w-4 h-4 shrink-0"
                :style="row.hasChangedDescendant ? 'color: var(--accent)' : 'color: var(--text-muted)'"
              />
              <FileTypeIcon v-else :name="row.name" :size="15" />

              <div class="min-w-0 flex-1 flex items-center gap-1.5">
                <span class="text-[13px] truncate" :title="row.path">{{ row.name }}</span>
                <span
                  v-if="row.isDir && row.hasChangedDescendant && !expandedDirs.has(row.path)"
                  class="w-1.5 h-1.5 rounded-full bg-warning shrink-0"
                />
              </div>

              <div
                v-if="row.entry"
                class="hidden group-hover:flex group-focus-within:flex items-center gap-0.5 shrink-0"
                data-guide-control="control-svn-row-actions"
                @click.stop
              >
                <button
                  v-if="row.entry.itemStatus === 'unversioned'"
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  :title="t('addToSvn')"
                  @click="store.addFiles([row.path])"
                >
                  <Plus class="w-3.5 h-3.5 text-success" />
                </button>
                <button
                  v-if="row.entry.itemStatus !== 'unversioned' && row.entry.itemStatus !== 'normal'"
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  :title="t('revert')"
                  @click="confirmRevert([row.path])"
                >
                  <RotateCcw class="w-3.5 h-3.5 text-warning" />
                </button>
                <button
                  v-if="!row.isDir && row.entry.itemStatus !== 'unversioned'"
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  data-guide-control="view-svn-blame"
                  :title="t('tabBlame')"
                  @click="store.openBlame(row.path)"
                >
                  <FileCode2 class="w-3.5 h-3.5" style="color: var(--text-secondary)" />
                </button>
                <button
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  :title="t('revealInFinder')"
                  @click="revealFile(row.path)"
                >
                  <FolderOpen class="w-3.5 h-3.5" style="color: var(--text-secondary)" />
                </button>
              </div>
            </div>
          </template>

          <!-- Flat Mode (Grouped by Changelist) -->
          <template v-else v-for="group in groupedEntries" :key="group.name">
            <div
              v-if="group.name"
              class="px-3 py-1 text-[11px] font-semibold uppercase tracking-wider border-y flex items-center gap-1.5"
              style="background: var(--bg-subtle); border-color: var(--border-subtle); color: var(--accent)"
            >
              <Tag class="w-3 h-3" />
              <span>{{ group.name }}</span>
              <button
                class="ml-auto px-1.5 py-0.5 rounded text-[10px] font-medium normal-case hover:bg-black/10 dark:hover:bg-white/10"
                style="color: var(--accent)"
                @click="commitChangelist(group.name)"
              >
                {{ t("commitChangelist") }}
              </button>
              <span class="tabular-nums opacity-70">{{ group.entries.length }}</span>
            </div>

            <div
              v-if="flatWindow && flatWindow.topPad > 0"
              aria-hidden="true"
              :style="{ height: flatWindow.topPad + 'px' }"
            />
            <div
              v-for="entry in flatWindow ? group.entries.slice(flatWindow.start, flatWindow.end) : group.entries"
              :key="entry.path"
              class="group px-2.5 py-1.5 border-b flex items-center gap-2 cursor-pointer transition-colors"
              :data-wc-path="entry.path"
              :style="{
                borderColor: 'var(--border-subtle)',
                background:
                  store.selectedFilePath === entry.path ? 'var(--bg-selected)' : 'transparent',
                paddingLeft: `${10 + depthIndent(entry.path)}px`,
              }"
              tabindex="0"
              :data-guide-control="isSvnConflicted(entry) ? 'control-svn-resolve-buttons' : 'control-svn-row-actions'"
              @click="store.selectFile(entry.path)"
              @keydown="openContextMenu($event, entry)"
              @contextmenu="openContextMenu($event, entry)"
            >
              <input
                v-if="entry.itemStatus !== 'normal' && entry.itemStatus !== 'unversioned'"
                type="checkbox"
                class="rounded accent-blue-600 shrink-0"
                data-guide-control="control-svn-checkbox"
                :checked="store.checkedPaths.has(entry.path)"
                @click.stop
                @change="store.toggleChecked(entry.path)"
              />
              <span v-else class="w-3.5 shrink-0" />

              <span
                v-if="entry.itemStatus !== 'normal' || isSvnConflicted(entry)"
                class="w-4 h-4 rounded text-[10px] font-bold flex items-center justify-center shrink-0 font-mono-code"
                :class="statusBadge(entry).cls"
              >
                {{ statusBadge(entry).label }}
              </span>
              <span v-else class="w-4 shrink-0" />

              <Folder v-if="entry.isDir" class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
              <FileTypeIcon v-else :name="entry.path" :size="15" />

              <div class="min-w-0 flex-1 leading-tight">
                <div class="text-xs font-medium truncate" :title="entry.path">
                  {{ splitFilePath(entry.path).name }}
                </div>
                <div
                  v-if="splitFilePath(entry.path).dir"
                  class="text-[10.5px] truncate"
                  style="color: var(--text-muted)"
                  :title="entry.path"
                >
                  {{ splitFilePath(entry.path).dir }}
                </div>
                <div v-if="entry.lock" class="text-[10px] flex items-center gap-1 text-warning mt-0.5">
                  <Lock class="w-2.5 h-2.5" />
                  <span>{{ t("lockedBy", { owner: entry.lock.owner }) }}</span>
                </div>
                <div
                  v-if="isSvnConflicted(entry)"
                  class="mt-1 flex items-center gap-1"
                  data-guide-control="control-svn-resolve-buttons"
                  @click.stop
                >
                  <AlertTriangle class="w-3 h-3 text-danger shrink-0" />
                  <button
                    class="px-1.5 py-0.2 rounded text-[10px] bg-danger/15 text-danger hover:bg-danger/25"
                    @click="store.requestResolveFiles([entry.path], 'mine-full')"
                  >
                    {{ t("resolveMine") }}
                  </button>
                  <button
                    class="px-1.5 py-0.2 rounded text-[10px] bg-danger/15 text-danger hover:bg-danger/25"
                    @click="store.requestResolveFiles([entry.path], 'theirs-full')"
                  >
                    {{ t("resolveTheirs") }}
                  </button>
                  <button
                    class="px-1.5 py-0.2 rounded text-[10px] bg-success/15 text-success hover:bg-success/25"
                    @click="store.requestResolveFiles([entry.path], 'working')"
                  >
                    {{ t("resolveWorking") }}
                  </button>
                  <button
                    v-if="isSvnTextConflict(entry)"
                    class="px-1.5 py-0.2 rounded text-[10px] bg-info/15 text-info hover:bg-info/25"
                    data-guide-control="control-svn-ai-merge"
                    @click="store.requestAiConflictMerge(entry.path)"
                  >
                    {{ t("aiMergeBtn") }}
                  </button>
                  <button
                    v-if="store.config.settings.externalMergeTool"
                    class="px-1.5 py-0.2 rounded text-[10px] bg-warning/15 text-warning hover:bg-warning/25"
                    @click="store.openExternalMerge(entry.path)"
                  >
                    {{ t("externalMergeBtn") }}
                  </button>
                </div>
              </div>

              <!-- Quick row actions -->
              <div
                class="hidden group-hover:flex group-focus-within:flex items-center gap-0.5 shrink-0"
                data-guide-control="control-svn-row-actions"
                @click.stop
              >
                <button
                  v-if="entry.itemStatus === 'unversioned'"
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  :title="t('addToSvn')"
                  @click="store.addFiles([entry.path])"
                >
                  <Plus class="w-3.5 h-3.5 text-success" />
                </button>
                <button
                  v-if="entry.itemStatus !== 'unversioned' && entry.itemStatus !== 'normal'"
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  :title="t('revert')"
                  @click="confirmRevert([entry.path])"
                >
                  <RotateCcw class="w-3.5 h-3.5 text-warning" />
                </button>
                <button
                  v-if="!entry.isDir && entry.itemStatus !== 'unversioned'"
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  data-guide-control="view-svn-blame"
                  :title="t('tabBlame')"
                  @click="store.openBlame(entry.path)"
                >
                  <FileCode2 class="w-3.5 h-3.5" style="color: var(--text-secondary)" />
                </button>
                <button
                  v-if="!entry.isDir && entry.itemStatus !== 'unversioned'"
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  :title="entry.lock ? t('unlock') : t('lock')"
                  @click="entry.lock ? store.unlockFiles([entry.path]) : store.lockFiles([entry.path])"
                >
                  <Unlock v-if="entry.lock" class="w-3.5 h-3.5 text-warning" />
                  <Lock v-else class="w-3.5 h-3.5" style="color: var(--text-secondary)" />
                </button>
                <button
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  :title="t('revealInFinder')"
                  @click="revealFile(entry.path)"
                >
                  <FolderOpen class="w-3.5 h-3.5" style="color: var(--text-secondary)" />
                </button>
                <button
                  v-if="entry.itemStatus !== 'unversioned'"
                  class="p-1 rounded hover:bg-danger/15"
                  :title="t('svnDelete')"
                  @click="confirmDelete([entry.path])"
                >
                  <Trash2 class="w-3.5 h-3.5 text-danger" />
                </button>
              </div>
            </div>
            <div
              v-if="flatWindow && flatWindow.bottomPad > 0"
              aria-hidden="true"
              :style="{ height: flatWindow.bottomPad + 'px' }"
            />
          </template>
        </div>
      </SplitterPanel>

      <!-- Resizer Handle -->
      <SplitterResizeHandle class="svn-handle w-1" />

      <!-- Right: Diff Viewer -->
      <SplitterPanel :default-size="76" :min-size="45" class="min-w-0 h-full overflow-hidden">
        <DiffViewer
          :diff="store.currentDiff"
          :loading="store.diffLoading"
          :allow-external-diff="true"
        />
      </SplitterPanel>
    </SplitterGroup>

    <!-- Context Menu -->
    <ContextMenu
      :open="!!ctxMenu"
      :anchor="ctxMenu?.anchor ?? null"
      :keyboard="ctxMenu?.keyboard ?? false"
      :label="t('contextMenuLabel')"
      @close="ctxMenu = null"
    >
      <template v-if="ctxMenu">
        <ContextMenuItem
          v-if="ctxMenu.entry.itemStatus === 'unversioned'"
          @click="store.addFiles([ctxMenu.entry.path])"
        >
          <Plus class="w-3.5 h-3.5 shrink-0 text-success" />
          <span>{{ t("addToSvn") }}</span>
        </ContextMenuItem>
        <ContextMenuItem
          v-if="ctxMenu.entry.itemStatus === 'unversioned'"
          @click="store.addIgnore(ctxMenu.entry.path, false)"
        >
          <EyeOff class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
          <span>{{ t("ignoreFile") }}</span>
        </ContextMenuItem>
        <ContextMenuItem
          v-if="ctxMenu.entry.itemStatus === 'unversioned'"
          @click="store.addIgnore(ctxMenu.entry.path, true)"
        >
          <EyeOff class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
          <span>{{ t("ignoreExt") }}</span>
        </ContextMenuItem>

        <template v-if="ctxMenu.entry.itemStatus !== 'unversioned'">
          <ContextMenuItem
            v-if="ctxMenu.entry.itemStatus !== 'normal'"
            class="text-warning"
            @click="confirmRevert([ctxMenu.entry.path])"
          >
            <RotateCcw class="w-3.5 h-3.5 shrink-0" />
            <span>{{ t("revert") }}</span>
          </ContextMenuItem>
          <ContextMenuItem @click="store.openFileHistory(ctxMenu.entry.path)">
            <History class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
            <span>{{ t("viewHistory") }}</span>
          </ContextMenuItem>
          <ContextMenuItem
            v-if="!ctxMenu.entry.isDir"
            @click="store.openBlame(ctxMenu.entry.path)"
          >
            <FileCode2 class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
            <span>{{ t("tabBlame") }}</span>
          </ContextMenuItem>
          <ContextMenuItem @click="store.openProps(ctxMenu.entry.path)">
            <FileCog class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
            <span>{{ t("viewProps") }}</span>
          </ContextMenuItem>
          <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
          <ContextMenuItem
            v-if="!ctxMenu.entry.isDir"
            @click="
              ctxMenu.entry.lock
                ? store.unlockFiles([ctxMenu.entry.path])
                : store.lockFiles([ctxMenu.entry.path])
            "
          >
            <Unlock v-if="ctxMenu.entry.lock" class="w-3.5 h-3.5 shrink-0 text-warning" />
            <Lock v-else class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
            <span>{{ ctxMenu.entry.lock ? t("unlock") : t("lock") }}</span>
          </ContextMenuItem>
          <ContextMenuItem @click="changelistTarget = ctxMenu.entry.path">
            <Tag class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
            <span>{{ t("assignChangelist") }}</span>
          </ContextMenuItem>
          <ContextMenuItem
            v-if="ctxMenu.entry.changelist"
            @click="store.removeChangelist([ctxMenu.entry.path])"
          >
            <X class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
            <span>{{ t("removeChangelist") }}</span>
          </ContextMenuItem>
          <ContextMenuItem @click="exportPatch([ctxMenu.entry.path])">
            <FileDiff class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
            <span>{{ t("createPatch") }}</span>
          </ContextMenuItem>
          <ContextMenuItem
            v-if="ctxMenu.entry.itemStatus !== 'unversioned' && !ctxMenu.entry.isDir"
            @click="store.openInEditor(ctxMenu.entry.path)"
          >
            <FileCode2 class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
            <span>{{ t("openInEditor") }}</span>
          </ContextMenuItem>
          <ContextMenuItem
            v-if="store.config.settings.externalDiffTool"
            @click="store.openExternalDiff(ctxMenu.entry.path)"
          >
            <FileDiff class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
            <span>{{ t("openExternalDiff") }}</span>
          </ContextMenuItem>
        </template>

        <div style="border-color: var(--border-subtle)" class="my-1 border-t" role="separator" />
        <ContextMenuItem @click="copyPath(ctxMenu.entry.path)">
          <Copy class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
          <span>{{ t("copyRelPath") }}</span>
        </ContextMenuItem>
        <ContextMenuItem @click="revealFile(ctxMenu.entry.path)">
          <FolderOpen class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
          <span>{{ t("revealInFinder") }}</span>
        </ContextMenuItem>
        <ContextMenuItem
          v-if="ctxMenu.entry.itemStatus !== 'unversioned'"
          class="text-danger"
          @click="confirmDelete([ctxMenu.entry.path])"
        >
          <Trash2 class="w-3.5 h-3.5 shrink-0" />
          <span>{{ t("svnDelete") }}</span>
        </ContextMenuItem>
      </template>
    </ContextMenu>
  </div>
</template>

<style scoped>
.svn-handle {
  flex-shrink: 0;
  background: var(--border-subtle);
}
.svn-handle:hover,
.svn-handle:focus-visible,
.svn-handle[data-state="drag"] {
  background: var(--accent);
}
</style>
