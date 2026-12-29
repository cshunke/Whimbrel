<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from "vue";
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Server,
  MoreHorizontal,
  ArrowDownToLine,
  Wrench,
  Activity,
  FolderInput,
  FolderMinus,
  FolderSync,
  TerminalSquare,
  Globe,
  Check,
  Pencil,
  Plus,
  Trash2,
  ExternalLink,
} from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import { api } from "@/lib/tauri";
import WorkspaceIcon from "./WorkspaceIcon.vue";
import kestrelLogo from "@/assets/kestrel-logo.svg";

defineProps<{ width: number }>();

const store = useWorkspaceStore();
const { t } = useI18n();

const creatingGroupIn = ref<"wc" | "repo" | null>(null);
const newGroupName = ref("");
const newGroupInputRef = ref<HTMLInputElement | null>(null);
const renamingGroup = ref<{ kind: "wc" | "repo"; name: string } | null>(null);
const renameGroupInput = ref("");
const collapsedGroups = ref<Set<string>>(new Set());
const relocateModal = ref<{ wcPath: string; fromUrl: string; toUrl: string } | null>(null);
const relocateFromRef = ref<HTMLInputElement | null>(null);
watch(relocateModal, (modal) => {
  store.setLocalModal("relocate", Boolean(modal), () => {
    relocateModal.value = null;
  });
  if (modal) nextTick(() => relocateFromRef.value?.focus());
});
const showBatchMenu = ref(false);
const wcPaneHeight = ref<number>(Number(localStorage.getItem("kestrel.sidebarWcHeight")) || 250);
let stopWcPaneResize: (() => void) | null = null;
function startResizeWcPane(e: PointerEvent) {
  e.preventDefault();
  stopWcPaneResize?.();
  const startY = e.clientY;
  const startH = wcPaneHeight.value;
  const onMove = (ev: PointerEvent) => {
    const max = Math.max(200, Math.floor(window.innerHeight * 0.6));
    wcPaneHeight.value = Math.min(max, Math.max(120, startH + (ev.clientY - startY)));
  };
  const cleanup = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    stopWcPaneResize = null;
  };
  const onUp = () => {
    localStorage.setItem("kestrel.sidebarWcHeight", String(wcPaneHeight.value));
    cleanup();
  };
  stopWcPaneResize = cleanup;
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
}
const dragItem = ref<{ kind: "wc" | "repo"; id: string } | null>(null);

function runBatch(action: "fetchAllGit" | "updateAll" | "cleanupAll" | "checkAll") {
  showBatchMenu.value = false;
  if (action === "fetchAllGit") void store.fetchAllGitWorkingCopies();
  else if (action === "updateAll") void store.updateAllWorkingCopies();
  else if (action === "cleanupAll") void store.cleanupAllWorkingCopies();
  else void store.checkAllWorkingCopies();
}
const dragOverTarget = ref<string | null>(null);
const dragPos = ref<{ x: number; y: number } | null>(null);
const dragGhostLabel = ref("");

interface PendingDrag {
  kind: "wc" | "repo";
  id: string;
  label: string;
  startX: number;
  startY: number;
  moved: boolean;
}
let pendingDrag: PendingDrag | null = null;

function onItemPointerDown(
  e: PointerEvent,
  kind: "wc" | "repo",
  id: string,
  label: string
) {
  if (e.button !== 0) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest("button, input, textarea, select")) return;
  pendingDrag = { kind, id, label, startX: e.clientX, startY: e.clientY, moved: false };
  try {
    (e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId);
  } catch {
    // ignore
  }
  window.addEventListener("pointermove", onWindowPointerMove, { passive: false });
  window.addEventListener("pointerup", onWindowPointerUp);
  window.addEventListener("pointercancel", onWindowPointerCancel);
}

function findDropZone(x: number, y: number, kind: "wc" | "repo"): string | null {
  const el = document.elementFromPoint(x, y) as HTMLElement | null;
  const zone = el?.closest("[data-drop-kind]") as HTMLElement | null;
  if (!zone || zone.dataset.dropKind !== kind) return null;
  const raw = zone.dataset.dropGroup || "";
  return raw && raw !== "__ungrouped__" ? raw : null;
}

function onWindowPointerMove(e: PointerEvent) {
  if (!pendingDrag) return;
  if (!pendingDrag.moved) {
    if (Math.hypot(e.clientX - pendingDrag.startX, e.clientY - pendingDrag.startY) < 5) return;
    pendingDrag.moved = true;
    dragItem.value = { kind: pendingDrag.kind, id: pendingDrag.id };
    dragGhostLabel.value = pendingDrag.label;
    document.body.style.userSelect = "none";
  }
  e.preventDefault();
  dragPos.value = { x: e.clientX, y: e.clientY };
  const raw = (() => {
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const zone = el?.closest("[data-drop-kind]") as HTMLElement | null;
    if (!zone || zone.dataset.dropKind !== pendingDrag!.kind) return null;
    return zone.dataset.dropGroup || "";
  })();
  dragOverTarget.value =
    raw === null ? null : `${pendingDrag.kind}:${raw && raw !== "__ungrouped__" ? raw : "__ungrouped__"}`;
}

function currentGroupOf(kind: "wc" | "repo", id: string): string | null {
  return kind === "wc"
    ? store.config.workingCopies.find((w) => w.id === id)?.group ?? null
    : store.config.repositories.find((r) => r.id === id)?.group ?? null;
}

async function applyGroupDrop(kind: "wc" | "repo", id: string, group: string | null) {
  if (currentGroupOf(kind, id) === group) return;
  if (kind === "wc") await store.setWorkingCopyGroup(id, group);
  else await store.setRepositoryGroup(id, group);
}

function cleanupPointerDrag() {
  pendingDrag = null;
  dragItem.value = null;
  dragOverTarget.value = null;
  dragPos.value = null;
  dragGhostLabel.value = "";
  document.body.style.userSelect = "";
  window.removeEventListener("pointermove", onWindowPointerMove);
  window.removeEventListener("pointerup", onWindowPointerUp);
  window.removeEventListener("pointercancel", onWindowPointerCancel);
}

function suppressClickAfterDrag() {
  const block = (ev: MouseEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
  };
  window.addEventListener("click", block, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", block, { capture: true }), 220);
}

function onWindowPointerUp(e: PointerEvent) {
  const drag = pendingDrag;
  if (!drag) return;
  if (drag.moved) {
    const group = findDropZone(e.clientX, e.clientY, drag.kind);
    const zoneFound = (() => {
      const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const z = el?.closest("[data-drop-kind]") as HTMLElement | null;
      return Boolean(z && z.dataset.dropKind === drag.kind);
    })();
    cleanupPointerDrag();
    suppressClickAfterDrag();
    if (zoneFound) {
      void applyGroupDrop(drag.kind, drag.id, group);
    }
    return;
  }
  cleanupPointerDrag();
}

function onWindowPointerCancel() {
  if (pendingDrag?.moved) suppressClickAfterDrag();
  cleanupPointerDrag();
}

onUnmounted(() => {
  stopWcPaneResize?.();
  cleanupPointerDrag();
});

async function openItemTerminal(id: string) {
  itemMenu.value = null;
  const wc = store.config.workingCopies.find((w) => w.id === id);
  if (!wc) return;
  try {
    await api.openInTerminal(wc.path);
  } catch (e) {
    store.handleError(e, wc.repoRoot);
  }
}

async function revealPath(path: string) {
  try {
    await api.revealInFinder(path);
  } catch (e) {
    store.handleError(e);
  }
}

function openRelocate(url: string, wcPath: string) {
  itemMenu.value = null;
  relocateModal.value = { wcPath, fromUrl: url, toUrl: url };
}

async function submitRelocate() {
  const m = relocateModal.value;
  if (!m || !m.fromUrl.trim() || !m.toUrl.trim()) return;
  relocateModal.value = null;
  await store.relocateWorkingCopy(m.wcPath, m.fromUrl.trim(), m.toUrl.trim());
}

const itemMenu = ref<{
  x: number;
  y: number;
  kind: "wc" | "repo";
  id: string;
  currentGroup?: string | null;
} | null>(null);

const wcGroups = computed(() => {
  const set = new Set<string>(store.config.wcGroups || []);
  for (const wc of store.config.workingCopies) {
    if (wc.group) set.add(wc.group);
  }
  return Array.from(set);
});

const repoGroups = computed(() => {
  const set = new Set<string>(store.config.repoGroups || []);
  for (const repo of store.config.repositories) {
    if (repo.group) set.add(repo.group);
  }
  return Array.from(set);
});

const ungroupedWcs = computed(() => store.config.workingCopies.filter((w) => !w.group));
const ungroupedRepos = computed(() => store.config.repositories.filter((r) => !r.group));

function wcsInGroup(g: string) {
  return store.config.workingCopies.filter((w) => w.group === g);
}

function reposInGroup(g: string) {
  return store.config.repositories.filter((r) => r.group === g);
}

function toggleGroup(key: string) {
  const next = new Set(collapsedGroups.value);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  collapsedGroups.value = next;
}

function startCreateGroup(kind: "wc" | "repo") {
  creatingGroupIn.value = creatingGroupIn.value === kind ? null : kind;
  newGroupName.value = "";
  if (creatingGroupIn.value) {
    nextTick(() => newGroupInputRef.value?.focus());
  }
}

function onNewGroupBlur() {
  if (newGroupName.value.trim()) {
    void submitNewGroup();
  } else {
    creatingGroupIn.value = null;
  }
}

async function submitNewGroup() {
  const kind = creatingGroupIn.value;
  if (!kind || !newGroupName.value.trim()) {
    creatingGroupIn.value = null;
    return;
  }
  await store.addGroup(kind, newGroupName.value.trim());
  newGroupName.value = "";
  creatingGroupIn.value = null;
}

function startRenameGroup(kind: "wc" | "repo", name: string) {
  renamingGroup.value = { kind, name };
  renameGroupInput.value = name;
}

async function submitRenameGroup() {
  if (renamingGroup.value && renameGroupInput.value.trim()) {
    await store.renameGroup(
      renamingGroup.value.kind,
      renamingGroup.value.name,
      renameGroupInput.value.trim()
    );
  }
  renamingGroup.value = null;
  renameGroupInput.value = "";
}

function confirmDeleteGroup(kind: "wc" | "repo", name: string) {
  store.askConfirm({
    title: t("confirmTitleDeleteGroup", { name }),
    description: t("confirmDescDeleteGroup"),
    confirmLabel: t("confirmDelete"),
    danger: false,
    onConfirm: () => store.deleteGroup(kind, name),
  });
}

function confirmRemoveWc(id: string, name: string) {
  store.askConfirm({
    title: t("confirmTitleRemoveWc"),
    description: t("confirmDescRemoveWc", { name }),
    confirmLabel: t("confirmRemove"),
    danger: false,
    onConfirm: () => store.removeWorkingCopy(id),
  });
}

function confirmRemoveRepo(id: string, name: string) {
  store.askConfirm({
    title: t("confirmTitleRemoveRepo"),
    description: t("confirmDescRemoveRepo", { name }),
    confirmLabel: t("confirmRemove"),
    danger: false,
    onConfirm: () => store.removeRepository(id),
  });
}

function openItemMenu(e: MouseEvent, kind: "wc" | "repo", id: string, currentGroup?: string | null) {
  e.preventDefault();
  itemMenu.value = {
    x: Math.min(e.clientX, window.innerWidth - 200),
    y: Math.min(e.clientY, window.innerHeight - 220),
    kind,
    id,
    currentGroup,
  };
}

async function moveItemToGroup(group: string | null) {
  if (!itemMenu.value) return;
  const { kind, id } = itemMenu.value;
  itemMenu.value = null;
  if (kind === "wc") await store.setWorkingCopyGroup(id, group);
  else await store.setRepositoryGroup(id, group);
}

function currentItemUrl(kind: "wc" | "repo", id: string): string {
  return kind === "wc"
    ? store.config.workingCopies.find((w) => w.id === id)?.url || ""
    : store.config.repositories.find((r) => r.id === id)?.url || "";
}

function shortBranch(url: string): string {
  const parts = url.split("/").filter(Boolean);
  if (parts.length <= 2) return url;
  return parts.slice(-2).join("/");
}
onUnmounted(() => store.setLocalModal("relocate", false));
</script>

<template>
  <aside
    class="shrink-0 flex flex-col border-r h-full overflow-hidden"
    :style="{ width: width + 'px', background: 'var(--bg-sidebar)', borderColor: 'var(--border)' }"
    @click="itemMenu = null; showBatchMenu = false"
  >
    <!-- Clean macOS Traffic Light Top Region -->
    <div data-tauri-drag-region class="h-12 shrink-0" />

    <div
      class="px-2 overflow-y-auto"
      :class="store.isGit ? 'shrink-0 pb-3 space-y-3' : 'flex-1 pb-3 space-y-5'"
      :style="store.isGit ? { height: wcPaneHeight + 'px' } : undefined"
    >
      <!-- Working Copies Section -->
      <section>
        <div class="flex items-center justify-between px-2 mb-2">
          <span
            class="text-[11px] font-semibold uppercase tracking-[0.06em] flex items-center gap-1.5"
            style="color: var(--text-muted)"
          >
            <HardDrive class="w-3.5 h-3.5 shrink-0 opacity-80" />
            <span>{{ t("workingCopies") }}</span>
          </span>
          <div class="flex items-center gap-0.5">
            <button
              class="p-1 rounded hover:bg-black/8 dark:hover:bg-white/10"
              :title="t('newGroup')"
              @click="startCreateGroup('wc')"
            >
              <FolderPlus class="w-3.5 h-3.5" style="color: var(--text-muted)" />
            </button>
            <button
              class="p-1 rounded hover:bg-black/8 dark:hover:bg-white/10"
              :title="t('addWcTip')"
              @click="store.openAddModal({ mode: 'local' })"
            >
              <Plus class="w-3.5 h-3.5" style="color: var(--text-muted)" />
            </button>
            <div v-if="store.config.workingCopies.length" class="relative">
              <button
                class="p-1 rounded hover:bg-black/8 dark:hover:bg-white/10"
                :title="t('batchActions')"
                @click.stop="showBatchMenu = !showBatchMenu"
              >
                <MoreHorizontal class="w-3.5 h-3.5" style="color: var(--text-muted)" />
              </button>
              <div v-if="showBatchMenu" class="fixed inset-0 z-40" @click="showBatchMenu = false" />
              <div
                v-if="showBatchMenu"
                class="absolute right-0 top-full mt-1 z-50 w-48 rounded-xl border py-1.5 text-xs overflow-hidden backdrop-blur-md"
                style="background: var(--bg-elevated); border-color: var(--border); box-shadow: var(--shadow-lg)"
                @click.stop
              >
                <button v-if="store.gitCopies.length" class="ctx-item" @click="runBatch('fetchAllGit')">
                  <ArrowDownToLine class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
                  <span class="flex-1">{{ t("fetchAllGit") }}</span>
                </button>
                <button v-if="store.svnCopies.length" class="ctx-item" @click="runBatch('updateAll')">
                  <ArrowDownToLine class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
                  <span class="flex-1">{{ t("updateAll") }}</span>
                </button>
                <button v-if="store.svnCopies.length" class="ctx-item" @click="runBatch('cleanupAll')">
                  <Wrench class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
                  <span class="flex-1">{{ t("cleanupAll") }}</span>
                </button>
                <button class="ctx-item" @click="runBatch('checkAll')">
                  <Activity class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
                  <span class="flex-1">{{ t("checkAllWorkspaces") }}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Inline New Group Input (Working Copies) -->
        <div
          v-if="creatingGroupIn === 'wc'"
          class="mx-1 mb-2 p-1.5 rounded-lg border flex items-center gap-1.5"
          style="background: var(--bg-surface); border-color: var(--border)"
          @click.stop
        >
          <input
            ref="newGroupInputRef"
            v-model="newGroupName"
            type="text"
            :placeholder="t('newGroupPlaceholder')"
            class="flex-1 min-w-0 bg-transparent outline-none text-xs px-1"
            @keydown.enter="submitNewGroup"
            @keydown.esc.stop="creatingGroupIn = null"
            @blur="onNewGroupBlur"
          />
          <button
            class="px-2 py-0.5 rounded text-[11px] font-medium text-white shrink-0"
            style="background: var(--accent)"
            @mousedown.prevent
            @click="submitNewGroup"
          >
            {{ t("save") }}
          </button>
        </div>

        <div
          v-if="store.config.workingCopies.length === 0 && wcGroups.length === 0"
          class="px-2 py-1 text-[12px]"
          style="color: var(--text-muted)"
        >
          {{ t("noWorkingCopies") }}
        </div>

        <!-- Working Copy Groups -->
        <div
          v-for="g in wcGroups"
          :key="'wc-g-' + g"
          class="mb-1 rounded-lg transition-colors"
          :style="dragOverTarget === 'wc:' + g ? 'outline: 1.5px dashed var(--accent); background: var(--bg-selected)' : ''"
          data-drop-kind="wc"
          :data-drop-group="g"
        >
          <div
            class="group flex items-center gap-1.5 px-2 py-1 rounded-md cursor-pointer hover:bg-black/5 dark:hover:bg-white/5"
            :style="dragOverTarget === 'wc:' + g ? 'background: var(--bg-selected)' : ''"
            @click="toggleGroup('wc:' + g)"
          >
            <ChevronRight
              v-if="collapsedGroups.has('wc:' + g)"
              class="w-3.5 h-3.5 shrink-0"
              style="color: var(--text-muted)"
            />
            <ChevronDown v-else class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />

            <FolderOpen
              v-if="!collapsedGroups.has('wc:' + g)"
              class="w-3.5 h-3.5 shrink-0"
              style="color: var(--text-secondary); opacity: 0.7"
            />
            <Folder v-else class="w-3.5 h-3.5 shrink-0" style="color: var(--text-secondary); opacity: 0.7" />

            <input
              v-if="renamingGroup?.kind === 'wc' && renamingGroup.name === g"
              v-model="renameGroupInput"
              type="text"
              class="flex-1 min-w-0 bg-transparent border-b outline-none text-xs"
              style="border-color: var(--accent)"
              @click.stop
              @keydown.enter="submitRenameGroup"
              @keydown.esc.stop="renamingGroup = null"
              @blur="submitRenameGroup"
            />
            <span v-else class="text-[12.5px] font-medium truncate flex-1" style="color: var(--text-secondary)">
              {{ g }}
            </span>

            <span class="text-[11px] tabular-nums group-hover:hidden group-focus-within:hidden" style="color: var(--text-muted)">
              {{ wcsInGroup(g).length }}
            </span>

            <div class="flex opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto items-center gap-0.5" @click.stop>
              <button
                class="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                :title="t('addWcTip')"
                @click="store.openAddModal({ mode: 'local', group: g })"
              >
                <Plus class="w-3 h-3" style="color: var(--text-muted)" />
              </button>
              <button
                class="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                :title="t('renameGroup')"
                @click="startRenameGroup('wc', g)"
              >
                <Pencil class="w-3 h-3" style="color: var(--text-muted)" />
              </button>
              <button
                class="p-0.5 rounded hover:bg-danger/15"
                :title="t('deleteGroup')"
                @click="confirmDeleteGroup('wc', g)"
              >
                <Trash2 class="w-3 h-3 text-danger" />
              </button>
            </div>
          </div>

          <ul v-if="!collapsedGroups.has('wc:' + g)" class="pl-3 mt-0.5 space-y-0.5">
            <li
              v-if="wcsInGroup(g).length === 0"
              class="px-2 py-1 text-[11.5px]"
              style="color: var(--text-muted)"
            >
              {{ t("groupEmpty") }}
            </li>
            <li
              v-for="wc in wcsInGroup(g)"
              :key="wc.id"
              class="group flex items-center gap-2.5 px-2 py-1.5 rounded-lg cursor-pointer transition-all hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
              :style="
                store.activeWcId === wc.id && store.activeTab !== 'repo'
                  ? 'background: var(--bg-selected); box-shadow: inset 0 0 0 1px var(--border-accent)'
                  : ''
              "
              :class="{ 'opacity-40': dragItem?.kind === 'wc' && dragItem.id === wc.id }"
              @pointerdown="onItemPointerDown($event, 'wc', wc.id, wc.name)"
              @click="store.selectWorkingCopy(wc.id)"
              @contextmenu="openItemMenu($event, 'wc', wc.id, wc.group)"
            >
              <WorkspaceIcon :kind="wc.kind" class="size-[22px] shrink-0" />
              <div class="min-w-0 flex-1 leading-tight">
                <div class="flex items-center justify-between gap-1.5">
                  <span
                    class="text-[12.5px] truncate"
                    :class="store.activeWcId === wc.id && store.activeTab !== 'repo' ? 'font-semibold' : 'font-medium'"
                  >{{ wc.name }}</span>
                  <span class="flex group-hover:hidden group-focus-within:hidden items-center gap-1 shrink-0">
                    <span
                      v-if="wc.kind === 'git' && store.workspaceSummaries[wc.id] && (store.workspaceSummaries[wc.id].ahead > 0 || store.workspaceSummaries[wc.id].behind > 0)"
                      class="px-1 py-0.2 rounded text-[10px] font-mono-code tabular-nums"
                      style="background: var(--bg-subtle); color: var(--text-secondary)"
                    >
                      <template v-if="store.workspaceSummaries[wc.id].ahead > 0">↑{{ store.workspaceSummaries[wc.id].ahead }}</template>
                      <template v-if="store.workspaceSummaries[wc.id].behind > 0">↓{{ store.workspaceSummaries[wc.id].behind }}</template>
                    </span>
                    <span
                      v-if="(store.workspaceSummaries[wc.id]?.conflicted ?? (store.activeWcId === wc.id ? store.conflictCount : 0)) > 0"
                      class="px-1.5 py-0.2 rounded-full text-[10px] font-semibold bg-danger/20 text-danger tabular-nums"
                    >
                      {{ store.workspaceSummaries[wc.id]?.conflicted ?? store.conflictCount }}!
                    </span>
                    <span
                      v-else-if="(store.workspaceSummaries[wc.id]?.changed ?? (store.activeWcId === wc.id ? store.changedCount : 0)) > 0"
                      class="px-1.5 py-0.2 rounded-full text-[10px] font-semibold bg-warning/20 text-warning tabular-nums"
                    >
                      {{ store.workspaceSummaries[wc.id]?.changed ?? store.changedCount }}
                    </span>
                  </span>
                </div>
                <div class="flex items-center gap-1.5 text-[11px] truncate mt-0.5" style="color: var(--text-muted)">
                  <span class="truncate" :title="wc.path">{{ wc.kind === "git" ? wc.path : "r" + wc.revision + " · " + shortBranch(wc.url) }}</span>
                </div>
              </div>
              <div class="flex opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto items-center gap-0.5 shrink-0">
                <button
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  :title="t('openInEditor')"
                  @click.stop="store.openInEditor(wc.path)"
                >
                  <ExternalLink class="w-3.5 h-3.5" style="color: var(--text-secondary)" />
                </button>
                <button
                  class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  :title="t('revealInFinder')"
                  @click.stop="revealPath(wc.path)"
                >
                  <FolderOpen class="w-3.5 h-3.5" style="color: var(--text-secondary)" />
                </button>
                <button
                  class="p-1 rounded hover:bg-danger/15"
                  :title="t('removeFromApp')"
                  @click.stop="confirmRemoveWc(wc.id, wc.name)"
                >
                  <Trash2 class="w-3.5 h-3.5 text-danger" />
                </button>
              </div>
            </li>
          </ul>
        </div>

        <div
          v-if="dragItem?.kind === 'wc'"
          class="mx-1 my-1 px-2 py-1.5 rounded-lg border border-dashed text-[11px] text-center transition-colors"
          :style="
            dragOverTarget === 'wc:__ungrouped__'
              ? 'border-color: var(--accent); background: var(--bg-selected); color: var(--accent)'
              : 'border-color: var(--border); color: var(--text-muted)'
          "
          data-drop-kind="wc"
          data-drop-group="__ungrouped__"
        >
          {{ t("dropToUngrouped") }}
        </div>

        <!-- Ungrouped Working Copies -->
        <ul class="space-y-0.5" data-drop-kind="wc" data-drop-group="__ungrouped__">
          <li
            v-for="wc in ungroupedWcs"
            :key="wc.id"
            class="group flex items-center gap-2.5 px-2 py-1.5 rounded-lg cursor-pointer transition-all hover:bg-black/[0.04] dark:hover:bg-white/[0.05]"
            :style="
              store.activeWcId === wc.id && store.activeTab !== 'repo'
                ? 'background: var(--bg-selected); box-shadow: inset 0 0 0 1px var(--border-accent)'
                : ''
            "
            :class="{ 'opacity-40': dragItem?.kind === 'wc' && dragItem.id === wc.id }"
            @pointerdown="onItemPointerDown($event, 'wc', wc.id, wc.name)"
            @click="store.selectWorkingCopy(wc.id)"
            @contextmenu="openItemMenu($event, 'wc', wc.id, wc.group)"
          >
            <WorkspaceIcon :kind="wc.kind" class="size-[22px] shrink-0" />
            <div class="min-w-0 flex-1 leading-tight">
              <div class="flex items-center justify-between gap-1.5">
                <span
                  class="text-[12.5px] truncate"
                  :class="store.activeWcId === wc.id && store.activeTab !== 'repo' ? 'font-semibold' : 'font-medium'"
                >{{ wc.name }}</span>
                <span class="flex group-hover:hidden group-focus-within:hidden items-center gap-1 shrink-0">
                  <span
                    v-if="wc.kind === 'git' && store.workspaceSummaries[wc.id] && (store.workspaceSummaries[wc.id].ahead > 0 || store.workspaceSummaries[wc.id].behind > 0)"
                    class="px-1 py-0.2 rounded text-[10px] font-mono-code tabular-nums"
                    style="background: var(--bg-subtle); color: var(--text-secondary)"
                  >
                    <template v-if="store.workspaceSummaries[wc.id].ahead > 0">↑{{ store.workspaceSummaries[wc.id].ahead }}</template>
                    <template v-if="store.workspaceSummaries[wc.id].behind > 0">↓{{ store.workspaceSummaries[wc.id].behind }}</template>
                  </span>
                  <span
                    v-if="(store.workspaceSummaries[wc.id]?.conflicted ?? (store.activeWcId === wc.id ? store.conflictCount : 0)) > 0"
                    class="px-1.5 py-0.2 rounded-full text-[10px] font-semibold bg-danger/20 text-danger tabular-nums"
                  >
                    {{ store.workspaceSummaries[wc.id]?.conflicted ?? store.conflictCount }}!
                  </span>
                  <span
                    v-else-if="(store.workspaceSummaries[wc.id]?.changed ?? (store.activeWcId === wc.id ? store.changedCount : 0)) > 0"
                    class="px-1.5 py-0.2 rounded-full text-[10px] font-semibold bg-warning/20 text-warning tabular-nums"
                  >
                    {{ store.workspaceSummaries[wc.id]?.changed ?? store.changedCount }}
                  </span>
                </span>
              </div>
              <div class="flex items-center gap-1.5 text-[11px] truncate mt-0.5" style="color: var(--text-muted)">
                <span class="truncate" :title="wc.path">{{ wc.kind === "git" ? wc.path : "r" + wc.revision + " · " + shortBranch(wc.url) }}</span>
              </div>
            </div>

            <div class="flex opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto items-center gap-0.5 shrink-0">
              <button
                class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                :title="t('openInEditor')"
                @click.stop="store.openInEditor(wc.path)"
              >
                <ExternalLink class="w-3.5 h-3.5" style="color: var(--text-secondary)" />
              </button>
              <button
                class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                :title="t('revealInFinder')"
                @click.stop="revealPath(wc.path)"
              >
                <FolderOpen class="w-3.5 h-3.5" style="color: var(--text-secondary)" />
              </button>
              <button
                class="p-1 rounded hover:bg-danger/15"
                :title="t('removeFromApp')"
                @click.stop="confirmRemoveWc(wc.id, wc.name)"
              >
                <Trash2 class="w-3.5 h-3.5 text-danger" />
              </button>
            </div>
          </li>
        </ul>
      </section>

      <!-- Repositories Section -->
      <section v-if="!store.isGit || store.config.repositories.length > 0 || repoGroups.length > 0">
        <div class="flex items-center justify-between px-2 mb-1.5">
          <span
            class="text-[12.5px] font-semibold tracking-wide flex items-center gap-1.5"
            style="color: var(--text-secondary)"
          >
            <Server class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
            <span>{{ t("repositories") }}</span>
          </span>
          <div class="flex items-center gap-0.5">
            <button
              class="p-1 rounded hover:bg-black/8 dark:hover:bg-white/10"
              :title="t('newGroup')"
              @click="startCreateGroup('repo')"
            >
              <FolderPlus class="w-3.5 h-3.5" style="color: var(--text-muted)" />
            </button>
            <button
              class="p-1 rounded hover:bg-black/8 dark:hover:bg-white/10"
              :title="t('addRepoTip')"
              @click="store.openAddModal({ mode: 'repo' })"
            >
              <Plus class="w-3.5 h-3.5" style="color: var(--text-muted)" />
            </button>
          </div>
        </div>

        <!-- Inline New Group Input (Repositories) -->
        <div
          v-if="creatingGroupIn === 'repo'"
          class="mx-1 mb-2 p-1.5 rounded-lg border flex items-center gap-1.5"
          style="background: var(--bg-surface); border-color: var(--border)"
          @click.stop
        >
          <input
            ref="newGroupInputRef"
            v-model="newGroupName"
            type="text"
            :placeholder="t('newGroupPlaceholder')"
            class="flex-1 min-w-0 bg-transparent outline-none text-xs px-1"
            @keydown.enter="submitNewGroup"
            @keydown.esc.stop="creatingGroupIn = null"
            @blur="onNewGroupBlur"
          />
          <button
            class="px-2 py-0.5 rounded text-[11px] font-medium text-white shrink-0"
            style="background: var(--accent)"
            @mousedown.prevent
            @click="submitNewGroup"
          >
            {{ t("save") }}
          </button>
        </div>

        <div
          v-if="store.config.repositories.length === 0 && repoGroups.length === 0"
          class="px-2 py-1 text-[12px]"
          style="color: var(--text-muted)"
        >
          {{ t("noRepositories") }}
        </div>

        <!-- Repository Groups -->
        <div
          v-for="g in repoGroups"
          :key="'repo-g-' + g"
          class="mb-1 rounded-lg transition-colors"
          :style="dragOverTarget === 'repo:' + g ? 'outline: 1.5px dashed var(--accent); background: var(--bg-selected)' : ''"
          data-drop-kind="repo"
          :data-drop-group="g"
        >
          <div
            class="group flex items-center gap-1.5 px-2 py-1 rounded-md cursor-pointer hover:bg-black/5 dark:hover:bg-white/5"
            :style="dragOverTarget === 'repo:' + g ? 'background: var(--bg-selected)' : ''"
            @click="toggleGroup('repo:' + g)"
          >
            <ChevronRight
              v-if="collapsedGroups.has('repo:' + g)"
              class="w-3.5 h-3.5 shrink-0"
              style="color: var(--text-muted)"
            />
            <ChevronDown v-else class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />

            <FolderOpen
              v-if="!collapsedGroups.has('repo:' + g)"
              class="w-3.5 h-3.5 shrink-0"
              style="color: var(--text-secondary); opacity: 0.7"
            />
            <Folder v-else class="w-3.5 h-3.5 shrink-0" style="color: var(--text-secondary); opacity: 0.7" />

            <input
              v-if="renamingGroup?.kind === 'repo' && renamingGroup.name === g"
              v-model="renameGroupInput"
              type="text"
              class="flex-1 min-w-0 bg-transparent border-b outline-none text-xs"
              style="border-color: var(--accent)"
              @click.stop
              @keydown.enter="submitRenameGroup"
              @keydown.esc.stop="renamingGroup = null"
              @blur="submitRenameGroup"
            />
            <span v-else class="text-[12.5px] font-medium truncate flex-1" style="color: var(--text-secondary)">
              {{ g }}
            </span>

            <span class="text-[11px] tabular-nums group-hover:hidden group-focus-within:hidden" style="color: var(--text-muted)">
              {{ reposInGroup(g).length }}
            </span>

            <div class="flex opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto items-center gap-0.5" @click.stop>
              <button
                class="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                :title="t('addRepoTip')"
                @click="store.openAddModal({ mode: 'repo', group: g })"
              >
                <Plus class="w-3 h-3" style="color: var(--text-muted)" />
              </button>
              <button
                class="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                :title="t('renameGroup')"
                @click="startRenameGroup('repo', g)"
              >
                <Pencil class="w-3 h-3" style="color: var(--text-muted)" />
              </button>
              <button
                class="p-0.5 rounded hover:bg-danger/15"
                :title="t('deleteGroup')"
                @click="confirmDeleteGroup('repo', g)"
              >
                <Trash2 class="w-3 h-3 text-danger" />
              </button>
            </div>
          </div>

          <ul v-if="!collapsedGroups.has('repo:' + g)" class="pl-3 mt-0.5 space-y-0.5">
            <li
              v-if="reposInGroup(g).length === 0"
              class="px-2 py-1 text-[11.5px]"
              style="color: var(--text-muted)"
            >
              {{ t("groupEmpty") }}
            </li>
            <li
              v-for="repo in reposInGroup(g)"
              :key="repo.id"
              class="group flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer transition-colors"
              :class="{ 'opacity-40': dragItem?.kind === 'repo' && dragItem.id === repo.id }"
              :style="
                store.activeRepoId === repo.id && store.activeTab === 'repo'
                  ? 'background: var(--bg-selected)'
                  : ''
              "
              @pointerdown="onItemPointerDown($event, 'repo', repo.id, repo.name)"
              @click="store.selectRepository(repo.id)"
              @contextmenu="openItemMenu($event, 'repo', repo.id, repo.group)"
            >
              <Globe class="w-4 h-4 shrink-0" style="color: var(--text-secondary)" />
              <div class="min-w-0 flex-1">
                <div class="text-[13px] font-medium truncate">{{ repo.name }}</div>
                <div class="text-[11px] truncate" style="color: var(--text-muted)">{{ repo.url }}</div>
              </div>
              <button
                class="flex opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto p-1 rounded hover:bg-danger/15"
                :title="t('removeBookmark')"
                @click.stop="confirmRemoveRepo(repo.id, repo.name)"
              >
                <Trash2 class="w-3.5 h-3.5 text-danger" />
              </button>
            </li>
          </ul>
        </div>

        <div
          v-if="dragItem?.kind === 'repo'"
          class="mx-1 my-1 px-2 py-1.5 rounded-lg border border-dashed text-[11px] text-center transition-colors"
          :style="
            dragOverTarget === 'repo:__ungrouped__'
              ? 'border-color: var(--accent); background: var(--bg-selected); color: var(--accent)'
              : 'border-color: var(--border); color: var(--text-muted)'
          "
          data-drop-kind="repo"
          data-drop-group="__ungrouped__"
        >
          {{ t("dropToUngrouped") }}
        </div>

        <!-- Ungrouped Repositories -->
        <ul class="space-y-0.5" data-drop-kind="repo" data-drop-group="__ungrouped__">
          <li
            v-for="repo in ungroupedRepos"
            :key="repo.id"
            class="group flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer transition-colors"
            :style="
              store.activeRepoId === repo.id && store.activeTab === 'repo'
                ? 'background: var(--bg-selected)'
                : ''
            "
            :class="{ 'opacity-40': dragItem?.kind === 'repo' && dragItem.id === repo.id }"
            @pointerdown="onItemPointerDown($event, 'repo', repo.id, repo.name)"
            @click="store.selectRepository(repo.id)"
            @contextmenu="openItemMenu($event, 'repo', repo.id, repo.group)"
          >
            <Globe class="w-4 h-4 shrink-0" style="color: var(--text-secondary)" />
            <div class="min-w-0 flex-1">
              <div class="text-[13px] font-medium truncate">{{ repo.name }}</div>
              <div class="text-[11px] truncate" style="color: var(--text-muted)">{{ repo.url }}</div>
            </div>
            <button
              class="flex opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto p-1 rounded hover:bg-danger/15"
              :title="t('removeBookmark')"
              @click.stop="confirmRemoveRepo(repo.id, repo.name)"
            >
              <Trash2 class="w-3.5 h-3.5 text-danger" />
            </button>
          </li>
        </ul>
      </section>
    </div>

    <!-- Embedded Git Branches & Stash Section (eliminates double sidebar) -->
    <div
      v-if="store.isGit"
      class="sidebar-split-y shrink-0"
      @pointerdown="startResizeWcPane"
    />
    <div
      v-if="store.isGit"
      id="sidebar-git-refs"
      class="flex-1 min-h-0 flex flex-col overflow-hidden"
    />

    <!-- Footer status -->
    <div
      class="px-3 py-2 border-t flex items-center justify-between text-[12px]"
      style="border-color: var(--border); color: var(--text-muted)"
    >
      <span class="font-medium flex items-center gap-1.5">
        <img :src="store.activeLogo" alt="Kestrel" class="w-4 h-4 rounded" />
        <span>Kestrel</span>
      </span>
      <span v-if="store.isGit" class="tabular-nums">Git {{ store.gitVersion || "" }}</span>
      <span v-else-if="store.svnVersion" class="tabular-nums">SVN {{ store.svnVersion }}</span>
    </div>

    <!-- Drag ghost -->
    <div
      v-if="dragItem && dragPos"
      class="fixed pointer-events-none z-[100] px-3 py-2 rounded-lg border shadow-xl text-xs font-medium flex items-center gap-2 max-w-[220px]"
      :style="{
        left: dragPos.x + 14 + 'px',
        top: dragPos.y + 12 + 'px',
        background: 'var(--bg-surface)',
        borderColor: 'var(--accent)',
      }"
    >
      <WorkspaceIcon v-if="dragItem.kind === 'wc'" :kind="store.config.workingCopies.find(w => w.id === dragItem?.id)?.kind" class="size-4 shrink-0" />
      <Globe v-else class="w-3.5 h-3.5 shrink-0" style="color: var(--accent)" />
      <span class="truncate">{{ dragGhostLabel }}</span>
    </div>

    <!-- Sidebar Item Context Menu (Move to Group) -->
    <div v-if="itemMenu" class="fixed inset-0 z-40" @click="itemMenu = null" @contextmenu.prevent="itemMenu = null" />
    <div
      v-if="itemMenu"
      class="fixed z-50 w-48 rounded-xl border shadow-2xl py-1.5 text-xs overflow-hidden"
      :style="{
        left: itemMenu.x + 'px',
        top: itemMenu.y + 'px',
        background: 'var(--bg-surface)',
        borderColor: 'var(--border)',
      }"
      @click.stop
    >
      <div class="ctx-label">{{ t("moveToGroup") }}</div>
      <button
        v-for="g in itemMenu.kind === 'wc' ? wcGroups : repoGroups"
        :key="g"
        class="ctx-item"
        @click="moveItemToGroup(g)"
      >
        <FolderInput class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
        <span class="truncate flex-1">{{ g }}</span>
        <Check v-if="itemMenu.currentGroup === g" class="w-3.5 h-3.5 shrink-0" style="color: var(--accent)" />
      </button>
      <div
        v-if="itemMenu.kind === 'wc' || itemMenu.currentGroup"
        class="my-1 border-t"
        style="border-color: var(--border-subtle)"
      />
      <button
        v-if="itemMenu.currentGroup"
        class="ctx-item"
        style="color: var(--text-secondary)"
        @click="moveItemToGroup(null)"
      >
        <FolderMinus class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
        <span class="truncate flex-1">{{ t("removeFromGroup") }}</span>
      </button>
      <button
        v-if="itemMenu.kind === 'wc'"
        class="ctx-item"
        style="color: var(--text-secondary)"
        @click="openItemTerminal(itemMenu.id)"
      >
        <TerminalSquare class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
        <span class="truncate flex-1">{{ t("openInTerminal") }}</span>
      </button>
      <button
        v-if="itemMenu.kind === 'wc' && store.svnCopies.some(w => w.id === itemMenu!.id)"
        class="ctx-item"
        style="color: var(--text-secondary)"
        @click="
          store.config.workingCopies.find((w) => w.id === itemMenu!.id) &&
            openRelocate(
              store.config.workingCopies.find((w) => w.id === itemMenu!.id)!.url,
              store.config.workingCopies.find((w) => w.id === itemMenu!.id)!.path
            )
        "
      >
        <FolderSync class="w-3.5 h-3.5 shrink-0" style="color: var(--text-muted)" />
        <span class="truncate flex-1">{{ t("relocateTitle") }}…</span>
      </button>
    </div>

    <!-- Relocate modal -->
    <div
      v-if="relocateModal"
      tabindex="-1"
      class="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 backdrop-blur-[1px] outline-none"
      @click.self="relocateModal = null"
      @keydown.esc.stop="relocateModal = null"
    >
      <div
        class="w-[480px] max-w-[92vw] rounded-xl border shadow-2xl overflow-hidden"
        style="background: var(--bg-surface); border-color: var(--border)"
      >
        <div class="px-4 py-3 border-b text-sm font-semibold" style="background: var(--bg-window); border-color: var(--border)">
          {{ t("relocateTitle") }}
        </div>
        <div class="p-4 space-y-3 text-xs">
          <div class="space-y-1">
            <div style="color: var(--text-secondary)">{{ t("relocateFrom") }}</div>
            <input
              ref="relocateFromRef"
              v-model="relocateModal.fromUrl"
              type="text"
              autofocus
              class="w-full px-3 py-1.5 rounded-md border font-mono-code outline-none"
              style="background: var(--bg-window); border-color: var(--border)"
            />
          </div>
          <div class="space-y-1">
            <div style="color: var(--text-secondary)">{{ t("relocateTo") }}</div>
            <input
              v-model="relocateModal.toUrl"
              type="text"
              class="w-full px-3 py-1.5 rounded-md border font-mono-code outline-none"
              style="background: var(--bg-window); border-color: var(--border)"
              @keydown.enter="submitRelocate"
            />
          </div>
        </div>
        <div class="px-4 py-2.5 border-t flex justify-end gap-2" style="background: var(--bg-window); border-color: var(--border)">
          <button class="px-3 py-1.5 rounded-md text-xs font-medium border" style="border-color: var(--border)" @click="relocateModal = null">
            {{ t("cancel") }}
          </button>
          <button class="px-3.5 py-1.5 rounded-md text-xs font-medium text-white" style="background: var(--accent)" @click="submitRelocate">
            {{ t("relocateBtn") }}
          </button>
        </div>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.ctx-label {
  padding: 4px 12px 3px;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--text-muted);
}
.ctx-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 12px;
  text-align: left;
  font-size: 12px;
  color: var(--text-primary);
  cursor: pointer;
  transition: background-color 0.1s ease;
}
.ctx-item:hover {
  background: var(--bg-hover);
}
.ctx-item:active {
  background: var(--bg-selected);
}
.sidebar-split-y {
  height: 5px;
  cursor: row-resize;
  border-top: 1px solid var(--border);
  background: transparent;
  transition: background-color 0.12s ease;
}
.sidebar-split-y:hover {
  background: var(--accent);
}
</style>
