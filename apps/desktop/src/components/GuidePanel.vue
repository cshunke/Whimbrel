<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { HelpCircle, Loader2, Send, Sparkles, X } from "lucide-vue-next";
import { renderAssistantMarkdown } from "@/lib/aiMarkdown";
import { splitAiAnswer } from "@/lib/aiAnswerDetail";
import { useGuideStore } from "@/stores/guide";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import { canRunGuideAction, guideActionLabel } from "@/lib/guideActions";

const guide = useGuideStore();
const ws = useWorkspaceStore();
const { t } = useI18n();

const detailExpanded = ref(false);
const expandedTurns = ref<Record<number, boolean>>({});
const followUp = ref("");
const followUpInput = ref<HTMLInputElement | null>(null);
const scrollEl = ref<HTMLElement | null>(null);

const answerParts = computed(() => splitAiAnswer(guide.panel?.answer ?? ""));
const renderedSummary = computed(() => renderAssistantMarkdown(answerParts.value.summary));
const renderedDetail = computed(() => renderAssistantMarkdown(answerParts.value.detail));
const canDoIt = computed(() => {
  const id = guide.panel?.actionId;
  return Boolean(id && canRunGuideAction(ws, id));
});
const actionLabel = computed(() => guideActionLabel(guide.panel?.actionId));
const renderedTurns = computed(() =>
  (guide.panel?.turns ?? []).map((turn, index) => {
    const parts = splitAiAnswer(turn.answer);
    return {
      index,
      question: turn.question,
      error: turn.error,
      summaryHtml: renderAssistantMarkdown(parts.summary),
      detailHtml: parts.detail ? renderAssistantMarkdown(parts.detail) : "",
    };
  })
);

watch(
  () => guide.panel?.question,
  (question, prevQuestion) => {
    detailExpanded.value = false;
    if (question !== prevQuestion) expandedTurns.value = {};
  }
);

watch(
  () => guide.panel,
  async () => {
    await nextTick();
    if (scrollEl.value) scrollEl.value.scrollTop = scrollEl.value.scrollHeight;
  }
);

watch(
  () => guide.isOpen,
  (open) => {
    if (open) {
      nextTick(() => followUpInput.value?.focus());
    } else {
      followUp.value = "";
      expandedTurns.value = {};
      detailExpanded.value = false;
    }
  }
);

function toggleTurnDetail(index: number) {
  expandedTurns.value = {
    ...expandedTurns.value,
    [index]: !expandedTurns.value[index],
  };
}

async function sendFollowUp() {
  const question = followUp.value.trim();
  if (!question || guide.panel?.loading) return;
  followUp.value = "";
  await guide.askFollowUp(question);
}
</script>

<template>
  <div
    v-if="guide.panel"
    class="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="guide.close()"
  >
    <div
      class="w-[560px] max-w-[92vw] max-h-[80vh] rounded-xl border shadow-2xl overflow-hidden flex flex-col"
      style="background: var(--bg-surface); border-color: var(--border)"
    >
      <div
        class="px-4 py-3 border-b flex items-center justify-between gap-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <span class="text-sm font-semibold flex items-center gap-1.5">
          <Sparkles class="w-4 h-4" style="color: var(--accent)" />
          {{ t("guideTitle") }}
        </span>
        <button
          class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
          :title="t('close')"
          @click="guide.close()"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <div ref="scrollEl" class="flex-1 overflow-y-auto p-4 select-text space-y-3">
        <div
          v-for="turn in renderedTurns"
          :key="turn.index"
          class="space-y-2 pb-3 border-b"
          style="border-color: var(--border-subtle)"
        >
          <div class="text-[11px] flex items-start gap-1.5" style="color: var(--text-muted)">
            <HelpCircle class="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span class="break-words">{{ turn.question }}</span>
          </div>
          <div v-if="turn.error" class="text-xs leading-relaxed text-danger whitespace-pre-wrap">
            {{ turn.error }}
          </div>
          <div v-else class="guide-answer text-[13px] leading-relaxed break-words font-sans" style="color: var(--text-primary)">
            <div v-html="turn.summaryHtml" />
            <div v-if="turn.detailHtml" class="mt-2">
              <button
                type="button"
                class="px-2 py-1 rounded-md border text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/5"
                style="border-color: var(--border); color: var(--accent)"
                @click="toggleTurnDetail(turn.index)"
              >
                {{ expandedTurns[turn.index] ? t("aiHideDetail") : t("aiShowDetail") }}
              </button>
              <div v-if="expandedTurns[turn.index]" class="mt-2" v-html="turn.detailHtml" />
            </div>
          </div>
        </div>

        <div v-if="guide.panel.loading" class="py-10 flex items-center justify-center gap-2 text-xs" style="color: var(--text-muted)">
          <Loader2 class="w-4 h-4 animate-spin" />
          <span>{{ t("guideThinking") }}</span>
        </div>
        <div v-else-if="guide.panel.error" class="space-y-3">
          <div class="text-xs leading-relaxed text-danger whitespace-pre-wrap">
            {{ guide.panel.error }}
          </div>
          <button
            class="px-3 py-1.5 rounded-md border text-xs font-medium"
            style="border-color: var(--border); color: var(--accent)"
            @click="
              guide.close();
              ws.openSettings('ai');
            "
          >
            {{ t("aiOpenSettings") }}
          </button>
        </div>
        <div v-else class="space-y-2">
          <div class="text-[11px] flex items-start gap-1.5" style="color: var(--text-muted)">
            <HelpCircle class="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span class="break-words">{{ guide.panel.question }}</span>
          </div>
          <div
            class="guide-answer text-[13px] leading-relaxed break-words font-sans"
            style="color: var(--text-primary)"
          >
            <div v-html="renderedSummary" />
            <div v-if="answerParts.detail" class="mt-2">
              <button
                type="button"
                class="px-2 py-1 rounded-md border text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/5"
                style="border-color: var(--border); color: var(--accent)"
                @click="detailExpanded = !detailExpanded"
              >
                {{ detailExpanded ? t("aiHideDetail") : t("aiShowDetail") }}
              </button>
              <div v-if="detailExpanded" class="mt-2" v-html="renderedDetail" />
            </div>
          </div>
        </div>
      </div>

      <div
        class="px-4 py-2.5 border-t space-y-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <form class="flex items-center gap-2" @submit.prevent="sendFollowUp">
          <input
            ref="followUpInput"
            v-model="followUp"
            type="text"
            :placeholder="t('guideFollowUpPlaceholder')"
            :disabled="guide.panel.loading"
            class="flex-1 min-w-0 px-2.5 py-1.5 rounded-md border text-xs outline-none disabled:opacity-60"
            style="background: var(--bg-surface); border-color: var(--border)"
          />
          <button
            type="submit"
            class="px-2.5 py-1.5 rounded-md text-xs font-medium text-white flex items-center gap-1 disabled:opacity-40"
            style="background: var(--accent)"
            :disabled="guide.panel.loading || !followUp.trim()"
          >
            <Send class="w-3.5 h-3.5" />
            {{ t("guideFollowUpSend") }}
          </button>
        </form>
        <div class="flex items-center justify-end gap-2">
          <button
            v-if="canDoIt"
            type="button"
            class="px-3 py-1.5 rounded-md text-xs font-medium text-white"
            style="background: var(--accent)"
            :title="t('guideActionConfirmDesc', { action: actionLabel })"
            @click="void guide.runAction()"
          >
            {{ t("guideDoItWith", { action: actionLabel }) }}
          </button>
          <button
            class="px-3 py-1.5 rounded-md text-xs font-medium border"
            style="border-color: var(--border)"
            @click="guide.close()"
          >
            {{ t("close") }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.guide-answer :deep(.ai-inline) {
  font-family: "SF Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.9em;
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--bg-subtle);
}
.guide-answer :deep(.ai-code) {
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
