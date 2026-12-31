<script setup lang="ts">
import { Download, Upload } from "lucide-vue-next";
import { open, save } from "@tauri-apps/plugin-dialog";
import { api } from "@/lib/tauri";
import { useSettingsForm } from "./useSettingsForm";

const { store, t } = useSettingsForm();

async function exportCfg() {
  try {
    const dest = await save({
      title: t("exportConfig"),
      defaultPath: "whimbrel-config.json",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (typeof dest === "string" && dest) {
      await api.exportWorkspaceConfig(dest);
      store.notify("success", t("configExported"));
    }
  } catch (e) {
    store.handleError(e);
  }
}

async function importCfg() {
  try {
    const src = await open({
      title: t("importConfig"),
      multiple: false,
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (typeof src === "string" && src) {
      store.askConfirm({
        title: t("importConfig"),
        description: t("importConfirmDesc"),
        confirmLabel: t("importConfig"),
        onConfirm: async () => {
          try {
            store.config = await api.importWorkspaceConfig(src);
            await store.reapplyImportedConfig();
            store.notify("success", t("configImported"));
          } catch (e) {
            store.handleError(e);
          }
        },
      });
    }
  } catch (e) {
    store.handleError(e);
  }
}
</script>

<template>
  <div class="space-y-3">
    <div>
      <div class="setting-label">{{ t("configTransferTitle") }}</div>
      <div class="setting-desc">{{ t("configTransferDesc") }}</div>
    </div>
    <div class="flex gap-2">
      <button
        class="px-3.5 py-1.5 rounded-md border text-[13px] font-medium flex items-center gap-1.5 hover:bg-black/5 dark:hover:bg-white/5"
        style="border-color: var(--border)"
        @click="exportCfg"
      >
        <Download class="w-4 h-4" /> {{ t("exportConfig") }}
      </button>
      <button
        class="px-3.5 py-1.5 rounded-md border text-[13px] font-medium flex items-center gap-1.5 hover:bg-black/5 dark:hover:bg-white/5"
        style="border-color: var(--border)"
        @click="importCfg"
      >
        <Upload class="w-4 h-4" /> {{ t("importConfig") }}
      </button>
    </div>
  </div>
</template>
