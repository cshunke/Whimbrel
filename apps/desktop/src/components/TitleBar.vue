<script setup lang="ts">
import { computed } from "vue";
import {
  Activity,
  Archive,
  ArrowDownToLine,
  CheckCircle2,
  ChevronDown,
  FileCode2,
  FolderGit2,
  GitBranch,
  HelpCircle,
  History,
  KeyRound,
  Moon,
  PanelLeft,
  RefreshCw,
  RotateCcw,
  Settings,
  Sparkles,
  Sun,
  Terminal,
  TerminalSquare,
  Wrench,
} from "lucide-vue-next";
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "reka-ui";
import { useWorkspaceStore, type MainTab } from "@/stores/workspace";
import { useAssistantStore } from "@/stores/assistant";
import { useI18n } from "@/lib/i18n";
import { useGuideStore } from "@/stores/guide";
import GuideButton from "./GuideButton.vue";

const store = useWorkspaceStore();
const assistant = useAssistantStore();
const guide = useGuideStore();
const { t } = useI18n();

function askGuideOperation(control: string, name: string) {
  void guide.askGuide(t("guideQuestionOperation", { name }), {
    view: "toolbar",
    control,
  });
}

const gitTabs = computed(() => [
  { id: "changes" as const, label: t("gitTabChanges") },
  { id: "history" as const, label: t("gitTabHistory") },
  { id: "blame" as const, label: t("tabBlame") },
]);

const svnTabs = computed<{ id: MainTab; label: string }[]>(() => [
  { id: "changes", label: t("tabChanges") },
  { id: "log", label: t("tabLog") },
  { id: "blame", label: t("tabBlame") },
  { id: "repo", label: t("tabRepo") },
]);

const canOperateWc = computed(() => Boolean(store.activeWc) && !store.busyAction);

// Traffic-light inset only applies to the macOS overlay titlebar.
const isMac = typeof navigator !== "undefined" && /Mac/.test(navigator.userAgent);

const svnShortBranch = computed(() => {
  const url = store.activeWc?.url || "";
  if (!url) return store.activeWc?.name || "";
  const parts = url.split("/").filter(Boolean);
  if (parts.length <= 2) return url;
  return parts.slice(-2).join("/");
});

async function switchTab(id: MainTab) {
  store.activeTab = id;
  if (id === "changes" || id === "blame") {
    store.activeRepoId = null;
  }
  if (id === "log") {
    await store.loadLog();
  } else if (id === "repo") {
    const url = store.activeRepo?.url ?? store.activeWc?.url;
    if (url) await store.browseRepo(url);
  }
}

function openCommit() {
  if (store.checkedPaths.size === 0) {
    store.checkAllVisible();
  }
  store.showCommitModal = true;
}

function openAuth() {
  const repoKey = store.activeWc?.repoRoot ?? store.activeRepo?.url ?? "";
  if (!repoKey) return;
  store.authPrompt = {
    vcs: "svn",
    repoKey,
    workingCopyId: store.activeWc?.id ?? null,
    repoId: store.activeRepo?.id ?? null,
    message: t("authModalHint"),
  };
}

function confirmRevertChecked() {
  const paths = Array.from(store.checkedPaths);
  if (paths.length === 0) return;
  store.askConfirm({
    title: t("confirmTitleRevert"),
    description: t("confirmDescRevert", { n: paths.length }),
    confirmLabel: t("confirmRevert"),
    danger: true,
    onConfirm: () => store.revertFiles(paths),
  });
}

</script>

<template>
  <header
    data-tauri-drag-region
    class="titlebar-header h-12 shrink-0 flex items-center justify-between border-b pr-3 gap-2 overflow-hidden"
    :class="store.sidebarCollapsed && isMac ? 'pl-[78px]' : 'pl-2.5'"
    style="background: var(--bg-window); border-color: var(--border)"
  >
    <!-- Left Zone: Sidebar Toggle + Branch / Location Pill (Unified for Git & SVN) -->
    <div class="flex items-center gap-1.5 min-w-0 flex-1" data-tauri-drag-region>
      <button
        class="toolbar-btn !px-2"
        :style="
          !store.sidebarCollapsed
            ? 'background: var(--bg-selected); color: var(--accent)'
            : 'color: var(--text-muted)'
        "
        :title="t('toggleSidebarTip')"
        :aria-pressed="!store.sidebarCollapsed"
        @click="store.toggleSidebar()"
      >
        <PanelLeft class="w-4 h-4" />
      </button>

      <div
        v-if="store.isGit"
        id="titlebar-git-left"
        class="flex items-center gap-1.5 min-w-0 flex-1"
        data-tauri-drag-region
      />
      <template v-else>
        <DropdownMenuRoot v-if="store.activeWc">
          <DropdownMenuTrigger
            class="tb-btn tb-branch min-w-0 max-w-52"
            :disabled="!canOperateWc"
            :title="`${store.activeWc.name} · r${store.activeWc.revision} · ${store.activeWc.url}`"
          >
            <GitBranch class="w-3.5 h-3.5 shrink-0" style="color: var(--accent)" />
            <span class="truncate font-semibold">{{ svnShortBranch }}</span>
            <span class="text-[11px] font-mono-code tabular-nums shrink-0" style="color: var(--text-muted)">
              r{{ store.activeWc.revision }}
            </span>
            <ChevronDown class="w-3 h-3 shrink-0 opacity-70" />
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <DropdownMenuContent class="tb-menu p-1 rounded-xl shadow-2xl text-xs" align="start" :side-offset="6">
              <DropdownMenuLabel class="px-2.5 py-1.5 text-[11px]" style="color: var(--text-muted)">
                <div class="font-semibold truncate" style="color: var(--text-primary)">{{ store.activeWc.name }}</div>
                <div class="truncate font-mono-code mt-0.5">r{{ store.activeWc.revision }} · {{ store.activeWc.url }}</div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator class="my-1 border-t" style="border-color: var(--border-subtle)" />
              <DropdownMenuItem class="tb-menu-item" :disabled="!canOperateWc" @select="store.showBranchModal = true">
                <GitBranch class="w-3.5 h-3.5 shrink-0" />
                <span>{{ t("branchTip") }}</span>
              </DropdownMenuItem>
              <DropdownMenuItem class="tb-menu-item" :disabled="!canOperateWc" @select="store.openShelves()">
                <Archive class="w-3.5 h-3.5 shrink-0" />
                <span>{{ t("shelvesTitle") }}</span>
              </DropdownMenuItem>
              <DropdownMenuItem class="tb-menu-item" :disabled="!canOperateWc" @select="store.checkHealth()">
                <Activity class="w-3.5 h-3.5 shrink-0" />
                <span>{{ t("healthTitle") }}</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator class="my-1 border-t" style="border-color: var(--border-subtle)" />
              <DropdownMenuItem
                class="tb-menu-item"
                :disabled="!canOperateWc || store.checkedPaths.size === 0"
                @select="confirmRevertChecked"
              >
                <RotateCcw class="w-3.5 h-3.5 shrink-0" />
                <span>{{ t("revert") }} ({{ store.checkedPaths.size }})</span>
              </DropdownMenuItem>
              <DropdownMenuItem class="tb-menu-item" :disabled="!canOperateWc" @select="store.cleanupWc()">
                <Wrench class="w-3.5 h-3.5 shrink-0" />
                <span>{{ t("cleanupTip") }}</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator class="my-1 border-t" style="border-color: var(--border-subtle)" />
              <DropdownMenuItem
                class="tb-menu-item"
                @select="askGuideOperation('op-branch-merge', t('branchTip'))"
              >
                <HelpCircle class="w-3.5 h-3.5 shrink-0" />
                <span>{{ t("guideOpen") }}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenuPortal>
        </DropdownMenuRoot>
        <span
          v-else-if="store.activeRepo"
          class="truncate text-sm font-semibold px-1"
          data-tauri-drag-region
        >
          {{ store.activeRepo.name }}
        </span>
        <span
          v-if="store.busyAction"
          class="text-xs px-2 py-0.5 rounded-md font-medium shrink-0"
          style="background: var(--bg-selected); color: var(--accent)"
        >
          {{ store.busyAction }}…
        </span>
      </template>
    </div>

    <!-- Center Zone: Unified Segmented View Switcher -->
    <div
      v-if="store.isGit"
      class="flex items-center p-0.5 rounded-lg border shrink-0 gap-0.5"
      style="background: var(--bg-subtle); border-color: var(--border-subtle)"
    >
      <button
        v-for="tab in gitTabs"
        :key="tab.id"
        class="px-2.5 py-1 rounded-md text-[12.5px] font-medium transition-all flex items-center gap-1.5 whitespace-nowrap"
        :style="
          store.gitTab === tab.id
            ? 'background: var(--bg-elevated); color: var(--accent); box-shadow: var(--shadow-sm)'
            : 'color: var(--text-muted)'
        "
        @click="store.gitTab = tab.id; store.gitTabSeq++"
      >
        <FolderGit2 v-if="tab.id === 'changes'" class="w-3.5 h-3.5" />
        <History v-else-if="tab.id === 'history'" class="w-3.5 h-3.5" />
        <FileCode2 v-else class="w-3.5 h-3.5" />
        <span>{{ tab.label }}</span>
      </button>
    </div>
    <div
      v-else
      class="flex items-center p-0.5 rounded-lg border shrink-0 gap-0.5"
      style="background: var(--bg-subtle); border-color: var(--border-subtle)"
    >
      <button
        v-for="tab in svnTabs"
        :key="tab.id"
        class="px-2.5 py-1 rounded-md text-[12.5px] font-medium transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0"
        :style="
          store.activeTab === tab.id
            ? 'background: var(--bg-elevated); color: var(--accent); box-shadow: var(--shadow-sm)'
            : 'color: var(--text-muted)'
        "
        @click="switchTab(tab.id)"
      >
        <FolderGit2 v-if="tab.id === 'changes'" class="w-3.5 h-3.5" />
        <History v-else-if="tab.id === 'log'" class="w-3.5 h-3.5" />
        <FileCode2 v-else-if="tab.id === 'blame'" class="w-3.5 h-3.5" />
        <GitBranch v-else class="w-3.5 h-3.5" />
        <span>{{ tab.label }}</span>
      </button>
    </div>

    <!-- Right Zone: Unified Sync + Commit + Utility Icons (min-w-max prevents ever overlapping center tabs) -->
    <div class="flex items-center justify-end gap-1 flex-1 min-w-max" data-tauri-drag-region>
      <template v-if="store.isGit">
        <div id="titlebar-git-right" class="flex items-center gap-1 shrink-0" />
        <div class="w-px h-4 mx-0.5 shrink-0" style="background: var(--border)" />
        <button class="toolbar-btn !px-2" :title="t('openInTerminal')" @click="store.openWcInTerminal()">
          <TerminalSquare class="w-3.5 h-3.5" />
        </button>
        <button class="toolbar-btn !px-2" :title="t('refreshTip')" @click="store.refreshActiveView()">
          <RefreshCw class="w-3.5 h-3.5" />
        </button>
      </template>
      <template v-else>
        <button
          class="toolbar-btn"
          :disabled="!canOperateWc"
          :title="t('updateTip')"
          @click="store.updateWc()"
        >
          <ArrowDownToLine class="w-3.5 h-3.5" />
          <span class="tb-label">{{ t("update") }}</span>
        </button>
        <GuideButton
          compact
          :question="t('guideQuestionOperation', { name: t('update') })"
          :context="{ view: 'toolbar', control: 'op-update' }"
        />

        <button
          class="toolbar-btn toolbar-btn-primary"
          :disabled="!canOperateWc"
          :title="t('commitTip')"
          @click="openCommit"
        >
          <CheckCircle2 class="w-3.5 h-3.5" />
          <span>{{ t("commit") }}</span>
          <span
            v-if="store.changedCount > 0"
            class="px-1 rounded-full text-[10px] font-semibold bg-white/20 tabular-nums"
          >
            {{ store.changedCount }}
          </span>
        </button>
        <GuideButton
          compact
          :question="t('guideQuestionOperation', { name: t('commit') })"
          :context="{ view: 'toolbar', control: 'op-commit' }"
        />

        <div class="w-px h-4 mx-0.5 shrink-0" style="background: var(--border)" />

        <button
          class="toolbar-btn !px-2"
          :disabled="!store.activeWc"
          :title="t('openInTerminal')"
          @click="store.openWcInTerminal()"
        >
          <TerminalSquare class="w-3.5 h-3.5" />
        </button>

        <button
          class="toolbar-btn !px-2"
          :disabled="store.statusLoading"
          :title="t('refreshTip')"
          @click="store.refreshActiveView()"
        >
          <RefreshCw
            class="w-3.5 h-3.5"
            :class="{ 'animate-spin': store.statusLoading || store.logLoading || store.repoLoading }"
          />
        </button>

        <button
          class="toolbar-btn !px-2"
          :disabled="!store.activeWc && !store.activeRepo"
          :title="t('authTip')"
          @click="openAuth"
        >
          <KeyRound class="w-3.5 h-3.5" />
        </button>
      </template>

      <button
        class="toolbar-btn !px-2"
        :style="assistant.showPanel ? 'background: var(--bg-selected); color: var(--accent)' : ''"
        :title="t('aiAssistantTitle')"
        @click="assistant.togglePanel()"
      >
        <Sparkles class="w-3.5 h-3.5" />
      </button>

      <button
        class="toolbar-btn !px-2"
        :style="store.showTranscript ? 'background: var(--bg-selected); color: var(--accent)' : ''"
        :title="t('transcriptTip')"
        @click="store.showTranscript = !store.showTranscript"
      >
        <Terminal class="w-3.5 h-3.5" />
      </button>

      <button class="toolbar-btn !px-2" :title="t('themeTip')" @click="store.toggleTheme()">
        <Sun v-if="store.isDarkTheme" class="w-3.5 h-3.5" />
        <Moon v-else class="w-3.5 h-3.5" />
      </button>

      <button
        class="toolbar-btn !px-2"
        :style="store.showSettingsModal ? 'background: var(--bg-selected); color: var(--accent)' : ''"
        :title="t('settingsTip')"
        @click="store.openSettings('general')"
      >
        <Settings class="w-3.5 h-3.5" />
      </button>
    </div>
  </header>
</template>

<style scoped>
.titlebar-header {
  container-type: inline-size;
  transition: padding-left 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
@media (prefers-reduced-motion: reduce) {
  .titlebar-header {
    transition: none;
  }
}
.toolbar-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border-radius: 7px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-primary);
  background: transparent;
  border: 1px solid transparent;
  transition: background-color 0.14s ease, opacity 0.14s ease, transform 0.1s ease;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
}
.toolbar-btn:hover:not(:disabled) {
  background: var(--bg-hover);
}
.toolbar-btn:active:not(:disabled) {
  transform: scale(0.97);
}
.toolbar-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}
.toolbar-btn-primary {
  background: var(--accent);
  color: var(--accent-fg);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18), var(--shadow-sm);
}
.toolbar-btn-primary:disabled {
  background: var(--bg-subtle);
  color: var(--text-muted);
  border-color: var(--border-subtle);
  box-shadow: none;
  opacity: 1;
}
.toolbar-btn-primary:hover:not(:disabled) {
  filter: brightness(1.06);
  background: var(--accent);
}
</style>

<style>
.tb-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 8px;
  border-radius: 7px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-primary);
  background: transparent;
  border: 1px solid transparent;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  transition: background-color 0.12s ease, border-color 0.12s ease, opacity 0.12s ease;
}
.tb-label {
  display: none;
}
@container (min-width: 1080px) {
  .tb-label {
    display: inline;
  }
}
.tb-btn:hover:not(:disabled) {
  background: var(--bg-hover);
}
.tb-btn:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}
.tb-branch {
  background: var(--bg-surface);
  border-color: var(--border);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
}
.tb-branch:hover:not(:disabled) {
  background: var(--bg-surface);
  border-color: var(--accent);
}
.tb-btn-primary {
  background: var(--accent);
  color: var(--accent-fg);
}
.tb-btn-primary:hover:not(:disabled) {
  background: var(--accent);
  opacity: 0.92;
}
.tb-menu {
  z-index: 65;
  min-width: 14rem;
  max-width: 19rem;
  background: var(--bg-surface);
  border: 1px solid var(--border);
  color: var(--text-primary);
}
.tb-menu-item {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 10px;
  border-radius: 6px;
  outline: none;
  cursor: pointer;
}
.tb-menu-item[data-highlighted] {
  background: var(--bg-selected);
  color: var(--accent);
}
.tb-menu-item[data-disabled] {
  opacity: 0.45;
  cursor: default;
}
</style>
