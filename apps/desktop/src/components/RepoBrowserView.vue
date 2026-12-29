<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import {
  Folder,
  FileText,
  ArrowUp,
  Download,
  FolderPlus,
  History,
  ChevronRight,
  BookmarkPlus,
  Copy,
  Upload,
  Pencil,
  Trash2,
  FolderDown,
} from "lucide-vue-next";
import { open } from "@tauri-apps/plugin-dialog";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import {
  contextMenuOpenSource,
  isContextMenuKeyEvent,
  type ContextMenuOpenSource,
} from "@/lib/contextMenu";
import { deriveCheckoutFolderName } from "@/lib/repoUrl";
import type { RepoListEntry } from "@/types/svn";
import FileTypeIcon from "./FileTypeIcon.vue";
import ContextMenu from "./ContextMenu.vue";
import ContextMenuItem from "./ContextMenuItem.vue";
import GuideButton from "./GuideButton.vue";

const store = useWorkspaceStore();
const { t } = useI18n();

const creatingFolder = ref(false);
const newFolderName = ref("");
const newFolderInputRef = ref<HTMLInputElement | null>(null);
const renamingEntry = ref<RepoListEntry | null>(null);
const renameValue = ref("");
const renameInputRef = ref<HTMLInputElement | null>(null);
const draftUrl = ref(store.repoBrowseUrl);

watch(
  () => store.repoBrowseUrl,
  (url) => {
    draftUrl.value = url;
  }
);
watch(renamingEntry, (entry) => {
  store.setLocalModal("repo-rename", Boolean(entry), () => {
    renamingEntry.value = null;
  });
  if (entry) nextTick(() => renameInputRef.value?.focus());
});
onBeforeUnmount(() => store.setLocalModal("repo-rename", false));

function submitDraftUrl() {
  const next = draftUrl.value.trim();
  if (!next || next === store.repoBrowseUrl) {
    draftUrl.value = store.repoBrowseUrl;
    return;
  }
  void store.browseRepo(next);
}

function toggleNewFolder() {
  creatingFolder.value = !creatingFolder.value;
  newFolderName.value = "";
  if (creatingFolder.value) {
    nextTick(() => newFolderInputRef.value?.focus());
  }
}

function onNewFolderBlur() {
  if (!newFolderName.value.trim()) {
    creatingFolder.value = false;
  }
}
const ctxMenu = ref<(ContextMenuOpenSource & { entry: RepoListEntry }) | null>(null);

function parentUrl(url: string): string | null {
  const trimmed = url.replace(/\/+$/, "");
  const idx = trimmed.lastIndexOf("/");
  if (idx <= trimmed.indexOf("://") + 2) return null;
  return trimmed.slice(0, idx);
}

const breadcrumbs = computed<{ label: string; url: string }[]>(() => {
  const raw = store.repoBrowseUrl.replace(/\/+$/, "");
  if (!raw) return [];
  const root = store.activeRepo?.url?.replace(/\/+$/, "");
  if (root && raw.startsWith(root)) {
    const rest = raw.slice(root.length).split("/").filter(Boolean);
    const items: { label: string; url: string }[] = [
      { label: store.activeRepo?.name || root, url: root },
    ];
    let acc = root;
    for (const seg of rest) {
      acc += "/" + seg;
      items.push({ label: seg, url: acc });
    }
    return items;
  }
  const schemeIdx = raw.indexOf("://");
  if (schemeIdx === -1) return [{ label: raw, url: raw }];
  const prefix = raw.slice(0, schemeIdx + 3);
  const parts = raw.slice(schemeIdx + 3).split("/").filter(Boolean);
  if (parts.length === 0) return [];
  const items: { label: string; url: string }[] = [];
  let acc = prefix + parts[0];
  items.push({ label: parts[0], url: acc });
  for (let i = 1; i < parts.length; i++) {
    acc += "/" + parts[i];
    items.push({ label: parts[i], url: acc });
  }
  return items;
});

function goUp() {
  const parent = parentUrl(store.repoBrowseUrl);
  if (parent) store.browseRepo(parent);
}

async function checkoutUrl(url: string) {
  const selected = await open({
    directory: true,
    multiple: false,
    title: t("selectCheckoutDest"),
  });
  if (typeof selected === "string" && selected) {
    const folderName = deriveCheckoutFolderName(url);
    await store.checkoutRepo(url, `${selected}/${folderName}`, store.activeRepo?.username || undefined);
  }
}

async function submitNewFolder() {
  if (!store.repoBrowseUrl || !newFolderName.value.trim()) {
    creatingFolder.value = false;
    return;
  }
  await store.mkdirRemote(store.repoBrowseUrl, newFolderName.value.trim());
  newFolderName.value = "";
  creatingFolder.value = false;
}

async function importFile() {
  const file = await open({
    title: t("importFile"),
    multiple: false,
  });
  if (typeof file !== "string" || !file) return;
  const fileName = file.split(/[\\/]/).filter(Boolean).pop() || "file";
  const parent = store.repoBrowseUrl.replace(/\/+$/, "");
  await store.importRemoteFile(file, `${parent}/${fileName}`);
}

async function exportEntry(url: string) {
  const selected = await open({
    directory: true,
    multiple: false,
    title: t("exportTo"),
  });
  if (typeof selected !== "string" || !selected) return;
  const name = url.split("/").filter(Boolean).pop() || "export";
  await store.exportRemote(url, `${selected}/${name}`);
}

function startRename(entry: RepoListEntry) {
  renamingEntry.value = entry;
  renameValue.value = entry.name;
}

async function submitRename() {
  const entry = renamingEntry.value;
  const name = renameValue.value.trim();
  if (!entry || !name) {
    renamingEntry.value = null;
    return;
  }
  renamingEntry.value = null;
  await store.moveRemoteEntry(entry.url, name);
}

function confirmDeleteRemote(entry: RepoListEntry) {
  store.askConfirm({
    title: t("confirmDeleteRemoteTitle", { name: entry.name }),
    description: t("confirmDeleteRemoteDesc"),
    confirmLabel: t("confirmDelete"),
    danger: true,
    onConfirm: () => store.deleteRemoteEntry(entry.url),
  });
}

async function copyUrl(url: string) {
  try {
    await navigator.clipboard.writeText(url);
    store.notify("info", t("urlCopied"));
  } catch {
    // ignore
  }
}

async function bookmarkSubpath(entry: RepoListEntry) {
  await store.addRepository(entry.name, entry.url, store.activeRepo?.username || undefined);
}

function openCtx(e: MouseEvent | KeyboardEvent, entry: RepoListEntry) {
  if (e instanceof KeyboardEvent && !isContextMenuKeyEvent(e)) return;
  e.preventDefault();
  if (e instanceof KeyboardEvent) e.stopPropagation();
  ctxMenu.value = { ...contextMenuOpenSource(e), entry };
}

function formatSize(bytes?: number | null): string {
  if (bytes == null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
</script>

<template>
  <div
    class="flex flex-col h-full overflow-hidden"
    style="background: var(--bg-surface)"
  >
    <!-- Top URL + Actions Bar -->
    <div
      class="h-11 shrink-0 px-3 border-b flex items-center justify-between gap-2"
      style="background: var(--bg-window); border-color: var(--border)"
    >
      <div class="flex items-center gap-2 min-w-0 flex-1">
        <button
          class="p-1.5 rounded hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30"
          :disabled="!parentUrl(store.repoBrowseUrl)"
          :title="t('goUpTip')"
          @click="goUp"
        >
          <ArrowUp class="w-4 h-4" />
        </button>
        <input
          v-model="draftUrl"
          type="text"
          :placeholder="t('repoUrlPlaceholder')"
          class="flex-1 bg-transparent text-xs font-mono-code outline-none px-2.5 py-1.5 rounded-md border"
          style="border-color: var(--border); background: var(--bg-surface)"
          @keydown.enter="submitDraftUrl"
          @blur="submitDraftUrl"
        />
      </div>

      <GuideButton :context="{ view: 'svn-repo' }" />

      <div v-if="store.repoBrowseUrl" class="flex items-center gap-1.5 shrink-0">
        <button
          class="px-2.5 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1.5 hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border)"
          @click="toggleNewFolder"
        >
          <FolderPlus class="w-3.5 h-3.5" />
          <span>{{ t("newRemoteFolder") }}</span>
        </button>

        <button
          class="px-2.5 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1.5 hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border)"
          @click="importFile"
        >
          <Upload class="w-3.5 h-3.5" />
          <span>{{ t("importFile") }}</span>
        </button>

        <button
          class="px-2.5 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1.5 hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border)"
          @click="exportEntry(store.repoBrowseUrl)"
        >
          <FolderDown class="w-3.5 h-3.5" />
          <span>{{ t("exportTo") }}</span>
        </button>

        <button
          class="px-2.5 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1.5 hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border)"
          @click="store.openRemoteLog(store.repoBrowseUrl)"
        >
          <History class="w-3.5 h-3.5" />
          <span>{{ t("viewRemoteLog") }}</span>
        </button>

        <button
          class="px-3 py-1.5 rounded-md text-xs font-medium text-white flex items-center gap-1.5"
          style="background: var(--accent)"
          @click="checkoutUrl(store.repoBrowseUrl)"
        >
          <Download class="w-3.5 h-3.5" />
          <span>{{ t("checkout") }}</span>
        </button>
      </div>
    </div>

    <!-- Breadcrumb Bar -->
    <div
      v-if="breadcrumbs.length > 0"
      class="h-8 shrink-0 px-3 border-b flex items-center gap-1 text-xs overflow-x-auto"
      style="background: var(--bg-subtle); border-color: var(--border-subtle)"
    >
      <template v-for="(crumb, idx) in breadcrumbs" :key="crumb.url">
        <ChevronRight v-if="idx > 0" class="w-3.5 h-3.5 shrink-0 opacity-50" />
        <button
          class="px-1.5 py-0.5 rounded hover:bg-black/8 dark:hover:bg-white/10 truncate max-w-[200px]"
          :class="idx === breadcrumbs.length - 1 ? 'font-semibold' : ''"
          :style="idx === breadcrumbs.length - 1 ? 'color: var(--text-primary)' : 'color: var(--text-secondary)'"
          @click="store.browseRepo(crumb.url)"
        >
          {{ crumb.label }}
        </button>
      </template>
    </div>

    <!-- Inline New Remote Folder Bar -->
    <div
      v-if="creatingFolder"
      class="px-3 py-2 border-b flex items-center gap-2 text-xs"
      style="background: var(--bg-selected); border-color: var(--border)"
    >
      <FolderPlus class="w-4 h-4 shrink-0" style="color: var(--accent)" />
      <input
        ref="newFolderInputRef"
        v-model="newFolderName"
        type="text"
        :placeholder="t('newRemoteFolderPlaceholder')"
        class="flex-1 bg-transparent outline-none text-xs"
        @keydown.enter="submitNewFolder"
        @keydown.esc.stop="creatingFolder = false"
        @blur="onNewFolderBlur"
      />
      <button
        class="px-2.5 py-1 rounded text-xs font-medium text-white"
        style="background: var(--accent)"
        @mousedown.prevent
        @click="submitNewFolder"
      >
        {{ t("create") }}
      </button>
    </div>

    <div
      v-if="store.repoLoading"
      class="flex-1 flex items-center justify-center text-xs"
      style="color: var(--text-muted)"
    >
      {{ t("listingRepo") }}
    </div>

    <div
      v-else-if="store.repoEntries.length === 0"
      class="flex-1 flex flex-col items-center justify-center gap-2 text-xs"
      style="color: var(--text-muted)"
    >
      <span>{{ t("repoEmpty") }}</span>
      <GuideButton
        :question="t('guideQuestionEmpty')"
        :context="{ view: 'svn-repo', surface: 'empty-state' }"
      />
    </div>

    <div v-else class="flex-1 overflow-auto">
      <table class="w-full text-[13px] border-collapse">
        <thead>
          <tr
            class="text-left text-xs border-b"
            style="background: var(--bg-subtle); border-color: var(--border); color: var(--text-muted)"
          >
            <th class="px-3 py-2 font-medium">{{ t("colName") }}</th>
            <th class="px-3 py-2 font-medium w-24">{{ t("colRevision") }}</th>
            <th class="px-3 py-2 font-medium w-32">{{ t("colAuthor") }}</th>
            <th class="px-3 py-2 font-medium w-24 text-right">{{ t("colSize") }}</th>
            <th class="px-3 py-2 font-medium w-44 text-right">{{ t("colAction") }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="entry in store.repoEntries"
            :key="entry.url"
            class="group border-b hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            style="border-color: var(--border-subtle)"
            tabindex="0"
            @dblclick="entry.kind === 'dir' ? store.browseRepo(entry.url) : store.openRemoteLog(entry.url)"
            @contextmenu="openCtx($event, entry)"
            @keydown="openCtx($event, entry)"
          >
            <td class="px-3 py-2 flex items-center gap-2">
              <Folder v-if="entry.kind === 'dir'" class="w-4 h-4 text-info shrink-0" />
              <FileTypeIcon v-else :name="entry.name" :size="16" />
              <span class="font-medium">{{ entry.name }}</span>
            </td>
            <td class="px-3 py-2 font-mono-code text-xs tabular-nums" style="color: var(--accent)">
              r{{ entry.commitRev }}
            </td>
            <td class="px-3 py-2 text-xs" style="color: var(--text-secondary)">
              {{ entry.commitAuthor }}
            </td>
            <td class="px-3 py-2 text-xs text-right tabular-nums" style="color: var(--text-muted)">
              {{ entry.kind === "dir" ? "—" : formatSize(entry.size) }}
            </td>
            <td class="px-3 py-2 text-right">
              <div class="inline-flex items-center gap-2">
                <button
                  class="text-xs hover:underline"
                  style="color: var(--text-secondary)"
                  @click.stop="store.openRemoteLog(entry.url)"
                >
                  {{ t("viewRemoteLog") }}
                </button>
                <button
                  v-if="entry.kind === 'dir'"
                  class="text-xs font-medium hover:underline"
                  style="color: var(--accent)"
                  @click.stop="checkoutUrl(entry.url)"
                >
                  {{ t("checkoutThis") }}
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Rename modal -->
    <div
      v-if="renamingEntry"
      tabindex="-1"
      class="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-[1px] outline-none"
      @click.self="renamingEntry = null"
      @keydown.esc.stop="renamingEntry = null"
    >
      <div
        class="w-[380px] max-w-[92vw] rounded-xl border shadow-2xl overflow-hidden"
        style="background: var(--bg-surface); border-color: var(--border)"
      >
        <div class="px-4 py-3 border-b text-sm font-semibold" style="background: var(--bg-window); border-color: var(--border)">
          {{ t("renameRemoteTitle") }}
        </div>
        <div class="p-4">
          <input
            ref="renameInputRef"
            v-model="renameValue"
            type="text"
            autofocus
            class="w-full px-3 py-1.5 rounded-md border text-xs font-mono-code outline-none"
            style="background: var(--bg-window); border-color: var(--border)"
            @keydown.enter="submitRename"
            @keydown.esc.stop="renamingEntry = null"
          />
        </div>
        <div class="px-4 py-2.5 border-t flex justify-end gap-2" style="background: var(--bg-window); border-color: var(--border)">
          <button class="px-3 py-1.5 rounded-md text-xs font-medium border" style="border-color: var(--border)" @click="renamingEntry = null">
            {{ t("cancel") }}
          </button>
          <button class="px-3.5 py-1.5 rounded-md text-xs font-medium text-white" style="background: var(--accent)" @click="submitRename">
            {{ t("save") }}
          </button>
        </div>
      </div>
    </div>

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
          v-if="ctxMenu.entry.kind === 'dir'"
          class="font-medium"
          style="color: var(--accent)"
          @click="checkoutUrl(ctxMenu.entry.url)"
        >
          <Download class="w-3.5 h-3.5 shrink-0" /> {{ t("checkoutThis") }}
        </ContextMenuItem>
        <ContextMenuItem @click="store.openRemoteLog(ctxMenu.entry.url)">
          <History class="w-3.5 h-3.5 shrink-0" /> {{ t("viewRemoteLog") }}
        </ContextMenuItem>
        <ContextMenuItem
          v-if="ctxMenu.entry.kind === 'dir'"
          @click="bookmarkSubpath(ctxMenu.entry)"
        >
          <BookmarkPlus class="w-3.5 h-3.5 shrink-0" /> {{ t("bookmarkSubpath") }}
        </ContextMenuItem>
        <ContextMenuItem @click="copyUrl(ctxMenu.entry.url)">
          <Copy class="w-3.5 h-3.5 shrink-0" /> {{ t("copyUrl") }}
        </ContextMenuItem>
        <ContextMenuItem @click="exportEntry(ctxMenu.entry.url)">
          <FolderDown class="w-3.5 h-3.5 shrink-0" /> {{ t("exportTo") }}
        </ContextMenuItem>
        <ContextMenuItem @click="startRename(ctxMenu.entry)">
          <Pencil class="w-3.5 h-3.5 shrink-0" /> {{ t("renameRemote") }}
        </ContextMenuItem>
        <ContextMenuItem class="text-danger" @click="confirmDeleteRemote(ctxMenu.entry)">
          <Trash2 class="w-3.5 h-3.5 shrink-0" /> {{ t("svnDelete") }}
        </ContextMenuItem>
      </template>
    </ContextMenu>
  </div>
</template>
