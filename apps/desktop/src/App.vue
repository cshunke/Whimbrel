<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { Plus, Loader2, X } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import TitleBar from "@/components/TitleBar.vue";
import Sidebar from "@/components/Sidebar.vue";
import GitWorkspaceView from "@/components/GitWorkspaceView.vue";
import WorkingCopyView from "@/components/WorkingCopyView.vue";
import LogView from "@/components/LogView.vue";
import BlameView from "@/components/BlameView.vue";
import RepoBrowserView from "@/components/RepoBrowserView.vue";
import CommitModal from "@/components/CommitModal.vue";
import AddWorkspaceModal from "@/components/AddWorkspaceModal.vue";
import BranchMergeModal from "@/components/BranchMergeModal.vue";
import AuthModal from "@/components/AuthModal.vue";
import SettingsModal from "@/components/SettingsModal.vue";
import AppUpdateModal from "@/components/AppUpdateModal.vue";
import ConfirmModal from "@/components/ConfirmModal.vue";
import PropertiesModal from "@/components/PropertiesModal.vue";
import AiResultModal from "@/components/AiResultModal.vue";
import ShelvesModal from "@/components/ShelvesModal.vue";
import HealthModal from "@/components/HealthModal.vue";
import RevisionGraphModal from "@/components/RevisionGraphModal.vue";
import CommandPalette from "@/components/CommandPalette.vue";
import AiAssistantPanel from "@/components/AiAssistantPanel.vue";
import { useAssistantStore } from "@/stores/assistant";
import { useAppUpdateStore } from "@/stores/appUpdate";
import TranscriptDrawer from "@/components/TranscriptDrawer.vue";
import type { TaskProgressEvent } from "@/types/svn";

const store = useWorkspaceStore();
const assistant = useAssistantStore();
const appUpdateStore = useAppUpdateStore();
const { t } = useI18n();

function localizedTaskLabel(label: string): string {
  const map: Record<string, string> = {
    Update: t("taskUpdate"),
    Checkout: t("taskCheckout"),
    Commit: t("taskCommit"),
    Merge: t("taskMerge"),
  };
  return map[label] ?? label;
}
let unlistenWc: UnlistenFn | null = null;
let unlistenTask: UnlistenFn | null = null;

const sidebarWidth = ref<number>(Number(localStorage.getItem("kestrel.sidebarWidth")) || 244);
const isResizingSidebar = ref(false);
let stopSidebarResize: (() => void) | null = null;
function startResizeSidebar(e: PointerEvent) {
  stopSidebarResize?.();
  isResizingSidebar.value = true;
  const startX = e.clientX;
  const startW = sidebarWidth.value;
  const onMove = (ev: PointerEvent) => {
    sidebarWidth.value = Math.min(380, Math.max(180, startW + (ev.clientX - startX)));
  };
  const cleanup = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
    stopSidebarResize = null;
  };
  const onUp = () => {
    isResizingSidebar.value = false;
    localStorage.setItem("kestrel.sidebarWidth", String(sidebarWidth.value));
    cleanup();
  };
  stopSidebarResize = cleanup;
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
}

function closeTopModal(): boolean {
  if (store.showCommandPalette) {
    store.showCommandPalette = false;
    return true;
  }
  if (appUpdateStore.modalOpen) {
    if (appUpdateStore.modalDismissable) appUpdateStore.closeModal();
    return true;
  }
  if (store.aiResultModal) {
    store.closeAiResult();
    return true;
  }
  if (store.confirmDialog) {
    const dlg = store.confirmDialog;
    store.confirmDialog = null;
    if (dlg.onCancel) void dlg.onCancel();
    return true;
  }
  if (store.gitConflictFile) {
    store.requestCloseGitConflict();
    return true;
  }
  if (store.showSettingsModal) {
    store.showSettingsModal = false;
    return true;
  }
  if (store.closeLocalModal()) return true;
  if (store.gitIntegrateMode) {
    store.gitIntegrateMode = null;
    return true;
  }
  if (store.showGitCommitModal) {
    if (store.gitCommitInProgress) return true;
    store.showGitCommitModal = false;
    return true;
  }
  if (store.showCommitModal) {
    store.showCommitModal = false;
    return true;
  }
  if (store.showAddModal) {
    if (store.gitCloning || store.busyAction) return true;
    store.showAddModal = false;
    return true;
  }
  if (store.showBranchModal) {
    store.showBranchModal = false;
    return true;
  }
  if (store.authPrompt) {
    store.authPrompt = null;
    return true;
  }
  if (store.propsModal) {
    store.closeProps();
    return true;
  }
  if (store.showShelvesModal) {
    store.showShelvesModal = false;
    return true;
  }
  if (store.showHealthModal) {
    store.showHealthModal = false;
    return true;
  }
  if (store.showRevisionGraph) {
    store.showRevisionGraph = false;
    return true;
  }
  return false;
}

function hasOpenRekaLayer(): boolean {
  return Boolean(
    document.querySelector(
      '[data-reka-popper-content-wrapper], [role="listbox"][data-state="open"], [role="menu"][data-state="open"]'
    )
  );
}

function onGlobalKeyDown(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  // Let reka-ui's DismissableLayer close its own popover/select before closing a modal.
  if (hasOpenRekaLayer()) return;
  if (closeTopModal()) {
    e.preventDefault();
    e.stopPropagation();
  }
}

function onKeyDown(e: KeyboardEvent) {
  if (!e.metaKey && !e.ctrlKey) return;
  if (store.gitConflictFile) {
    if (["r", "k", ","].includes(e.key.toLowerCase())) e.preventDefault();
    return;
  }
  if (store.anyModalOpen && e.key !== ",") return;
  if (e.key === "\\") {
    e.preventDefault();
    store.toggleSidebar();
  } else if (e.key === ",") {
    e.preventDefault();
    store.showSettingsModal = !store.showSettingsModal;
  } else if (e.key.toLowerCase() === "r") {
    e.preventDefault();
    if (store.activeTab === "log") store.loadLog();
    else if (store.activeTab === "repo" && store.repoBrowseUrl) store.browseRepo(store.repoBrowseUrl);
    else store.refreshStatus();
  } else if (e.key.toLowerCase() === "a" && e.shiftKey) {
    e.preventDefault();
    assistant.togglePanel();
  } else if (e.key.toLowerCase() === "k" && !e.shiftKey) {
    e.preventDefault();
    store.showCommandPalette = !store.showCommandPalette;
  } else if (e.key.toLowerCase() === "k" && e.shiftKey && store.activeWc) {
    e.preventDefault();
    if (store.isGit) {
      store.showGitCommitModal = true;
    } else {
      if (store.checkedPaths.size === 0) store.checkAllVisible();
      store.showCommitModal = true;
    }
  } else if (e.key.toLowerCase() === "u" && store.activeWc && !store.isGit) {
    e.preventDefault();
    store.updateWc();
  }
}

function onGlobalContextMenu(e: MouseEvent) {
  const el = e.target as HTMLElement | null;
  if (!el) return;
  if (el.closest("input, textarea, select, [contenteditable], .select-text")) return;
  if (window.getSelection()?.toString()) return;
  e.preventDefault();
}

const colorScheme = window.matchMedia("(prefers-color-scheme: dark)");
function onColorSchemeChange() {
  store.refreshAppearance();
}

onMounted(async () => {
  colorScheme.addEventListener("change", onColorSchemeChange);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keydown", onGlobalKeyDown);
  window.addEventListener("contextmenu", onGlobalContextMenu);
  await store.init();
  try {
    unlistenWc = await listen<string>("wc-changed", ({ payload }) => {
      if (!store.config.settings.autoWatch || store.activeWc?.path !== payload || store.gitConflictFile) return;
      if (store.activeTab === "changes" && !store.statusLoading && !store.busyAction) {
        store.refreshStatus();
      }
    });
    unlistenTask = await listen<TaskProgressEvent>("task-progress", (e) => {
      store.applyTaskEvent(e.payload);
    });
  } catch {
    // Running outside Tauri webview (browser dev preview)
  }
});

onUnmounted(() => {
  stopSidebarResize?.();
  isResizingSidebar.value = false;
  colorScheme.removeEventListener("change", onColorSchemeChange);
  window.removeEventListener("keydown", onKeyDown);
  window.removeEventListener("keydown", onGlobalKeyDown);
  window.removeEventListener("contextmenu", onGlobalContextMenu);
  if (unlistenWc) unlistenWc();
  if (unlistenTask) unlistenTask();
});
</script>

<template>
  <div class="h-screen w-screen flex overflow-hidden">
    <div
      class="sidebar-shell shrink-0 h-full overflow-hidden"
      :class="{ 'sidebar-animated': !isResizingSidebar }"
      :style="{ width: store.sidebarCollapsed ? '0px' : sidebarWidth + 'px' }"
    >
      <div
        class="sidebar-inner h-full"
        :class="{ 'sidebar-animated': !isResizingSidebar }"
        :style="{
          width: sidebarWidth + 'px',
          opacity: store.sidebarCollapsed ? 0 : 1,
        }"
      >
        <Sidebar :width="sidebarWidth" :inert="store.sidebarCollapsed || !!store.gitConflictFile" />
      </div>
    </div>
    <div
      class="resizer-x"
      :class="{ 'pointer-events-none !w-0 !m-0 opacity-0': store.sidebarCollapsed }"
      @pointerdown="startResizeSidebar"
    />

    <div class="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
      <TitleBar :inert="!!store.gitConflictFile" />

      <main class="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        <div class="flex-1 min-h-0 flex overflow-hidden">
        <div class="flex-1 min-w-0 min-h-0 overflow-hidden">
          <!-- Empty State -->
          <div
            v-if="!store.activeWc && !store.activeRepo && store.activeTab !== 'repo'"
            class="h-full flex flex-col items-center justify-center gap-4 p-8 text-center"
            style="background: var(--bg-surface)"
          >
            <img :src="store.activeLogo" alt="Kestrel" class="w-[84px] h-[84px] drop-shadow-sm" />
            <div class="text-[22px] font-semibold tracking-tight">{{ t("welcomeTitle") }}</div>
            <p class="text-[14px] leading-relaxed max-w-md" style="color: var(--text-secondary)">
              {{ t("welcomeDesc") }}
            </p>
            <button
              class="mt-1 px-5 py-2.5 rounded-lg text-[14px] font-medium text-white flex items-center gap-2 shadow-sm hover:opacity-95 transition-opacity"
              style="background: var(--accent)"
              @click="store.openAddModal()"
            >
              <Plus class="w-4 h-4" /> {{ t("welcomeCta") }}
            </button>
          </div>

          <GitWorkspaceView v-else-if="store.isGit" :key="store.activeWc!.id" />
          <WorkingCopyView v-else-if="store.activeTab === 'changes'" :key="'changes-' + (store.activeWcId ?? '') + '-' + (store.activeRepoId ?? '')" />
          <LogView v-else-if="store.activeTab === 'log'" :key="'log-' + (store.activeWcId ?? '') + '-' + (store.activeRepoId ?? '')" />
          <BlameView v-else-if="store.activeTab === 'blame'" :key="'blame-' + (store.activeWcId ?? '')" />
          <RepoBrowserView v-else />
        </div>
          <AiAssistantPanel />
        </div>

        <TranscriptDrawer />
      </main>
    </div>

    <!-- Modals -->
    <CommitModal />
    <AddWorkspaceModal />
    <BranchMergeModal />
    <AuthModal />
    <SettingsModal />
    <AppUpdateModal />
    <ConfirmModal />
    <PropertiesModal />
    <AiResultModal />
    <ShelvesModal />
    <HealthModal />
    <RevisionGraphModal />
    <CommandPalette />

    <!-- Streaming task progress -->
    <div
      v-if="store.taskProgress"
      class="fixed bottom-4 left-1/2 -translate-x-1/2 z-[75] min-w-[280px] max-w-[70vw] px-3.5 py-2 rounded-lg border shadow-xl flex items-center gap-2.5 text-xs"
      style="background: var(--bg-surface); border-color: var(--border)"
    >
      <Loader2
        v-if="!store.taskProgress.done"
        class="w-3.5 h-3.5 animate-spin shrink-0"
        style="color: var(--accent)"
      />
      <span v-else class="w-3.5 h-3.5 shrink-0 text-center" :class="store.taskProgress.ok ? 'text-success' : 'text-danger'">●</span>
      <div class="min-w-0 flex-1">
        <div class="font-medium">{{ localizedTaskLabel(store.taskProgress.label) }}</div>
        <div v-if="store.taskProgress.line" class="truncate font-mono-code text-[11px]" style="color: var(--text-muted)">
          {{ store.taskProgress.line }}
        </div>
      </div>
      <button
        v-if="!store.taskProgress.done"
        class="p-1 rounded hover:bg-danger/15 text-danger shrink-0"
        :title="t('cancel')"
        @click="store.cancelActiveTask()"
      >
        <X class="w-3.5 h-3.5" />
      </button>
    </div>

    <!-- Toast Notifications -->
    <div class="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm">
      <div
        v-for="t in store.toasts"
        :key="t.id"
        class="px-3.5 py-2.5 rounded-lg border shadow-lg text-xs font-medium"
        :style="{
          background: 'var(--bg-surface)',
          borderColor: t.kind === 'error' ? 'var(--danger)' : t.kind === 'success' ? 'var(--success)' : 'var(--border)',
          color: t.kind === 'error' ? 'var(--danger)' : 'var(--text-primary)',
        }"
      >
        {{ t.message }}
      </div>
    </div>
  </div>
</template>
