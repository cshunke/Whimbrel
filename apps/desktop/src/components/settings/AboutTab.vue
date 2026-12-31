<script setup lang="ts">
import { onMounted } from "vue";
import { RefreshCw } from "lucide-vue-next";
import { useAppUpdateStore } from "@/stores/appUpdate";
import { api } from "@/lib/tauri";
import { useSettingsForm } from "./useSettingsForm";

const { store, t } = useSettingsForm();
const appUpdateStore = useAppUpdateStore();

onMounted(() => {
  void appUpdateStore.loadCurrentVersion();
});
</script>

<template>
    <div class="space-y-2.5">
      <div class="setting-label">{{ t("aboutTitle") }}</div>
      <div class="text-[13px]" style="color: var(--text-secondary)">
        {{ t("aboutVersion", { version: appUpdateStore.currentVersion || "—" }) }} · Git {{ store.gitVersion || "—" }} · SVN {{ store.svnVersion || "—" }}
      </div>
    </div>

    <div class="pt-4 border-t space-y-3" style="border-color: var(--border)">
      <div class="setting-label">{{ t("appUpdateSectionTitle") }}</div>
      <div class="flex items-center gap-3 flex-wrap">
        <button
          class="px-3.5 py-1.5 rounded-md border text-[13px] font-medium flex items-center gap-1.5 hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-50"
          style="border-color: var(--border)"
          :disabled="appUpdateStore.busy"
          @click="appUpdateStore.checkForUpdates()"
        >
          <RefreshCw class="w-4 h-4" :class="{ 'animate-spin': appUpdateStore.status === 'checking' }" />
          {{ t("appUpdateCheck") }}
        </button>
        <span
          v-if="appUpdateStore.statusText"
          class="text-[13px]"
          :class="
            appUpdateStore.statusTone === 'error'
              ? 'text-danger'
              : appUpdateStore.statusTone === 'success'
                ? 'text-success'
                : ''
          "
          :style="appUpdateStore.statusTone === 'neutral' ? 'color: var(--text-secondary)' : undefined"
        >
          {{ appUpdateStore.statusText }}
        </span>
        <button
          v-if="appUpdateStore.status === 'ready'"
          class="px-3.5 py-1.5 rounded-md text-[13px] font-medium text-white"
          style="background: var(--accent)"
          @click="appUpdateStore.restartNow()"
        >
          {{ t("appUpdateRestartNow") }}
        </button>
        <button
          v-if="appUpdateStore.status === 'install-failed' || appUpdateStore.status === 'relaunch-failed'"
          class="px-3.5 py-1.5 rounded-md text-[13px] font-medium text-white"
          style="background: var(--accent)"
          @click="appUpdateStore.retryInstall()"
        >
          {{ t("appUpdateRetry") }}
        </button>
      </div>
    </div>

    <div v-if="store.configPath" class="pt-4 border-t space-y-1.5" style="border-color: var(--border)">
      <div class="setting-desc">{{ t("configPathLabel") }}</div>
      <div class="flex items-center gap-2">
        <code
          class="flex-1 px-2.5 py-1.5 rounded border text-xs font-mono-code truncate"
          style="background: var(--bg-window); border-color: var(--border)"
        >
          {{ store.configPath }}
        </code>
        <button
          class="px-3 py-1.5 rounded-md border text-xs font-medium shrink-0 hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border)"
          @click="api.revealInFinder(store.configPath)"
        >
          {{ t("openConfigDir") }}
        </button>
      </div>
    </div>
</template>
