<script setup lang="ts">
import { computed } from "vue";
import { AlertTriangle, Check, Loader2, Sparkles, X } from "lucide-vue-next";
import { parseUnifiedDiff, type DiffLineKind } from "@/lib/diff";
import { buildPreviewDiff } from "@/lib/svnConflict";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";

const store = useWorkspaceStore();
const { t } = useI18n();

const preview = computed(() => store.aiMergePreview);
const diffLines = computed(() => {
  const current = preview.value;
  if (!current || current.loading || current.error) return [];
  return parseUnifiedDiff(buildPreviewDiff(current.currentText, current.merged));
});

function lineClass(kind: DiffLineKind): string {
  switch (kind) {
    case "add":
      return "preview-add";
    case "del":
      return "preview-del";
    case "hunk":
      return "preview-hunk";
    case "meta":
      return "preview-meta";
    default:
      return "";
  }
}
</script>

<template>
  <div
    v-if="preview"
    class="fixed inset-0 z-[65] flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="store.closeAiConflictMerge()"
  >
    <div
      class="w-[860px] max-w-[94vw] max-h-[86vh] rounded-xl border shadow-2xl overflow-hidden flex flex-col"
      style="background: var(--bg-surface); border-color: var(--border)"
    >
      <div
        class="px-4 py-3 border-b flex items-center justify-between gap-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <span class="text-sm font-semibold flex items-center gap-1.5 min-w-0">
          <Sparkles class="w-4 h-4 shrink-0" style="color: var(--accent)" />
          <span class="truncate">{{ t("aiMergeTitle") }}</span>
          <span class="truncate font-mono-code text-[11px] font-normal" style="color: var(--text-muted)">
            {{ preview.path }}
          </span>
        </span>
        <button
          class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
          :title="t('close')"
          @click="store.closeAiConflictMerge()"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <div class="flex-1 overflow-y-auto p-4 select-text">
        <div
          v-if="preview.loading"
          class="py-10 flex items-center justify-center gap-2 text-xs"
          style="color: var(--text-muted)"
        >
          <Loader2 class="w-4 h-4 animate-spin" />
          <span>{{ t("aiMergeLoading") }}</span>
        </div>
        <div v-else-if="preview.error" class="space-y-3">
          <div class="flex items-start gap-2 text-xs leading-relaxed text-danger whitespace-pre-wrap">
            <AlertTriangle class="w-4 h-4 mt-0.5 shrink-0" />
            <span>{{ preview.error }}</span>
          </div>
          <div class="text-[11px]" style="color: var(--text-muted)">{{ t("aiMergeErrorHint") }}</div>
          <button
            class="px-3 py-1.5 rounded-md border text-xs font-medium"
            style="border-color: var(--border); color: var(--accent)"
            @click="
              store.closeAiConflictMerge();
              store.openSettings('ai');
            "
          >
            {{ t("aiOpenSettings") }}
          </button>
        </div>
        <div v-else class="space-y-2">
          <div class="flex items-center gap-3 text-[11px]" style="color: var(--text-muted)">
            <span class="flex items-center gap-1"><span class="preview-swatch preview-del" /> {{ t("aiMergeDiffCurrent") }}</span>
            <span class="flex items-center gap-1"><span class="preview-swatch preview-add" /> {{ t("aiMergeDiffMerged") }}</span>
          </div>
          <div
            class="rounded-lg border overflow-x-auto font-mono-code text-[11px] leading-[1.55]"
            style="border-color: var(--border-subtle); background: var(--bg-window)"
          >
            <template v-if="diffLines.length === 0">
              <div class="p-3" style="color: var(--text-muted)">{{ t("noTextDiff") }}</div>
            </template>
            <div v-for="(line, i) in diffLines" :key="i" class="preview-line" :class="lineClass(line.kind)">
              <span class="preview-marker">{{ line.kind === "context" ? " " : line.kind === "add" ? "+" : line.kind === "del" ? "-" : "" }}</span>
              <span class="whitespace-pre">{{ line.text }}</span>
            </div>
          </div>
        </div>
      </div>

      <div
        class="px-4 py-2.5 border-t flex items-center justify-end gap-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <button
          class="px-3 py-1.5 rounded-md text-xs font-medium border"
          style="border-color: var(--border)"
          @click="store.closeAiConflictMerge()"
        >
          {{ t("cancel") }}
        </button>
        <button
          class="px-3 py-1.5 rounded-md text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-40"
          style="background: var(--accent)"
          :disabled="preview.loading || Boolean(preview.error) || !preview.merged"
          @click="store.confirmAiConflictMerge()"
        >
          <Check class="w-3.5 h-3.5" />
          {{ t("aiMergeApply") }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.preview-line {
  display: flex;
  padding: 0 10px;
  min-width: max-content;
  white-space: pre;
}
.preview-marker {
  width: 14px;
  flex-shrink: 0;
  user-select: none;
  opacity: 0.7;
}
.preview-add {
  background: var(--diff-add-bg);
  color: var(--text-primary);
}
.preview-del {
  background: var(--diff-del-bg);
  color: var(--text-primary);
}
.preview-hunk {
  background: var(--diff-hunk-bg);
  color: var(--text-muted);
}
.preview-meta {
  color: var(--text-muted);
}
.preview-swatch {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 2px;
}
</style>
