<script setup lang="ts">
import { defineAsyncComponent, onMounted, onUnmounted, ref } from "vue";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { Plus, Loader2, X, CheckCircle2, AlertCircle, Info } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import TitleBar from "@/components/TitleBar.vue";
import Sidebar from "@/components/Sidebar.vue";
import GitWorkspaceView from "@/components/GitWorkspaceView.vue";
import WorkingCopyView from "@/components/WorkingCopyView.vue";
import LogView from "@/components/LogView.vue";
import BlameView from "@/components/BlameView.vue";
import RepoBrowserView from "@/components/RepoBrowserView.vue";
import { useAssistantStore } from "@/stores/assistant";
import { useAppUpdateStore } from "@/stores/appUpdate";
import { useGuideStore } from "@/stores/guide";
import TranscriptDrawer from "@/components/TranscriptDrawer.vue";
import GuidePicker from "@/components/GuidePicker.vue";

// Code-split closed-by-default modals & AI panel so initial paint parses only the active workspace shell.
const CommitModal = defineAsyncComponent(() => import("@/components/CommitModal.vue"));
const AddWorkspaceModal = defineAsyncComponent(() => import("@/components/AddWorkspaceModal.vue"));
const BranchMergeModal = defineAsyncComponent(() => import("@/components/BranchMergeModal.vue"));
const AuthModal = defineAsyncComponent(() => import("@/components/AuthModal.vue"));
const SettingsModal = defineAsyncComponent(() => import("@/components/SettingsModal.vue"));
const AppUpdateModal = defineAsyncComponent(() => import("@/components/AppUpdateModal.vue"));
const ConfirmModal = defineAsyncComponent(() => import("@/components/ConfirmModal.vue"));
const PropertiesModal = defineAsyncComponent(() => import("@/components/PropertiesModal.vue"));
const AiResultModal = defineAsyncComponent(() => import("@/components/AiResultModal.vue"));
const GuidePanel = defineAsyncComponent(() => import("@/components/GuidePanel.vue"));
const AiMergePreviewModal = defineAsyncComponent(() => import("@/components/AiMergePreviewModal.vue"));
const ResolveConflictsModal = defineAsyncComponent(
  () => import("@/components/ResolveConflictsModal.vue")
);
const ShelvesModal = defineAsyncComponent(() => import("@/components/ShelvesModal.vue"));
const HealthModal = defineAsyncComponent(() => import("@/components/HealthModal.vue"));
const UpdateRevisionModal = defineAsyncComponent(
  () => import("@/components/UpdateRevisionModal.vue")
);
const RevisionGraphModal = defineAsyncComponent(() => import("@/components/RevisionGraphModal.vue"));
const CommandPalette = defineAsyncComponent(() => import("@/components/CommandPalette.vue"));
const AiAssistantPanel = defineAsyncComponent(() => import("@/components/AiAssistantPanel.vue"));
import type { TaskProgressEvent } from "@/types/svn";

const store = useWorkspaceStore();
const assistant = useAssistantStore();
const appUpdateStore = useAppUpdateStore();
const guide = useGuideStore();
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
let unlistenClone: UnlistenFn | null = null;

const sidebarWidth = ref<number>(Number(localStorage.getItem("whimbrel.sidebarWidth")) || 244);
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
    localStorage.setItem("whimbrel.sidebarWidth", String(sidebarWidth.value));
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
  if (store.aiMergePreview) {
    store.closeAiConflictMerge();
    return true;
  }
  if (store.showResolveConflictDialog) {
    if (store.resolveConflictResolving) return true;
    store.closeResolveConflicts();
    return true;
  }
  if (guide.panel) {
    guide.close();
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
    store.closeCommitModal();
    return true;
  }
  if (store.showAddModal) {
    if (store.gitCloning || store.busyAction) return true;
    store.showAddModal = false;
    return true;
  }
  if (store.showBranchModal) {
    store.closeBranchModal();
    return true;
  }
  if (store.showUpdateRevisionModal) {
    store.closeUpdateRevisionDialog();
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
  if (e.key === ",") {
    e.preventDefault();
    store.toggleSettings();
    return;
  }
  if (store.anyModalOpen || guide.isOpen) return;
  if (e.key === "\\") {
    e.preventDefault();
    store.toggleSidebar();
  } else if (e.key.toLowerCase() === "r") {
    e.preventDefault();
    store.refreshActiveView();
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
    unlistenClone = await listen<{ line: string }>("git-clone-progress", (e) => {
      store.applyCloneProgress(e.payload.line);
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
  if (unlistenClone) unlistenClone();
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
            class="h-full flex flex-col items-center justify-center gap-4 p-8 text-center relative overflow-hidden"
            style="background: var(--bg-surface)"
          >
            <div class="relative flex items-center justify-center mb-1">
              <img :src="store.activeLogo" alt="Whimbrel" class="w-[82px] h-[82px] drop-shadow-md relative z-10" />
            </div>
            <div class="text-[22px] font-semibold tracking-[-0.02em]">{{ t("welcomeTitle") }}</div>
            <p class="text-[13.5px] leading-relaxed max-w-md" style="color: var(--text-secondary)">
              {{ t("welcomeDesc") }}
            </p>
            <button
              class="mt-1 px-5 py-2.5 rounded-lg text-[13.5px] font-medium text-white flex items-center gap-2 transition-all hover:brightness-105 active:scale-[0.98]"
              style="background: var(--accent); box-shadow: inset 0 1px 0 rgba(255,255,255,0.18), var(--shadow-md)"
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
    <AiMergePreviewModal />
    <ResolveConflictsModal />
    <GuidePanel />
    <ShelvesModal />
    <HealthModal />
    <UpdateRevisionModal />
    <RevisionGraphModal />
    <CommandPalette />
    <GuidePicker />

    <!-- Streaming task progress -->
    <Transition name="toast">
      <div
        v-if="store.taskProgress"
        class="fixed bottom-4 left-1/2 -translate-x-1/2 z-[75] min-w-[300px] max-w-[70vw] px-3.5 py-2.5 rounded-xl border flex items-center gap-2.5 text-xs backdrop-blur-md"
        style="background: var(--bg-elevated); border-color: var(--border); box-shadow: var(--shadow-lg)"
      >
        <Loader2
          v-if="!store.taskProgress.done"
          class="w-4 h-4 animate-spin shrink-0"
          style="color: var(--accent)"
        />
        <CheckCircle2 v-else-if="store.taskProgress.ok" class="w-4 h-4 shrink-0 text-success" />
        <AlertCircle v-else class="w-4 h-4 shrink-0 text-danger" />
        <div class="min-w-0 flex-1">
          <div class="font-medium">{{ localizedTaskLabel(store.taskProgress.label) }}</div>
          <div v-if="store.taskProgress.line" class="truncate font-mono-code text-[11px]" style="color: var(--text-muted)">
            {{ store.taskProgress.line }}
          </div>
        </div>
        <button
          v-if="!store.taskProgress.done"
          class="p-1 rounded-md hover:bg-danger/15 text-danger shrink-0 transition-colors"
          :title="t('cancel')"
          @click="store.cancelActiveTask()"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>
    </Transition>

    <!-- Toast Notifications -->
    <TransitionGroup
      name="toast"
      tag="div"
      class="fixed bottom-4 right-16 z-50 flex flex-col gap-2 max-w-sm"
    >
      <div
        v-for="toast in store.toasts"
        :key="toast.id"
        class="px-3.5 py-2.5 rounded-xl border text-xs font-medium flex items-center gap-2.5 backdrop-blur-md"
        :data-guide-surface="toast.kind === 'error' ? 'error' : null"
        :data-guide-error="toast.kind === 'error' ? toast.message : null"
        :style="{
          background: 'var(--bg-elevated)',
          borderColor: toast.kind === 'error' ? 'var(--danger)' : toast.kind === 'success' ? 'var(--success)' : 'var(--border)',
          color: toast.kind === 'error' ? 'var(--danger)' : 'var(--text-primary)',
          boxShadow: 'var(--shadow-md)',
        }"
      >
        <AlertCircle v-if="toast.kind === 'error'" class="w-4 h-4 shrink-0 text-danger" />
        <CheckCircle2 v-else-if="toast.kind === 'success'" class="w-4 h-4 shrink-0 text-success" />
        <Info v-else class="w-4 h-4 shrink-0" style="color: var(--accent)" />
        <span class="leading-snug">{{ toast.message }}</span>
      </div>
    </TransitionGroup>
  </div>
</template>
