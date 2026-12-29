<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { AlertTriangle, Info } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";

const store = useWorkspaceStore();
const { t } = useI18n();
const cancelBtn = ref<HTMLButtonElement | null>(null);

watch(
  () => store.confirmDialog,
  async (dlg) => {
    if (!dlg) return;
    await nextTick();
    cancelBtn.value?.focus();
  }
);

async function confirm() {
  const dlg = store.confirmDialog;
  if (!dlg) return;
  store.confirmDialog = null;
  await dlg.onConfirm();
}

async function cancel() {
  const dlg = store.confirmDialog;
  if (!dlg) return;
  store.confirmDialog = null;
  if (dlg.onCancel) await dlg.onCancel();
}
</script>

<template>
  <div
    v-if="store.confirmDialog"
    class="fixed inset-0 z-[90] flex items-center justify-center bg-black/45 backdrop-blur-[1px]"
    @click.self="cancel"
  >
    <div
      class="w-[420px] max-w-[92vw] rounded-xl border shadow-2xl overflow-hidden"
      style="background: var(--bg-surface); border-color: var(--border)"
    >
      <div class="p-5 flex gap-3.5 items-start">
        <div
          class="w-9 h-9 rounded-full shrink-0 flex items-center justify-center"
          :class="
            store.confirmDialog.danger
              ? 'bg-danger/15 text-danger'
              : 'bg-info/15 text-info'
          "
        >
          <AlertTriangle v-if="store.confirmDialog.danger" class="w-5 h-5" />
          <Info v-else class="w-5 h-5" />
        </div>
        <div class="min-w-0 flex-1 space-y-1.5">
          <div class="text-sm font-semibold leading-snug">
            {{ store.confirmDialog.title }}
          </div>
          <p class="text-xs leading-relaxed whitespace-pre-line max-h-[50vh] overflow-y-auto" style="color: var(--text-secondary)">
            {{ store.confirmDialog.description }}
          </p>
        </div>
      </div>

      <div
        class="px-4 py-3 border-t flex items-center justify-end gap-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <button
          ref="cancelBtn"
          class="px-3 py-1.5 rounded-md text-xs font-medium border"
          style="border-color: var(--border)"
          @click="cancel"
        >
          {{ t("cancel") }}
        </button>
        <button
          class="px-3.5 py-1.5 rounded-md text-xs font-medium text-white"
          :style="{ background: store.confirmDialog.danger ? 'var(--danger)' : 'var(--accent)' }"
          @click="confirm"
        >
          {{ store.confirmDialog.confirmLabel }}
        </button>
      </div>
    </div>
  </div>
</template>
