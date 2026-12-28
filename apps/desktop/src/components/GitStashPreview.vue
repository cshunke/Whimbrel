<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "@/lib/i18n";
import { stashFiles } from "@/lib/stashFiles";
import type { DiffResult } from "@/types/svn";
import DiffViewer from "./DiffViewer.vue";

const props = defineProps<{ diff: DiffResult | null; loading: boolean }>();
const { t } = useI18n();
const index = ref(0);
const files = computed(() => stashFiles(props.diff?.unifiedDiff ?? ""));
const current = computed(() => files.value[index.value] ?? files.value[0]);
</script>

<template>
  <div class="flex flex-col min-h-0 flex-1">
    <label v-if="files.length > 1" class="flex items-center gap-2 px-3 py-2 border-b" style="border-color: var(--border-subtle)">
      {{ t('filesCount', { n: files.length }) }}
      <select v-model="index" class="min-w-0 flex-1 rounded border p-1" style="background: var(--bg-surface); border-color: var(--border)">
        <option v-for="(file, i) in files" :key="i" :value="i">{{ file.path }}</option>
      </select>
    </label>
    <pre v-if="current && !/^@@ /m.test(current.unifiedDiff)" class="p-3 overflow-auto select-text font-mono-code">{{ current.unifiedDiff }}</pre>
    <p v-else-if="!loading && !current" class="m-auto" role="status">{{ diff ? t('wcClean') : t('opFailed') }}</p>
    <div v-else class="flex-1 min-h-0">
      <DiffViewer :key="index" :diff="current ?? null" :loading="loading" />
    </div>
  </div>
</template>
