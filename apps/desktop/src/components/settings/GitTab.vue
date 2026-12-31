<script setup lang="ts">
import { onMounted, ref } from "vue";
import { open } from "@tauri-apps/plugin-dialog";
import AppSelect from "../AppSelect.vue";
import { FolderOpen } from "lucide-vue-next";
import { git } from "@/lib/git";
import { useSettingsForm } from "./useSettingsForm";
import type { AppSettings } from "@/types/svn";

const { store, t, settings, patch } = useSettingsForm();
const gitUserName = ref("");
const gitUserEmail = ref("");
const gitIdentitySaving = ref(false);
const gitIdentityLoaded = ref(false);

async function loadGitIdentity() {
  try {
    const cfg = await git.globalConfig();
    gitUserName.value = cfg.userName;
    gitUserEmail.value = cfg.userEmail;
    gitIdentityLoaded.value = true;
  } catch {
    // non-fatal
  }
}

async function saveGitIdentity() {
  gitIdentitySaving.value = true;
  try {
    const cfg = await git.setGlobalConfig(gitUserName.value, gitUserEmail.value);
    gitUserName.value = cfg.userName;
    gitUserEmail.value = cfg.userEmail;
    store.notify("success", t("gitIdentitySaved"));
  } catch (e) {
    store.handleError(e);
  } finally {
    gitIdentitySaving.value = false;
  }
}

async function pickGitBinary() {
  const selected = await open({
    directory: false,
    multiple: false,
    title: t("gitBinaryLabel"),
  });
  if (typeof selected === "string" && selected) {
    await patch({ gitBinary: selected });
  }
}

onMounted(loadGitIdentity);
</script>

<template>
  <div class="space-y-2">
    <div>
      <div class="setting-label">{{ t("gitBinaryLabel") }}</div>
      <div class="setting-desc font-mono-code">
        {{ t("gitBinaryDesc", { path: store.gitBinaryPath || "git" }) }}
        <span v-if="store.gitVersion" class="ml-1.5 opacity-80">({{ store.gitVersion }})</span>
      </div>
    </div>
    <div class="flex gap-2">
      <input
        :value="settings.gitBinary || ''"
        type="text"
        :placeholder="t('gitBinaryPlaceholder')"
        class="flex-1 px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
        style="background: var(--bg-window); border-color: var(--border)"
        @change="
          patch({ gitBinary: ($event.target as HTMLInputElement).value.trim() || null })
        "
      />
      <button
        class="px-3 py-1.5 rounded-md border text-[13px] flex items-center gap-1.5"
        style="border-color: var(--border)"
        @click="pickGitBinary"
      >
        <FolderOpen class="w-4 h-4" /> {{ t("browse") }}
      </button>
    </div>
  </div>

  <div class="setting-row">
    <div class="pr-4">
      <div class="setting-label">{{ t("gitPullModeLabel") }}</div>
      <div class="setting-desc">{{ t("gitPullModeDesc") }}</div>
    </div>
    <AppSelect
      :model-value="settings.gitPullMode || 'ff-only'"
      :options="[
        { value: 'ff-only', label: t('gitPullFfOnly') },
        { value: 'merge', label: t('gitPullMerge') },
        { value: 'rebase', label: t('gitPullRebase') },
      ]"
      @update:model-value="patch({ gitPullMode: $event as AppSettings['gitPullMode'] })"
    />
  </div>

  <div class="setting-row">
    <div class="pr-4">
      <div class="setting-label">{{ t("gitAutoPruneLabel") }}</div>
      <div class="setting-desc">{{ t("gitAutoPruneDesc") }}</div>
    </div>
    <input
      type="checkbox"
      class="w-4 h-4 shrink-0"
      style="accent-color: var(--accent)"
      :checked="Boolean(settings.gitAutoPrune)"
      @change="patch({ gitAutoPrune: ($event.target as HTMLInputElement).checked })"
    />
  </div>

  <div class="setting-row" data-guide-control="control-git-signing-settings">
    <div class="pr-4">
      <div class="setting-label">{{ t("gitSigningLabel") }}</div>
      <div class="setting-desc">{{ t("gitSigningDesc") }}</div>
    </div>
    <input
      type="checkbox"
      class="w-4 h-4 shrink-0"
      style="accent-color: var(--accent)"
      :checked="Boolean(settings.gitSignCommits)"
      @change="patch({ gitSignCommits: ($event.target as HTMLInputElement).checked })"
    />
  </div>
  <template v-if="settings.gitSignCommits">
    <div class="setting-row">
      <div class="pr-4">
        <div class="setting-label">{{ t("gitSigningFormatLabel") }}</div>
      </div>
      <AppSelect
        :model-value="settings.gitSigningFormat || 'gpg'"
        :options="[
          { value: 'gpg', label: t('gitSigningFormatGpg') },
          { value: 'ssh', label: t('gitSigningFormatSsh') },
        ]"
        @update:model-value="patch({ gitSigningFormat: $event as AppSettings['gitSigningFormat'] })"
      />
    </div>
    <div class="setting-row">
      <div class="pr-4">
        <div class="setting-label">{{ t("gitSigningKeyLabel") }}</div>
      </div>
      <input
        type="text"
        class="w-64 px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
        style="background: var(--bg-window); border-color: var(--border)"
        :value="settings.gitSigningKey || ''"
        :placeholder="t('gitSigningKeyPlaceholder')"
        @input="patch({ gitSigningKey: ($event.target as HTMLInputElement).value.trim() || null })"
      />
    </div>
  </template>

  <!-- Global Git Identity (~/.gitconfig) -->
  <div class="pt-3 border-t space-y-3" style="border-color: var(--border)">
    <div>
      <div class="setting-label">{{ t("gitIdentityTitle") }}</div>
      <div class="setting-desc">{{ t("gitIdentityDesc") }}</div>
    </div>
    <div class="grid grid-cols-2 gap-3">
      <label class="space-y-1">
        <span class="text-xs font-medium" style="color: var(--text-secondary)">
          {{ t("gitUserNameLabel") }}
        </span>
        <input
          v-model="gitUserName"
          type="text"
          :placeholder="t('gitUserNamePlaceholder')"
          class="w-full px-3 py-1.5 rounded-md border text-[13px] outline-none"
          style="background: var(--bg-window); border-color: var(--border)"
          @keydown.enter="saveGitIdentity"
        />
      </label>
      <label class="space-y-1">
        <span class="text-xs font-medium" style="color: var(--text-secondary)">
          {{ t("gitUserEmailLabel") }}
        </span>
        <input
          v-model="gitUserEmail"
          type="email"
          :placeholder="t('gitUserEmailPlaceholder')"
          class="w-full px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
          style="background: var(--bg-window); border-color: var(--border)"
          @keydown.enter="saveGitIdentity"
        />
      </label>
    </div>
    <div class="flex justify-end">
      <button
        class="px-3.5 py-1.5 rounded-md text-xs font-medium text-white disabled:opacity-45"
        style="background: var(--accent)"
        :disabled="gitIdentitySaving || !gitIdentityLoaded"
        @click="saveGitIdentity"
      >
        {{ t("save") }}
      </button>
    </div>
  </div>
</template>
