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
import { useWorkspaceStore, type StatusFilter } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import { api } from "@/lib/tauri";
import type { StatusEntry } from "@/types/svn";
import DiffViewer from "./DiffViewer.vue";
import FileTypeIcon from "./FileTypeIcon.vue";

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
const ctxMenu = ref<{ x: number; y: number; entry: StatusEntry } | null>(null);
function openContextMenu(e: MouseEvent, entry: StatusEntry) {
  e.preventDefault();
  store.selectFile(entry.path);
  ctxMenu.value = {
    x: Math.min(e.clientX, window.innerWidth - 230),
    y: Math.max(8, Math.min(e.clientY, window.innerHeight - 540)),
    entry,
  };
}
function closeCtx() {
  ctxMenu.value = null;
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
  store.statusViewMode = mode;
  await store.refreshStatus();
}

function onSearchChange() {
  const visible = new Set(store.filteredStatus.map((e) => e.path));
  if (store.selectedFilePath && !visible.has(store.selectedFilePath)) {
    store.selectedFilePath = null;
    store.currentDiff = null;
  }
}

interface TreeRow {
  path: string;
  name: string;
  depth: number;
  isDir: boolean;
  entry: StatusEntry | null;
  hasChangedDescendant: boolean;
}

const treeRows = computed<TreeRow[]>(() => {
  if (store.statusViewMode !== "tree") return [];

  interface Node {
    path: string;
    name: string;
    isDir: boolean;
    entry: StatusEntry | null;
    children: Map<string, Node>;
    hasChangedDescendant: boolean;
  }

  const root = new Map<string, Node>();
  const ensureNode = (fullPath: string, isDir: boolean, entry: StatusEntry | null): Node => {
    const parts = fullPath.split("/").filter(Boolean);
    let map = root;
    let acc = "";
    let current!: Node;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      acc = acc ? `${acc}/${part}` : part;
      const isLast = i === parts.length - 1;
      let node = map.get(part);
      if (!node) {
        node = {
          path: acc,
          name: part,
          isDir: isLast ? isDir : true,
          entry: isLast ? entry : null,
          children: new Map(),
          hasChangedDescendant: false,
        };
        map.set(part, node);
      } else if (isLast && entry) {
        node.entry = entry;
        node.isDir = isDir;
      }
      current = node;
      map = node.children;
    }
    return current;
  };

  for (const e of store.filteredStatus) {
    ensureNode(e.path, e.isDir, e);
  }

  const markChanged = (node: Node): boolean => {
    let changed =
      node.entry !== null &&
      node.entry.itemStatus !== "normal" &&
      node.entry.itemStatus !== "ignored";
    for (const child of node.children.values()) {
      if (markChanged(child)) changed = true;
    }
    node.hasChangedDescendant = changed;
    return changed;
  };
  for (const n of root.values()) markChanged(n);

  const isSearching = store.searchQuery.trim().length > 0;
  const rows: TreeRow[] = [];

  const walk = (map: Map<string, Node>, depth: number) => {
    const sorted = Array.from(map.values()).sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const node of sorted) {
      rows.push({
        path: node.path,
        name: node.name,
        depth,
        isDir: node.isDir,
        entry: node.entry,
        hasChangedDescendant: node.hasChangedDescendant,
      });
      if (node.isDir && (isSearching || expandedDirs.value.has(node.path))) {
        walk(node.children, depth + 1);
      }
    }
  };

  walk(root, 0);
  return rows;
});

function handleTreeRowClick(row: TreeRow) {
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

function statusBadge(entry: StatusEntry): { label: string; cls: string } {
  if (entry.treeConflicted || entry.itemStatus === "conflicted") {
    return { label: "C", cls: "bg-red-500/20 text-red-500" };
  }
  switch (entry.itemStatus) {
    case "modified":
      return { label: "M", cls: "bg-amber-500/20 text-amber-600 dark:text-amber-400" };
    case "added":
      return { label: "A", cls: "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400" };
    case "deleted":
      return { label: "D", cls: "bg-rose-500/20 text-rose-600 dark:text-rose-400" };
    case "unversioned":
      return { label: "?", cls: "bg-zinc-500/20 text-zinc-500" };
    case "missing":
      return { label: "!", cls: "bg-orange-500/20 text-orange-500" };
    case "replaced":
      return { label: "R", cls: "bg-purple-500/20 text-purple-500" };
    default:
      return { label: "·", cls: "bg-transparent text-zinc-400" };
  }
}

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

// Keyboard navigation (↑/↓ to navigate, Space to check)
function scrollPathIntoView(path: string) {
  nextTick(() => {
    const nodes = document.querySelectorAll<HTMLElement>("[data-wc-path]");
    for (const node of nodes) {
      if (node.dataset.wcPath === path) {
        node.scrollIntoView({ block: "nearest" });
        break;
      }
    }
  });
}

function onListKeyDown(e: KeyboardEvent) {
  if (e.key === "Escape" && ctxMenu.value) {
    closeCtx();
    return;
  }
  if (store.anyModalOpen) return;
  if (
    document.activeElement?.tagName === "INPUT" ||
    document.activeElement?.tagName === "TEXTAREA" ||
    document.activeElement?.tagName === "SELECT"
  ) {
    return;
  }
  const items = store.filteredStatus;
  if (items.length === 0) return;
  const idx = items.findIndex((i) => i.path === store.selectedFilePath);
  if (e.key === "ArrowDown") {
    e.preventDefault();
    const next = items[Math.min(items.length - 1, idx + 1)];
    if (next) {
      store.selectFile(next.path);
      scrollPathIntoView(next.path);
    }
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    const prev = items[Math.max(0, idx <= 0 ? 0 : idx - 1)];
    if (prev) {
      store.selectFile(prev.path);
      scrollPathIntoView(prev.path);
    }
  } else if (e.key === " " && store.selectedFilePath) {
    e.preventDefault();
    store.toggleChecked(store.selectedFilePath);
  }
}

onMounted(() => window.addEventListener("keydown", onListKeyDown));
onUnmounted(() => window.removeEventListener("keydown", onListKeyDown));
</script>

<template>
  <div class="flex flex-col h-full overflow-hidden" @click="closeCtx">
    <!-- Filter & Search Bar -->
    <div
      class="h-10 shrink-0 px-3 border-b flex items-center justify-between gap-2"
      style="background: var(--bg-window); border-color: var(--border)"
    >
      <div class="flex items-center gap-1">
        <button
          v-for="f in filters"
          :key="f.id"
          class="px-2 py-1 rounded-md text-xs font-medium transition-colors"
          :style="
            store.statusFilter === f.id
              ? 'background: var(--bg-selected); color: var(--accent)'
              : 'color: var(--text-secondary)'
          "
          @click="setFilter(f.id)"
        >
          {{ f.label }}
        </button>
      </div>

      <div class="flex items-center gap-2">
        <button
          class="px-2 h-7 rounded-md border text-[11px] font-medium flex items-center gap-1 hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border); color: var(--text-secondary)"
          :title="t('applyPatch')"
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
          @click="store.openShelves()"
        >
          <Archive class="w-3.5 h-3.5" />
        </button>

        <button
          class="p-1.5 h-7 rounded-md border hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border); color: var(--text-secondary)"
          :title="t('healthTitle')"
          @click="store.checkHealth()"
        >
          <Activity class="w-3.5 h-3.5" />
        </button>

        <div
          class="flex items-center gap-1.5 px-2 h-7 rounded-md border w-48"
          style="background: var(--bg-surface); border-color: var(--border)"
        >
          <Search class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
          <input
            v-model="store.searchQuery"
            type="text"
            :placeholder="t('filterPlaceholder')"
            class="bg-transparent outline-none text-xs w-full"
            @input="onSearchChange"
          />
        </div>

        <div
          class="flex items-center p-0.5 rounded-md border"
          style="background: var(--bg-subtle); border-color: var(--border-subtle)"
        >
          <button
            class="p-1 rounded transition-colors"
            :style="store.statusViewMode === 'flat' ? 'background: var(--bg-selected); color: var(--accent)' : 'color: var(--text-muted)'"
            :title="t('flatList')"
            @click="setViewMode('flat')"
          >
            <List class="w-3.5 h-3.5" />
          </button>
          <button
            class="p-1 rounded transition-colors"
            :style="store.statusViewMode === 'tree' ? 'background: var(--bg-selected); color: var(--accent)' : 'color: var(--text-muted)'"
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
            @keydown.esc="changelistTarget = null"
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

        <div class="flex-1 overflow-y-auto">
          <div
            v-if="store.filteredStatus.length === 0"
            class="p-6 text-center text-xs"
            style="color: var(--text-muted)"
          >
            {{ t("wcClean") }}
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
              @click="handleTreeRowClick(row)"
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
                :checked="store.checkedPaths.has(row.path)"
                @click.stop
                @change="store.toggleChecked(row.path)"
              />

              <span
                v-if="row.entry && row.entry.itemStatus !== 'normal'"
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
                  class="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0"
                />
              </div>

              <div
                v-if="row.entry"
                class="hidden group-hover:flex items-center gap-0.5 shrink-0"
                @click.stop
              >
                <button
                  v-if="row.entry.itemStatus === 'unversioned'"
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  :title="t('addToSvn')"
                  @click="store.addFiles([row.path])"
                >
                  <Plus class="w-3.5 h-3.5 text-emerald-500" />
                </button>
                <button
                  v-if="row.entry.itemStatus !== 'unversioned' && row.entry.itemStatus !== 'normal'"
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  :title="t('revert')"
                  @click="confirmRevert([row.path])"
                >
                  <RotateCcw class="w-3.5 h-3.5 text-amber-500" />
                </button>
                <button
                  v-if="!row.isDir && row.entry.itemStatus !== 'unversioned'"
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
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
              v-for="entry in group.entries"
              :key="entry.path"
              class="group px-2.5 py-1.5 border-b flex items-center gap-2 cursor-pointer transition-colors"
              :data-wc-path="entry.path"
              :style="{
                borderColor: 'var(--border-subtle)',
                background:
                  store.selectedFilePath === entry.path ? 'var(--bg-selected)' : 'transparent',
                paddingLeft: `${10 + depthIndent(entry.path)}px`,
              }"
              @click="store.selectFile(entry.path)"
              @contextmenu="openContextMenu($event, entry)"
            >
              <input
                v-if="entry.itemStatus !== 'normal' && entry.itemStatus !== 'unversioned'"
                type="checkbox"
                class="rounded accent-blue-600 shrink-0"
                :checked="store.checkedPaths.has(entry.path)"
                @click.stop
                @change="store.toggleChecked(entry.path)"
              />
              <span v-else class="w-3.5 shrink-0" />

              <span
                v-if="entry.itemStatus !== 'normal'"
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
                <div v-if="entry.lock" class="text-[10px] flex items-center gap-1 text-amber-500 mt-0.5">
                  <Lock class="w-2.5 h-2.5" />
                  <span>{{ t("lockedBy", { owner: entry.lock.owner }) }}</span>
                </div>
                <div
                  v-if="entry.itemStatus === 'conflicted' || entry.treeConflicted"
                  class="mt-1 flex items-center gap-1"
                  @click.stop
                >
                  <AlertTriangle class="w-3 h-3 text-red-500 shrink-0" />
                  <button
                    class="px-1.5 py-0.2 rounded text-[10px] bg-red-500/15 text-red-500 hover:bg-red-500/25"
                    @click="store.resolveFiles([entry.path], 'mine-full')"
                  >
                    {{ t("resolveMine") }}
                  </button>
                  <button
                    class="px-1.5 py-0.2 rounded text-[10px] bg-red-500/15 text-red-500 hover:bg-red-500/25"
                    @click="store.resolveFiles([entry.path], 'theirs-full')"
                  >
                    {{ t("resolveTheirs") }}
                  </button>
                  <button
                    class="px-1.5 py-0.2 rounded text-[10px] bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/25"
                    @click="store.resolveFiles([entry.path], 'working')"
                  >
                    {{ t("resolveWorking") }}
                  </button>
                  <button
                    class="px-1.5 py-0.2 rounded text-[10px] bg-blue-500/15 text-blue-600 dark:text-blue-400 hover:bg-blue-500/25"
                    @click="store.suggestAiConflict(entry.path)"
                  >
                    {{ t("aiConflictBtn") }}
                  </button>
                  <button
                    v-if="store.config.settings.externalMergeTool"
                    class="px-1.5 py-0.2 rounded text-[10px] bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/25"
                    @click="store.openExternalMerge(entry.path)"
                  >
                    {{ t("externalMergeBtn") }}
                  </button>
                </div>
              </div>

              <!-- Quick row actions -->
              <div class="hidden group-hover:flex items-center gap-0.5 shrink-0" @click.stop>
                <button
                  v-if="entry.itemStatus === 'unversioned'"
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  :title="t('addToSvn')"
                  @click="store.addFiles([entry.path])"
                >
                  <Plus class="w-3.5 h-3.5 text-emerald-500" />
                </button>
                <button
                  v-if="entry.itemStatus !== 'unversioned' && entry.itemStatus !== 'normal'"
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  :title="t('revert')"
                  @click="confirmRevert([entry.path])"
                >
                  <RotateCcw class="w-3.5 h-3.5 text-amber-500" />
                </button>
                <button
                  v-if="!entry.isDir && entry.itemStatus !== 'unversioned'"
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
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
                  <Unlock v-if="entry.lock" class="w-3.5 h-3.5 text-amber-500" />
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
                  class="p-1 rounded hover:bg-red-500/15"
                  :title="t('svnDelete')"
                  @click="confirmDelete([entry.path])"
                >
                  <Trash2 class="w-3.5 h-3.5 text-red-500" />
                </button>
              </div>
            </div>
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

    <!-- Native-style Right-Click Context Menu -->
    <div v-if="ctxMenu" class="fixed inset-0 z-40" @click="closeCtx" @contextmenu.prevent="closeCtx" />
    <div
      v-if="ctxMenu"
      @contextmenu.prevent
      class="fixed z-50 w-52 rounded-lg border shadow-xl py-1 text-xs max-h-[85vh] overflow-y-auto"
      :style="{
        left: ctxMenu.x + 'px',
        top: ctxMenu.y + 'px',
        background: 'var(--bg-surface)',
        borderColor: 'var(--border)',
      }"
      @click.stop="closeCtx"
    >
      <button
        v-if="ctxMenu.entry.itemStatus === 'unversioned'"
        class="ctx-item"
        @click="store.addFiles([ctxMenu.entry.path])"
      >
        <Plus class="w-3.5 h-3.5 shrink-0 text-emerald-500" />
        <span>{{ t("addToSvn") }}</span>
      </button>
      <button
        v-if="ctxMenu.entry.itemStatus === 'unversioned'"
        class="ctx-item"
        @click="store.addIgnore(ctxMenu.entry.path, false)"
      >
        <EyeOff class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
        <span>{{ t("ignoreFile") }}</span>
      </button>
      <button
        v-if="ctxMenu.entry.itemStatus === 'unversioned'"
        class="ctx-item"
        @click="store.addIgnore(ctxMenu.entry.path, true)"
      >
        <EyeOff class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
        <span>{{ t("ignoreExt") }}</span>
      </button>

      <template v-if="ctxMenu.entry.itemStatus !== 'unversioned'">
        <button
          v-if="ctxMenu.entry.itemStatus !== 'normal'"
          class="ctx-item text-amber-600 dark:text-amber-400"
          @click="confirmRevert([ctxMenu.entry.path])"
        >
          <RotateCcw class="w-3.5 h-3.5 shrink-0" />
          <span>{{ t("revert") }}</span>
        </button>
        <button class="ctx-item" @click="store.openFileHistory(ctxMenu.entry.path)">
          <History class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
          <span>{{ t("viewHistory") }}</span>
        </button>
        <button v-if="!ctxMenu.entry.isDir" class="ctx-item" @click="store.openBlame(ctxMenu.entry.path)">
          <FileCode2 class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
          <span>{{ t("tabBlame") }}</span>
        </button>
        <button class="ctx-item" @click="store.openProps(ctxMenu.entry.path)">
          <FileCog class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
          <span>{{ t("viewProps") }}</span>
        </button>
        <div class="my-1 border-t" style="border-color: var(--border-subtle)" />
        <button
          v-if="!ctxMenu.entry.isDir"
          class="ctx-item"
          @click="
            ctxMenu.entry.lock
              ? store.unlockFiles([ctxMenu.entry.path])
              : store.lockFiles([ctxMenu.entry.path])
          "
        >
          <Unlock v-if="ctxMenu.entry.lock" class="w-3.5 h-3.5 shrink-0 text-amber-500" />
          <Lock v-else class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
          <span>{{ ctxMenu.entry.lock ? t("unlock") : t("lock") }}</span>
        </button>
        <button class="ctx-item" @click="changelistTarget = ctxMenu.entry.path">
          <Tag class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
          <span>{{ t("assignChangelist") }}</span>
        </button>
        <button
          v-if="ctxMenu.entry.changelist"
          class="ctx-item"
          @click="store.removeChangelist([ctxMenu.entry.path])"
        >
          <X class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
          <span>{{ t("removeChangelist") }}</span>
        </button>
        <button
          class="ctx-item"
          @click="exportPatch([ctxMenu.entry.path])"
        >
          <FileDiff class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
          <span>{{ t("createPatch") }}</span>
        </button>
        <button
          v-if="ctxMenu.entry.itemStatus !== 'unversioned' && !ctxMenu.entry.isDir"
          class="ctx-item"
          @click="store.openInEditor(ctxMenu.entry.path)"
        >
          <FileCode2 class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
          <span>{{ t("openInEditor") }}</span>
        </button>
        <button
          v-if="store.config.settings.externalDiffTool"
          class="ctx-item"
          @click="store.openExternalDiff(ctxMenu.entry.path)"
        >
          <FileDiff class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
          <span>{{ t("openExternalDiff") }}</span>
        </button>
      </template>

      <div class="my-1 border-t" style="border-color: var(--border-subtle)" />
      <button class="ctx-item" @click="copyPath(ctxMenu.entry.path)">
        <Copy class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
        <span>{{ t("copyRelPath") }}</span>
      </button>
      <button class="ctx-item" @click="revealFile(ctxMenu.entry.path)">
        <FolderOpen class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
        <span>{{ t("revealInFinder") }}</span>
      </button>
      <button
        v-if="ctxMenu.entry.itemStatus !== 'unversioned'"
        class="ctx-item text-red-500"
        @click="confirmDelete([ctxMenu.entry.path])"
      >
        <Trash2 class="w-3.5 h-3.5 shrink-0" />
        <span>{{ t("svnDelete") }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.ctx-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  text-align: left;
  padding: 6px 12px;
  font-size: 12px;
  cursor: pointer;
}
.ctx-item:hover {
  background: var(--bg-hover);
}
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
