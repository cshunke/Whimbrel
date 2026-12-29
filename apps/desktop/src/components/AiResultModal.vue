<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { Copy, Loader2, Sparkles, X } from "lucide-vue-next";
import { linkifyRepoPaths, renderAssistantMarkdown } from "@/lib/aiMarkdown";
import { splitAiAnswer } from "@/lib/aiAnswerDetail";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import GuideButton from "./GuideButton.vue";

const store = useWorkspaceStore();
const { t } = useI18n();
const detailExpanded = ref(false);

const knownPaths = computed(() =>
  store.isGit ? store.gitChangedPaths : store.statusEntries.map((e) => e.path)
);
const answerParts = computed(() => splitAiAnswer(store.aiResultModal?.content ?? ""));
const renderedSummary = computed(() =>
  linkifyRepoPaths(renderAssistantMarkdown(answerParts.value.summary), knownPaths.value)
);
const renderedDetail = computed(() =>
  linkifyRepoPaths(renderAssistantMarkdown(answerParts.value.detail), knownPaths.value)
);

watch(
  () => store.aiResultModal?.content,
  () => {
    detailExpanded.value = false;
  }
);

function onContentClick(event: MouseEvent) {
  const target = (event.target as HTMLElement | null)?.closest<HTMLElement>("[data-jump-file]");
  const path = target?.dataset.jumpFile;
  if (!path) return;
  store.closeAiResult();
  store.jumpToChangedFile(path);
}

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
    @click.self="store.closeAiResult()"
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
            @click="store.closeAiResult()"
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
          <div class="text-xs leading-relaxed text-danger whitespace-pre-wrap">
            {{ store.aiResultModal.error }}
          </div>
          <div class="flex items-center gap-2">
            <button
              class="px-3 py-1.5 rounded-md border text-xs font-medium"
              style="border-color: var(--border); color: var(--accent)"
              @click="
                store.closeAiResult();
                store.openSettings('ai');
              "
            >
              {{ t("aiOpenSettings") }}
            </button>
            <GuideButton
              :question="t('guideQuestionError')"
              :context="{ surface: 'error', errorMessage: store.aiResultModal.error }"
            />
          </div>
        </div>
        <div
          v-else
          class="ai-result-markdown text-[13px] leading-relaxed break-words font-sans"
          style="color: var(--text-primary)"
        >
          <div @click="onContentClick" v-html="renderedSummary" />
          <div v-if="answerParts.detail" class="mt-2">
            <button
              type="button"
              class="px-2 py-1 rounded-md border text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/5"
              style="border-color: var(--border); color: var(--accent)"
              @click="detailExpanded = !detailExpanded"
            >
              {{ detailExpanded ? t("aiHideDetail") : t("aiShowDetail") }}
            </button>
            <div
              v-if="detailExpanded"
              class="mt-2"
              @click="onContentClick"
              v-html="renderedDetail"
            />
          </div>
        </div>
      </div>

      <div
        class="px-4 py-2.5 border-t flex justify-end"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <button
          class="px-3 py-1.5 rounded-md text-xs font-medium border"
          style="border-color: var(--border)"
          @click="store.closeAiResult()"
        >
          {{ t("close") }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ai-result-markdown :deep(.ai-inline) {
  font-family: "SF Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.9em;
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--bg-subtle);
}
.ai-result-markdown :deep(.ai-file-jump) {
  display: inline;
  font-family: "SF Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.9em;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--bg-selected);
  color: var(--accent);
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.ai-result-markdown :deep(.ai-file-jump:hover) {
  opacity: 0.85;
}
.ai-result-markdown :deep(.ai-code) {
  margin: 8px 0;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--bg-window);
  border: 1px solid var(--border-subtle);
  overflow-x: auto;
  font-family: "SF Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
}
</style>
