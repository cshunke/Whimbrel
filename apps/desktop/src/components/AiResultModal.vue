<script setup lang="ts">
import { Copy, Loader2, Sparkles, X } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";

const store = useWorkspaceStore();
const { t } = useI18n();

async function copyContent() {
  if (!store.aiResultModal?.content) return;
  try {
    await navigator.clipboard.writeText(store.aiResultModal.content);
    store.notify("info", t("aiResultCopied"));
  } catch {
    // ignore
  }
}
</script>

<template>
  <div
    v-if="store.aiResultModal"
    class="fixed inset-0 z-[65] flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="store.aiResultModal = null"
  >
    <div
      class="w-[620px] max-w-[92vw] max-h-[82vh] rounded-xl border shadow-2xl overflow-hidden flex flex-col"
      style="background: var(--bg-surface); border-color: var(--border)"
    >
      <div
        class="px-4 py-3 border-b flex items-center justify-between gap-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <span class="text-sm font-semibold flex items-center gap-1.5">
          <Sparkles class="w-4 h-4" style="color: var(--accent)" />
          {{ store.aiResultModal.title }}
        </span>
        <div class="flex items-center gap-1">
          <button
            v-if="store.aiResultModal.content"
            class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
            :title="t('aiResultCopy')"
            @click="copyContent"
          >
            <Copy class="w-4 h-4" />
          </button>
          <button
            class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
            @click="store.aiResultModal = null"
          >
            <X class="w-4 h-4" />
          </button>
        </div>
      </div>

      <div class="flex-1 overflow-y-auto p-4 select-text">
        <div
          v-if="store.aiResultModal.loading"
          class="py-10 flex items-center justify-center gap-2 text-xs"
          style="color: var(--text-muted)"
        >
          <Loader2 class="w-4 h-4 animate-spin" />
          <span>{{ t("aiWorking") }}</span>
        </div>
        <div
          v-else-if="store.aiResultModal.error"
          class="space-y-3"
        >
          <div class="text-xs leading-relaxed text-red-500 whitespace-pre-wrap">
            {{ store.aiResultModal.error }}
          </div>
          <button
            class="px-3 py-1.5 rounded-md border text-xs font-medium"
            style="border-color: var(--border); color: var(--accent)"
            @click="
              store.aiResultModal = null;
              store.openSettings('ai');
            "
          >
            {{ t("aiOpenSettings") }}
          </button>
        </div>
        <pre
          v-else
          class="text-[13px] leading-relaxed whitespace-pre-wrap break-words font-sans"
          style="color: var(--text-primary)"
        >{{ store.aiResultModal.content }}</pre>
      </div>

      <div
        class="px-4 py-2.5 border-t flex justify-end"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <button
          class="px-3 py-1.5 rounded-md text-xs font-medium border"
          style="border-color: var(--border)"
          @click="store.aiResultModal = null"
        >
          {{ t("close") }}
        </button>
      </div>
    </div>
  </div>
</template>
