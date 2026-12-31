<script setup lang="ts">
import { Trash2 } from "lucide-vue-next";
import { useSettingsForm } from "./useSettingsForm";

const { store, t } = useSettingsForm();

function confirmDeleteAuth(params: {
  repoKey: string;
  username: string;
  workingCopyId?: string | null;
  repoId?: string | null;
}) {
  store.askConfirm({
    title: t("confirmClearCredsTitle"),
    description: t("confirmClearCredsDesc", { username: params.username }),
    confirmLabel: t("clearCredentials"),
    danger: true,
    onConfirm: () => store.deleteAuth(params),
  });
}

function editAccount(params: {
  repoKey: string;
  workingCopyId?: string | null;
  repoId?: string | null;
}) {
  store.authPrompt = {
    vcs: "svn",
    ...params,
    message: t("authModalHint"),
  };
}
</script>

<template>
  <div class="setting-desc">{{ t("accountsDesc") }}</div>

  <div
    v-if="
      store.svnCopies.length === 0 && store.config.repositories.length === 0
    "
    class="py-8 text-center text-[13px]"
    style="color: var(--text-muted)"
  >
    {{ t("noAccountsYet") }}
  </div>

  <div v-else class="space-y-2.5">
    <div
      v-for="wc in store.svnCopies"
      :key="wc.id"
      class="p-3 rounded-lg border flex items-center justify-between gap-3"
      style="background: var(--bg-window); border-color: var(--border)"
    >
      <div class="min-w-0">
        <div class="text-[13.5px] font-medium truncate">{{ wc.name }}</div>
        <div class="text-xs font-mono-code truncate" style="color: var(--text-muted)">
          {{ wc.repoRoot }}
        </div>
        <div class="text-xs mt-0.5" style="color: var(--text-secondary)">
          {{ wc.username ? `@${wc.username}` : t("accountUnset") }}
        </div>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <button
          class="px-2.5 py-1 rounded-md border text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border)"
          @click="editAccount({ repoKey: wc.repoRoot, workingCopyId: wc.id })"
        >
          {{ t("editCredentials") }}
        </button>
        <button
          v-if="wc.username"
          class="p-1.5 rounded-md hover:bg-danger/15"
          :title="t('clearCredentials')"
          @click="
            confirmDeleteAuth({
              repoKey: wc.repoRoot,
              username: wc.username!,
              workingCopyId: wc.id,
            })
          "
        >
          <Trash2 class="w-4 h-4 text-danger" />
        </button>
      </div>
    </div>

    <div
      v-for="repo in store.config.repositories"
      :key="repo.id"
      class="p-3 rounded-lg border flex items-center justify-between gap-3"
      style="background: var(--bg-window); border-color: var(--border)"
    >
      <div class="min-w-0">
        <div class="text-[13.5px] font-medium truncate">{{ repo.name }}</div>
        <div class="text-xs font-mono-code truncate" style="color: var(--text-muted)">
          {{ repo.url }}
        </div>
        <div class="text-xs mt-0.5" style="color: var(--text-secondary)">
          {{ repo.username ? `@${repo.username}` : t("accountUnset") }}
        </div>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <button
          class="px-2.5 py-1 rounded-md border text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border)"
          @click="editAccount({ repoKey: repo.url, repoId: repo.id })"
        >
          {{ t("editCredentials") }}
        </button>
        <button
          v-if="repo.username"
          class="p-1.5 rounded-md hover:bg-danger/15"
          :title="t('clearCredentials')"
          @click="
            confirmDeleteAuth({
              repoKey: repo.url,
              username: repo.username!,
              repoId: repo.id,
            })
          "
        >
          <Trash2 class="w-4 h-4 text-danger" />
        </button>
      </div>
    </div>
  </div>
</template>
