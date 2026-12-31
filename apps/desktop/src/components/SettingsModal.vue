<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  SlidersHorizontal,
  Columns2,
  GitBranch,
  Terminal,
  KeyRound,
  Sparkles,
  Keyboard,
  HardDrive,
  Info,
  X,
} from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import type { SettingsTab } from "@/types/svn";
import GeneralTab from "./settings/GeneralTab.vue";
import DiffTab from "./settings/DiffTab.vue";
import GitTab from "./settings/GitTab.vue";
import SvnTab from "./settings/SvnTab.vue";
import AiTab from "./settings/AiTab.vue";
import AccountsTab from "./settings/AccountsTab.vue";
import ShortcutsTab from "./settings/ShortcutsTab.vue";
import BackupTab from "./settings/BackupTab.vue";
import AboutTab from "./settings/AboutTab.vue";

const store = useWorkspaceStore();
const { t } = useI18n();
const activeTab = ref<SettingsTab>("general");

const tabs = computed<{ id: SettingsTab; label: string }[]>(() => [
  { id: "general", label: t("settingsTabGeneral") },
  { id: "diff", label: t("settingsTabDiff") },
  { id: "git", label: t("settingsTabGit") },
  { id: "svn", label: t("settingsTabSvn") },
  { id: "ai", label: t("settingsTabAi") },
  { id: "accounts", label: t("settingsTabAccounts") },
  { id: "shortcuts", label: t("settingsTabShortcuts") },
  { id: "backup", label: t("settingsTabBackup") },
  { id: "about", label: t("settingsTabAbout") },
]);

watch(
  () => store.showSettingsModal,
  (isOpen) => {
    if (isOpen) activeTab.value = store.settingsTab || "general";
  }
);
</script>

<template>
  <div
    v-if="store.showSettingsModal"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="store.showSettingsModal = false"
  >
    <div
      class="w-[740px] h-[540px] max-w-[94vw] max-h-[88vh] rounded-xl border shadow-2xl overflow-hidden flex flex-col"
      style="background: var(--bg-surface); border-color: var(--border)"
      data-guide-dialog="settings"
    >
      <!-- Header -->
      <div
        class="h-12 shrink-0 px-4 border-b flex items-center justify-between"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <span class="text-[15px] font-semibold">{{ t("settingsTitle") }}</span>
        <button
          class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
          @click="store.showSettingsModal = false"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <!-- Body -->
      <div class="flex-1 flex min-h-0 overflow-hidden">
        <nav
          class="w-48 shrink-0 border-r p-2.5 space-y-1 overflow-y-auto"
          style="background: var(--bg-sidebar); border-color: var(--border)"
        >
          <button
            v-for="tab in tabs"
            :key="tab.id"
            class="w-full px-3 py-2 rounded-lg text-[13px] font-medium flex items-center gap-2.5 transition-colors"
            :style="
              activeTab === tab.id
                ? 'background: var(--bg-selected); color: var(--accent)'
                : 'color: var(--text-secondary)'
            "
            @click="activeTab = tab.id"
          >
            <SlidersHorizontal v-if="tab.id === 'general'" class="w-4 h-4" />
            <Columns2 v-else-if="tab.id === 'diff'" class="w-4 h-4" />
            <GitBranch v-else-if="tab.id === 'git'" class="w-4 h-4" />
            <Terminal v-else-if="tab.id === 'svn'" class="w-4 h-4" />
            <Sparkles v-else-if="tab.id === 'ai'" class="w-4 h-4" />
            <KeyRound v-else-if="tab.id === 'accounts'" class="w-4 h-4" />
            <Keyboard v-else-if="tab.id === 'shortcuts'" class="w-4 h-4" />
            <HardDrive v-else-if="tab.id === 'backup'" class="w-4 h-4" />
            <Info v-else class="w-4 h-4" />
            <span>{{ tab.label }}</span>
          </button>
        </nav>

        <div class="flex-1 overflow-y-auto p-6 space-y-5">
          <GeneralTab v-if="activeTab === 'general'" />
          <DiffTab v-else-if="activeTab === 'diff'" />
          <GitTab v-else-if="activeTab === 'git'" />
          <SvnTab v-else-if="activeTab === 'svn'" />
          <AiTab v-else-if="activeTab === 'ai'" />
          <AccountsTab v-else-if="activeTab === 'accounts'" />
          <ShortcutsTab v-else-if="activeTab === 'shortcuts'" />
          <BackupTab v-else-if="activeTab === 'backup'" />
          <AboutTab v-else />
        </div>
      </div>
    </div>
  </div>
</template>

<style>
.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.setting-label {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text-primary);
}
.setting-desc {
  font-size: 12px;
  color: var(--text-muted);
  margin-top: 2px;
  line-height: 1.45;
}
.setting-select {
  height: 30px;
  padding: 0 10px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg-window);
  color: var(--text-primary);
  font-size: 13px;
  outline: none;
}
</style>
