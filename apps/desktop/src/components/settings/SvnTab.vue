<script setup lang="ts">
import { ref } from "vue";
import { open } from "@tauri-apps/plugin-dialog";
import AppSelect from "../AppSelect.vue";
import { FolderOpen } from "lucide-vue-next";
import { useSettingsForm } from "./useSettingsForm";

const { store, t, settings, patch } = useSettingsForm();
const ignorePatternInput = ref("");

const DEFAULT_GLOBAL_IGNORES = [
  ".DS_Store",
  "*.swp",
  "*~",
  "*.pyc",
  "__pycache__",
  "node_modules",
  "target",
  "dist",
  "*.xcuserdata",
];

async function addGlobalIgnore() {
  const val = ignorePatternInput.value.trim();
  if (!val) return;
  const cur = settings.value.globalIgnores || [];
  if (!cur.includes(val)) {
    await patch({ globalIgnores: [...cur, val] });
  }
  ignorePatternInput.value = "";
}

async function removeGlobalIgnore(pattern: string) {
  const cur = settings.value.globalIgnores || [];
  await patch({ globalIgnores: cur.filter((p) => p !== pattern) });
}

async function resetGlobalIgnores() {
  await patch({ globalIgnores: [...DEFAULT_GLOBAL_IGNORES] });
}

async function pickSvnBinary() {
  const selected = await open({
    directory: false,
    multiple: false,
    title: t("svnBinaryLabel"),
  });
  if (typeof selected === "string" && selected) {
    await patch({ svnBinary: selected });
  }
}
</script>

<template>
  <div class="space-y-2">
    <div>
      <div class="setting-label">{{ t("svnBinaryLabel") }}</div>
      <div class="setting-desc font-mono-code">
        {{ t("svnBinaryDesc", { path: store.svnBinaryPath || "svn" }) }}
      </div>
    </div>
    <div class="flex gap-2">
      <input
        :value="settings.svnBinary || ''"
        type="text"
        :placeholder="t('svnBinaryPlaceholder')"
        class="flex-1 px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
        style="background: var(--bg-window); border-color: var(--border)"
        @change="
          patch({ svnBinary: ($event.target as HTMLInputElement).value.trim() || null })
        "
      />
      <button
        class="px-3 py-1.5 rounded-md border text-[13px] flex items-center gap-1.5"
        style="border-color: var(--border)"
        @click="pickSvnBinary"
      >
        <FolderOpen class="w-4 h-4" /> {{ t("browse") }}
      </button>
    </div>
  </div>

  <div class="setting-row">
    <div class="setting-label">{{ t("logLimitLabel") }}</div>
    <AppSelect
      :model-value="settings.defaultLogLimit"
      :mono="true"
      :options="[
        { value: 50, label: '50' },
        { value: 100, label: '100' },
        { value: 200, label: '200' },
        { value: 500, label: '500' },
      ]"
      @update:model-value="patch({ defaultLogLimit: Number($event) })"
    />
  </div>

  <div class="space-y-1.5">
    <div class="setting-label">{{ t("httpProxyLabel") }}</div>
    <input
      :value="settings.httpProxy || ''"
      type="text"
      :placeholder="t('httpProxyPlaceholder')"
      class="w-full px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
      style="background: var(--bg-window); border-color: var(--border)"
      @change="
        patch({ httpProxy: ($event.target as HTMLInputElement).value.trim() || null })
      "
    />
  </div>

  <div class="setting-row">
    <div class="pr-4">
      <div class="setting-label">{{ t("trustCertLabel") }}</div>
      <div class="setting-desc">{{ t("trustCertDesc") }}</div>
    </div>
    <input
      type="checkbox"
      class="w-4 h-4 shrink-0"
      style="accent-color: var(--accent)"
      :checked="settings.trustServerCert"
      @change="patch({ trustServerCert: ($event.target as HTMLInputElement).checked })"
    />
  </div>

  <!-- Global Ignores (Cornerstone-style) -->
  <div class="pt-3 border-t space-y-2.5" style="border-color: var(--border)">
    <div class="flex items-center justify-between gap-2">
      <div>
        <div class="setting-label">{{ t("globalIgnoresLabel") }}</div>
        <div class="setting-desc">{{ t("globalIgnoresDesc") }}</div>
      </div>
      <button
        class="px-2.5 py-1 rounded-md border text-xs shrink-0 hover:bg-black/5 dark:hover:bg-white/5"
        style="border-color: var(--border); color: var(--text-secondary)"
        @click="resetGlobalIgnores"
      >
        {{ t("resetDefaults") }}
      </button>
    </div>

    <div class="flex gap-2">
      <input
        v-model="ignorePatternInput"
        type="text"
        :placeholder="t('globalIgnoresPlaceholder')"
        class="flex-1 px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
        style="background: var(--bg-window); border-color: var(--border)"
        @keydown.enter="addGlobalIgnore"
      />
      <button
        class="px-3 py-1.5 rounded-md text-xs font-medium text-white shrink-0"
        style="background: var(--accent)"
        @click="addGlobalIgnore"
      >
        {{ t("add") }}
      </button>
    </div>

    <div class="flex flex-wrap gap-1.5">
      <span
        v-for="pat in settings.globalIgnores || []"
        :key="pat"
        class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-xs font-mono-code"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <span>{{ pat }}</span>
        <button
          class="opacity-60 hover:opacity-100 hover:text-danger"
          @click="removeGlobalIgnore(pat)"
        >
          <X class="w-3 h-3" />
        </button>
      </span>
    </div>
  </div>
</template>
