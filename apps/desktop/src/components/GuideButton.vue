<script setup lang="ts">
import { HelpCircle } from "lucide-vue-next";
import { useGuideStore } from "@/stores/guide";
import { useI18n } from "@/lib/i18n";
import type { GuidePromptContext } from "@/lib/guidePrompt";

const props = defineProps<{
  question?: string;
  context?: Partial<GuidePromptContext>;
  compact?: boolean;
}>();

const guide = useGuideStore();
const { t } = useI18n();

function open() {
  void guide.askGuide(props.question ?? t("guideQuestionView"), props.context ?? {});
}
</script>

<template>
  <button
    type="button"
    class="guide-trigger"
    :class="{ compact }"
    :title="t('guideOpenTip')"
    :aria-label="t('guideOpenTip')"
    @click.stop="open"
  >
    <HelpCircle class="w-3.5 h-3.5 shrink-0" />
    <span v-if="!compact">{{ t("guideOpen") }}</span>
  </button>
</template>

<style scoped>
.guide-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 7px;
  border-radius: 6px;
  border: 1px solid var(--border-subtle);
  color: var(--text-secondary);
  background: transparent;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.2;
  white-space: nowrap;
  transition: background-color 0.12s ease, color 0.12s ease;
}
.guide-trigger:hover {
  background: var(--bg-hover);
  color: var(--accent);
}
.guide-trigger.compact {
  padding: 2px 4px;
  border-color: transparent;
}
</style>
