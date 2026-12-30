<script setup lang="ts">
import { ref, watch } from "vue";
import { ChevronDown, ChevronUp } from "lucide-vue-next";
import { useI18n } from "@/lib/i18n";

const props = defineProps<{
  summaryHtml: string;
  detailHtml?: string;
}>();

const { t } = useI18n();
const expanded = ref(false);

watch(
  () => [props.summaryHtml, props.detailHtml],
  () => {
    expanded.value = false;
  }
);
</script>

<template>
  <div class="ai-answer-body">
    <div v-html="summaryHtml" />
    <template v-if="detailHtml">
      <button
        type="button"
        class="ai-detail-toggle"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <ChevronUp v-if="expanded" class="w-3 h-3 shrink-0" />
        <ChevronDown v-else class="w-3 h-3 shrink-0" />
        <span>{{ expanded ? t("aiHideDetail") : t("aiShowDetail") }}</span>
      </button>
      <div v-if="expanded" class="ai-detail-body" v-html="detailHtml" />
    </template>
  </div>
</template>

<style scoped>
.ai-answer-body {
  min-width: 0;
}
.ai-detail-toggle {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  margin-top: 8px;
  padding: 2px 7px;
  border-radius: 6px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-subtle);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.4;
  transition: color 0.12s ease, border-color 0.12s ease, background-color 0.12s ease;
}
.ai-detail-toggle:hover {
  color: var(--accent);
  border-color: var(--border-accent);
  background: var(--bg-hover);
}
.ai-detail-body {
  margin-top: 8px;
  padding: 8px 10px;
  border-left: 2px solid var(--border);
  border-radius: 0 6px 6px 0;
  background: var(--bg-subtle);
  color: var(--text-secondary);
  font-size: 0.96em;
}
</style>
