<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, X } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n, type MessageKey } from "@/lib/i18n";
import {
  CONFLICT_COMPARISON_MODES,
  buildConflictDiffPreview,
  buildConflictWorkingLines,
  conflictComparisonLabelKey,
  conflictComparisonSides,
  conflictKind,
  conflictKindFromEntry,
  conflictKindLabelKey,
  conflictSideMessageKey,
  hasExtraPropertyConflict,
  normalizeConflictText,
  type ConflictComparisonMode,
} from "@/lib/svnConflict";
import {
  applyConflictBlockChoice,
  manualDraftIssue,
  parseConflictBlocks,
  type ConflictBlockChoice,
} from "@/lib/svnConflictBlocks";
import type { ConflictSide } from "@/types/svn";

const store = useWorkspaceStore();
const { t } = useI18n();

const selectedEntry = computed(() => {
  const path = store.resolveConflictPath;
  if (!path) return null;
  return store.resolveConflictEntries.find((entry) => entry.path === path) ?? null;
});

const selectedDetail = computed(() => {
  const detail = store.resolveConflictDetail;
  if (!detail || detail.path !== store.resolveConflictPath) return null;
  return detail;
});

const selectedKind = computed(() => {
  if (selectedDetail.value) return conflictKind(selectedDetail.value);
  return selectedEntry.value ? conflictKindFromEntry(selectedEntry.value) : null;
});

const isTextConflict = computed(() => selectedKind.value === "text");

const manualAvailable = computed(
  () => isTextConflict.value && Boolean(selectedDetail.value?.working.available)
);

const effectiveComparison = computed<ConflictComparisonMode>(() => {
  if (store.resolveConflictComparison === "manual" && !manualAvailable.value) {
    return "mine-vs-theirs";
  }
  return store.resolveConflictComparison;
});

const comparisonTabs = computed<ConflictComparisonMode[]>(() => {
  const tabs: ConflictComparisonMode[] = [...CONFLICT_COMPARISON_MODES];
  if (manualAvailable.value) tabs.push("manual");
  return tabs;
});

const isManualMode = computed(() => effectiveComparison.value === "manual");

const manualDraft = ref("");
const manualBlocks = computed(() => parseConflictBlocks(manualDraft.value));
const manualIssue = computed(() => manualDraftIssue(manualDraft.value));

function manualSeed(): string {
  const working = selectedDetail.value?.working;
  if (!working?.available) return "";
  return normalizeConflictText(working.content ?? "");
}

watch(
  [
    () => store.showResolveConflictDialog,
    () => effectiveComparison.value,
    () => store.resolveConflictPath,
    () => selectedDetail.value?.working.content,
  ],
  () => {
    manualDraft.value =
      store.showResolveConflictDialog && isManualMode.value ? manualSeed() : "";
  },
  { immediate: true }
);

function chooseManualBlock(index: number, choice: ConflictBlockChoice) {
  if (store.resolveConflictResolving) return;
  manualDraft.value = applyConflictBlockChoice(manualDraft.value, index, choice);
}

function applyManualDraft() {
  if (!isManualMode.value || manualIssue.value || store.resolveConflictResolving) return;
  void store.applyManualConflictMerge(manualDraft.value);
}

const comparedLeft = computed<ConflictSide | null>(() => {
  const detail = selectedDetail.value;
  if (!detail || isManualMode.value) return null;
  return detail[conflictComparisonSides(effectiveComparison.value).left];
});

const comparedRight = computed<ConflictSide | null>(() => {
  const detail = selectedDetail.value;
  if (!detail || isManualMode.value) return null;
  const right = conflictComparisonSides(effectiveComparison.value).right;
  return right ? detail[right] : null;
});

const pairPreview = computed(() => {
  if (
    !isTextConflict.value ||
    isManualMode.value ||
    effectiveComparison.value === "working"
  ) {
    return null;
  }
  const left = comparedLeft.value;
  const right = comparedRight.value;
  if (!left?.available || !right?.available) return null;
  return buildConflictDiffPreview(left.content ?? "", right.content ?? "");
});

const workingLines = computed(() => {
  if (
    !isTextConflict.value ||
    isManualMode.value ||
    effectiveComparison.value !== "working"
  ) {
    return [];
  }
  const working = selectedDetail.value?.working;
  if (!working?.available) return [];
  return buildConflictWorkingLines(working.content ?? "");
});

const unavailableNonTextSides = computed(() => {
  const detail = selectedDetail.value;
  if (!detail || isTextConflict.value) return [];
  const items: Array<{ label: MessageKey; side: ConflictSide }> = [
    { label: "conflictSideLabelMine", side: detail.mine },
    { label: "conflictSideLabelBase", side: detail.base },
    { label: "conflictSideLabelTheirs", side: detail.theirs },
    { label: "conflictSideLabelWorking", side: detail.working },
  ];
  return items.filter((item) => !item.side.available);
});

function sideMessage(side: ConflictSide): string {
  return t(conflictSideMessageKey(side));
}

function close() {
  if (store.resolveConflictResolving) return;
  store.closeResolveConflicts();
}
</script>

<template>
  <div
    v-if="store.showResolveConflictDialog"
    class="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="close"
  >
    <div
      class="w-[1040px] max-w-[94vw] h-[78vh] max-h-[88vh] rounded-xl border shadow-2xl overflow-hidden flex flex-col"
      style="background: var(--bg-surface); border-color: var(--border)"
      data-guide-dialog="resolve-conflicts"
      data-guide-control="view-resolve-conflicts-dialog"
    >
      <div
        class="px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <div class="flex items-center gap-2 min-w-0">
          <AlertTriangle class="w-4 h-4 shrink-0 text-danger" />
          <span class="text-sm font-semibold truncate">{{ t("resolveConflictsTitle") }}</span>
          <span
            v-if="store.resolveConflictEntries.length > 0"
            class="text-[11px] tabular-nums px-1.5 py-0.5 rounded"
            style="background: var(--bg-subtle); color: var(--text-muted)"
          >
            {{ t("resolveConflictsRemaining", { n: store.resolveConflictEntries.length }) }}
          </span>
        </div>
        <button
          class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0 disabled:opacity-40"
          :title="t('close')"
          :disabled="store.resolveConflictResolving"
          data-guide-control="control-resolve-conflicts-close"
          @click="close"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <div class="flex-1 min-h-0 flex">
        <!-- Conflict list -->
        <aside
          class="w-[280px] shrink-0 border-r flex flex-col min-h-0"
          style="border-color: var(--border-subtle); background: var(--bg-window)"
        >
          <div
            class="px-3 py-1.5 border-b text-[10.5px] font-semibold uppercase tracking-wider shrink-0"
            style="border-color: var(--border-subtle); color: var(--text-muted)"
          >
            {{ t("resolveConflictsTitle") }}
          </div>
          <div
            class="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-0.5"
            data-guide-control="control-svn-conflict-list"
          >
            <div
              v-if="store.statusLoading"
              class="py-8 flex items-center justify-center gap-2 text-xs"
              style="color: var(--text-muted)"
            >
              <Loader2 class="w-4 h-4 animate-spin" />
              <span>{{ t("resolveConflictsLoading") }}</span>
            </div>
            <div
              v-else-if="store.resolveConflictEntries.length === 0"
              class="py-8 px-3 flex flex-col items-center gap-2 text-center text-xs"
              style="color: var(--text-muted)"
              data-guide-surface="empty-state"
            >
              <CheckCircle2 class="w-6 h-6 text-success" />
              <span>{{ t("resolveConflictsAllResolved") }}</span>
            </div>
            <template v-else>
              <button
                v-for="entry in store.resolveConflictEntries"
                :key="entry.path"
              class="w-full px-2.5 py-2 rounded-lg flex items-start gap-2 text-left transition-colors"
              :style="
                store.resolveConflictPath === entry.path
                  ? 'background: var(--bg-selected); color: var(--accent)'
                  : ''
              "
              :title="entry.path"
              @click="store.selectResolveConflict(entry.path)"
            >
              <AlertTriangle class="w-3.5 h-3.5 mt-0.5 shrink-0 text-danger" />
              <span class="min-w-0 flex-1">
                <span class="block text-[12px] font-medium truncate">{{ entry.path }}</span>
                <span class="block text-[10.5px] mt-0.5" style="color: var(--text-muted)">
                  {{ t(conflictKindLabelKey(conflictKindFromEntry(entry))) }}
                </span>
              </span>
              </button>
            </template>
          </div>
        </aside>

        <!-- Detail -->
        <section class="flex-1 min-w-0 min-h-0 flex flex-col">
          <div
            v-if="store.resolveConflictDetailLoading"
            class="flex-1 flex items-center justify-center gap-2 text-xs"
            style="color: var(--text-muted)"
          >
            <Loader2 class="w-4 h-4 animate-spin" />
            <span>{{ t("resolveConflictsLoadingDetail") }}</span>
          </div>

          <div
            v-else-if="store.resolveConflictDetailError && !selectedDetail"
            class="flex-1 p-5 flex flex-col items-start gap-3 text-xs"
            data-guide-surface="error"
            :data-guide-error="store.resolveConflictDetailError"
          >
            <div class="flex items-start gap-2 text-danger whitespace-pre-wrap leading-relaxed">
              <AlertTriangle class="w-4 h-4 mt-0.5 shrink-0" />
              <span>{{ store.resolveConflictDetailError }}</span>
            </div>
            <button
              class="px-3 py-1.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5"
              style="border-color: var(--border); color: var(--accent)"
              @click="store.retryResolveConflictDetail()"
            >
              <RefreshCw class="w-3.5 h-3.5" />
              {{ t("resolveConflictsRetry") }}
            </button>
          </div>

          <div
            v-else-if="store.resolveConflictEntries.length === 0"
            class="flex-1 flex items-center justify-center p-6 text-xs"
            style="color: var(--text-muted)"
          >
            {{ t("resolveConflictsAllResolved") }}
          </div>

          <template v-else-if="selectedDetail">
            <div
              class="px-4 py-3 border-b shrink-0"
              style="border-color: var(--border-subtle)"
            >
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-2 min-w-0">
                  <span
                    class="font-mono-code text-xs truncate"
                    :title="selectedDetail.path"
                  >{{ selectedDetail.path }}</span>
                  <span
                    v-if="selectedKind"
                    class="px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0"
                    style="background: var(--bg-subtle); color: var(--text-secondary)"
                  >
                    {{ t(conflictKindLabelKey(selectedKind)) }}
                  </span>
                </div>
                <div
                  class="flex items-center gap-1.5 shrink-0"
                  data-guide-control="control-svn-conflict-open-actions"
                >
                  <button
                    class="px-2 py-1 rounded border text-[11px] font-medium disabled:opacity-40 disabled:cursor-default"
                    style="border-color: var(--border); color: var(--text-secondary)"
                    :disabled="store.resolveConflictResolving"
                    @click="store.openInEditor(selectedDetail.path)"
                  >
                    {{ t("openInEditor") }}
                  </button>
                  <button
                    v-if="store.config.settings.externalMergeTool"
                    class="px-2 py-1 rounded border text-[11px] font-medium disabled:opacity-40 disabled:cursor-default"
                    style="border-color: var(--border); color: var(--text-secondary)"
                    :disabled="store.resolveConflictResolving"
                    @click="store.openExternalMerge(selectedDetail.path)"
                  >
                    {{ t("externalMergeBtn") }}
                  </button>
                </div>
              </div>
              <div
                v-if="hasExtraPropertyConflict(selectedDetail)"
                class="mt-1 text-[11px] text-warning"
              >
                {{ t("conflictAlsoProperty") }}
              </div>
            </div>
            <div
              v-if="store.resolveConflictDetailError"
              class="px-4 py-2 border-b flex items-start gap-2 text-xs text-danger whitespace-pre-wrap leading-relaxed"
              style="border-color: var(--border-subtle); background: var(--bg-window)"
              data-guide-surface="error"
              :data-guide-error="store.resolveConflictDetailError"
            >
              <AlertTriangle class="w-4 h-4 mt-0.5 shrink-0" />
              <span>{{ store.resolveConflictDetailError }}</span>
            </div>

            <template v-if="isTextConflict">
              <div
                class="flex items-center gap-1 px-4 py-2 border-b shrink-0"
                style="border-color: var(--border-subtle); background: var(--bg-window)"
                data-guide-control="control-svn-conflict-comparison"
              >
                <button
                  v-for="mode in comparisonTabs"
                  :key="mode"
                  class="px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors disabled:opacity-40 disabled:cursor-default"
                  :disabled="store.resolveConflictResolving"
                  :style="
                    effectiveComparison === mode
                      ? 'background: var(--bg-selected); color: var(--accent)'
                      : 'color: var(--text-muted)'
                  "
                  @click="store.setResolveConflictComparison(mode)"
                >
                  {{ t(conflictComparisonLabelKey(mode)) }}
                </button>
                <span
                  v-if="pairPreview"
                  class="ml-auto text-[11px] font-mono-code tabular-nums"
                  style="color: var(--text-muted)"
                >
                  {{ t("conflictDiffStats", { additions: pairPreview.additions, deletions: pairPreview.deletions }) }}
                </span>
              </div>

              <div class="flex-1 min-h-0 overflow-auto select-text">
                <div
                  v-if="isManualMode"
                  class="p-4 space-y-4"
                  data-guide-control="control-svn-manual-merge"
                >
                  <div v-if="manualBlocks.length > 0" class="space-y-2">
                    <div
                      v-for="block in manualBlocks"
                      :key="`${block.index}-${block.startLine}`"
                      class="rounded-lg border p-2.5 space-y-2"
                      style="border-color: var(--border-subtle); background: var(--bg-window)"
                    >
                      <div class="flex flex-wrap items-center justify-between gap-2">
                        <span class="text-[11px] font-semibold">
                          {{ t("conflictManualBlockLabel", { n: block.index + 1 }) }}
                        </span>
                        <div class="flex items-center gap-1.5">
                          <button
                            class="px-2 py-1 rounded text-[11px] font-medium bg-danger/10 text-danger hover:bg-danger/20 disabled:opacity-40 disabled:cursor-default"
                            :disabled="store.resolveConflictResolving"
                            @click="chooseManualBlock(block.index, 'mine')"
                          >
                            {{ t("conflictActionUseMine") }}
                          </button>
                          <button
                            class="px-2 py-1 rounded text-[11px] font-medium bg-danger/10 text-danger hover:bg-danger/20 disabled:opacity-40 disabled:cursor-default"
                            :disabled="store.resolveConflictResolving"
                            @click="chooseManualBlock(block.index, 'theirs')"
                          >
                            {{ t("conflictActionUseTheirs") }}
                          </button>
                          <button
                            v-if="block.base !== null"
                            class="px-2 py-1 rounded text-[11px] font-medium bg-warning/10 text-warning hover:bg-warning/20 disabled:opacity-40 disabled:cursor-default"
                            :disabled="store.resolveConflictResolving"
                            @click="chooseManualBlock(block.index, 'base')"
                          >
                            {{ t("conflictActionUseBase") }}
                          </button>
                        </div>
                      </div>
                      <div class="grid grid-cols-2 gap-2">
                        <div class="min-w-0">
                          <div
                            class="text-[10px] uppercase tracking-wider font-semibold mb-0.5"
                            style="color: var(--text-muted)"
                          >
                            {{ t("conflictSideLabelMine") }}
                          </div>
                          <pre
                            class="m-0 rounded border p-2 max-h-28 overflow-auto font-mono-code text-[11px] whitespace-pre-wrap"
                            style="border-color: var(--border-subtle); background: var(--bg-surface)"
                          >{{ block.mine }}</pre>
                        </div>
                        <div class="min-w-0">
                          <div
                            class="text-[10px] uppercase tracking-wider font-semibold mb-0.5"
                            style="color: var(--text-muted)"
                          >
                            {{ t("conflictSideLabelTheirs") }}
                          </div>
                          <pre
                            class="m-0 rounded border p-2 max-h-28 overflow-auto font-mono-code text-[11px] whitespace-pre-wrap"
                            style="border-color: var(--border-subtle); background: var(--bg-surface)"
                          >{{ block.theirs }}</pre>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div class="space-y-1">
                    <label
                      class="block text-[11px] font-semibold"
                      style="color: var(--text-secondary)"
                    >
                      {{ t("conflictManualDraftLabel") }}
                    </label>
                    <textarea
                      v-model="manualDraft"
                      rows="12"
                      spellcheck="false"
                      :disabled="store.resolveConflictResolving"
                      class="w-full rounded-lg border p-3 font-mono-code text-[11px] leading-[1.55] outline-none resize-y disabled:opacity-60"
                      style="background: var(--bg-window); border-color: var(--border); color: var(--text-primary)"
                    />
                  </div>

                  <div class="flex flex-wrap items-center gap-3">
                    <span
                      v-if="manualIssue === 'empty'"
                      class="text-[11px] text-warning"
                    >
                      {{ t("conflictManualEmptyNotice") }}
                    </span>
                    <span
                      v-else-if="manualIssue === 'markers'"
                      class="text-[11px] text-warning"
                    >
                      {{ t("conflictManualMarkersNotice") }}
                    </span>
                    <button
                      class="ml-auto px-3 py-1.5 rounded-md text-[11px] font-medium text-white disabled:opacity-40 disabled:cursor-default"
                      style="background: var(--accent)"
                      :disabled="Boolean(manualIssue) || store.resolveConflictResolving"
                      @click="applyManualDraft"
                    >
                      {{ t("conflictManualApply") }}
                    </button>
                  </div>
                </div>

                <template v-else-if="effectiveComparison !== 'working'">
                  <div
                    v-if="comparedLeft && !comparedLeft.available"
                    class="p-4 text-xs"
                    style="color: var(--text-muted)"
                  >
                    {{ sideMessage(comparedLeft) }}
                  </div>
                  <div
                    v-if="comparedRight && !comparedRight.available"
                    class="p-4 text-xs"
                    style="color: var(--text-muted)"
                  >
                    {{ sideMessage(comparedRight) }}
                  </div>
                  <template v-if="pairPreview">
                    <div
                      v-if="pairPreview.truncated"
                      class="px-3 py-1.5 text-[11px] text-warning"
                      style="background: var(--diff-hunk-bg)"
                    >
                      {{ t("conflictDiffTruncated") }}
                    </div>
                    <div
                      v-if="pairPreview.rows.length === 0"
                      class="p-4 text-xs"
                      style="color: var(--text-muted)"
                    >
                      {{ t("noTextDiff") }}
                    </div>
                    <div
                      v-else
                      class="font-mono-code text-[11px] leading-[1.55] min-w-max"
                    >
                      <div
                        v-for="(row, index) in pairPreview.rows"
                        :key="index"
                        class="grid"
                        style="grid-template-columns: 44px minmax(0, 1fr) 44px minmax(0, 1fr)"
                      >
                        <span
                          class="px-1.5 text-right tabular-nums select-none"
                          :style="{
                            color: 'var(--text-muted)',
                            background: row.leftKind === 'del' ? 'var(--diff-del-gutter)' : 'transparent',
                          }"
                        >{{ row.leftNum ?? "" }}</span>
                        <span
                          class="px-2 whitespace-pre"
                          :style="{
                            background: row.leftKind === 'del' ? 'var(--diff-del-bg)' : 'transparent',
                          }"
                        >{{ row.leftText }}</span>
                        <span
                          class="px-1.5 text-right tabular-nums select-none border-l"
                          :style="{
                            color: 'var(--text-muted)',
                            borderColor: 'var(--border-subtle)',
                            background: row.rightKind === 'add' ? 'var(--diff-add-gutter)' : 'transparent',
                          }"
                        >{{ row.rightNum ?? "" }}</span>
                        <span
                          class="px-2 whitespace-pre"
                          :style="{
                            background: row.rightKind === 'add' ? 'var(--diff-add-bg)' : 'transparent',
                          }"
                        >{{ row.rightText }}</span>
                      </div>
                    </div>
                  </template>
                </template>

                <template v-else>
                  <div
                    v-if="!selectedDetail.working.available"
                    class="p-4 text-xs"
                    style="color: var(--text-muted)"
                  >
                    {{ sideMessage(selectedDetail.working) }}
                  </div>
                  <div v-else class="font-mono-code text-[11px] leading-[1.55] min-w-max">
                    <div
                      v-for="line in workingLines"
                      :key="line.num"
                      class="flex"
                      :class="{ 'conflict-marker-line': line.marker }"
                      :data-conflict-marker="line.marker ? 'true' : null"
                    >
                      <span
                        class="w-11 px-1.5 text-right tabular-nums select-none shrink-0"
                        style="color: var(--text-muted)"
                      >{{ line.num }}</span>
                      <span class="px-2 whitespace-pre">{{ line.text }}</span>
                    </div>
                  </div>
                </template>
              </div>
            </template>

            <div v-else class="flex-1 min-h-0 overflow-y-auto p-5 space-y-4 text-xs">
              <div v-if="selectedKind === 'binary'" class="text-danger leading-relaxed">
                {{ t("conflictBinaryNotice") }}
              </div>

              <div v-if="selectedDetail.isPropertyConflict" class="space-y-1.5">
                <div class="text-[11px] font-semibold">
                  {{ t("conflictPropertyDescription") }}
                </div>
                <pre
                  v-if="selectedDetail.propertyDescription"
                  class="rounded-lg border p-3 font-mono-code text-[11px] leading-[1.55] whitespace-pre-wrap select-text m-0"
                  style="border-color: var(--border-subtle); background: var(--bg-window)"
                >{{ selectedDetail.propertyDescription }}</pre>
                <div v-else style="color: var(--text-muted)">
                  {{ t("conflictPropertyNoDescription") }}
                </div>
              </div>

              <div v-if="selectedDetail.isTreeConflict" class="space-y-1.5">
                <div class="text-[11px] font-semibold">
                  {{ t("conflictTreeDetails") }}
                </div>
                <dl
                  v-if="selectedDetail.treeConflict"
                  class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 m-0 rounded-lg border p-3"
                  style="border-color: var(--border-subtle); background: var(--bg-window)"
                >
                  <dt style="color: var(--text-muted)">{{ t("conflictTreeAction") }}</dt>
                  <dd class="m-0 font-mono-code">{{ selectedDetail.treeConflict.action }}</dd>
                  <dt style="color: var(--text-muted)">{{ t("conflictTreeOperation") }}</dt>
                  <dd class="m-0 font-mono-code">{{ selectedDetail.treeConflict.operation }}</dd>
                  <dt style="color: var(--text-muted)">{{ t("conflictTreeKind") }}</dt>
                  <dd class="m-0 font-mono-code">{{ selectedDetail.treeConflict.kind }}</dd>
                  <dt style="color: var(--text-muted)">{{ t("conflictTreeReason") }}</dt>
                  <dd class="m-0 font-mono-code">{{ selectedDetail.treeConflict.reason }}</dd>
                </dl>
                <div v-else style="color: var(--text-muted)">
                  {{ t("conflictTreeNoMetadata") }}
                </div>
              </div>

              <div v-if="unavailableNonTextSides.length > 0" class="space-y-1">
                <div
                  class="text-[10px] uppercase tracking-wider font-semibold"
                  style="color: var(--text-muted)"
                >
                  {{ t("conflictUnavailableSides") }}
                </div>
                <div
                  v-for="item in unavailableNonTextSides"
                  :key="item.label"
                  class="text-[11px]"
                  style="color: var(--text-muted)"
                >
                  <span class="font-medium" style="color: var(--text-secondary)">
                    {{ t(item.label) }}:
                  </span>
                  {{ sideMessage(item.side) }}
                </div>
              </div>

              <div v-if="selectedKind !== 'binary'" class="leading-relaxed" style="color: var(--text-muted)">
                {{ t("conflictTextComparisonUnavailable") }}
              </div>
            </div>
          </template>
        </section>
      </div>

      <div
        class="px-4 py-2.5 border-t flex items-center gap-2 shrink-0"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <div
          v-if="selectedDetail && !store.resolveConflictDetailLoading && isTextConflict"
          class="flex flex-wrap items-center gap-3 flex-1 min-w-0"
          data-guide-control="control-svn-conflict-actions"
        >
          <div class="flex items-center gap-1.5">
            <span
              class="text-[10px] uppercase tracking-wider font-semibold"
              style="color: var(--text-muted)"
            >
              {{ t("conflictActionsWholeFile") }}
            </span>
            <button
              class="px-2.5 py-1.5 rounded-md text-[11px] font-medium bg-danger/10 text-danger hover:bg-danger/20 disabled:opacity-40 disabled:cursor-default"
              :disabled="store.resolveConflictResolving"
              @click="store.resolveConflictWithMode('mine-full')"
            >
              {{ t("conflictActionUseMine") }}
            </button>
            <button
              class="px-2.5 py-1.5 rounded-md text-[11px] font-medium bg-danger/10 text-danger hover:bg-danger/20 disabled:opacity-40 disabled:cursor-default"
              :disabled="store.resolveConflictResolving"
              @click="store.resolveConflictWithMode('theirs-full')"
            >
              {{ t("conflictActionUseTheirs") }}
            </button>
            <button
              class="px-2.5 py-1.5 rounded-md text-[11px] font-medium bg-danger/10 text-danger hover:bg-danger/20 disabled:opacity-40 disabled:cursor-default"
              :disabled="store.resolveConflictResolving"
              @click="store.resolveConflictWithMode('base')"
            >
              {{ t("conflictActionUseBase") }}
            </button>
          </div>
          <div class="w-px h-5" style="background: var(--border-subtle)" />
          <div class="flex items-center gap-1.5">
            <span
              class="text-[10px] uppercase tracking-wider font-semibold"
              style="color: var(--text-muted)"
            >
              {{ t("conflictActionsBlocks") }}
            </span>
            <button
              class="px-2.5 py-1.5 rounded-md text-[11px] font-medium bg-info/10 text-info hover:bg-info/20 disabled:opacity-40 disabled:cursor-default"
              :disabled="store.resolveConflictResolving"
              @click="store.resolveConflictWithMode('mine-conflict')"
            >
              {{ t("conflictActionMineConflict") }}
            </button>
            <button
              class="px-2.5 py-1.5 rounded-md text-[11px] font-medium bg-info/10 text-info hover:bg-info/20 disabled:opacity-40 disabled:cursor-default"
              :disabled="store.resolveConflictResolving"
              @click="store.resolveConflictWithMode('theirs-conflict')"
            >
              {{ t("conflictActionTheirsConflict") }}
            </button>
          </div>
          <button
            class="px-2.5 py-1.5 rounded-md text-[11px] font-medium bg-success/15 text-success hover:bg-success/25 disabled:opacity-40 disabled:cursor-default ml-auto"
            :disabled="store.resolveConflictResolving"
            @click="store.resolveConflictWithMode('working')"
          >
            {{ t("conflictActionKeepWorking") }}
          </button>
        </div>
        <div
          v-else-if="selectedDetail && !store.resolveConflictDetailLoading && !isTextConflict"
          class="flex items-center gap-1.5 flex-1 min-w-0"
          data-guide-control="control-svn-nontext-conflict-actions"
        >
          <button
            class="px-2.5 py-1.5 rounded-md text-[11px] font-medium bg-danger/10 text-danger hover:bg-danger/20 disabled:opacity-40 disabled:cursor-default"
            :disabled="store.resolveConflictResolving"
            @click="store.resolveConflictWithMode('mine-full')"
          >
            {{ t("conflictActionUseMine") }}
          </button>
          <button
            class="px-2.5 py-1.5 rounded-md text-[11px] font-medium bg-danger/10 text-danger hover:bg-danger/20 disabled:opacity-40 disabled:cursor-default"
            :disabled="store.resolveConflictResolving"
            @click="store.resolveConflictWithMode('theirs-full')"
          >
            {{ t("conflictActionUseTheirs") }}
          </button>
          <button
            class="px-2.5 py-1.5 rounded-md text-[11px] font-medium bg-success/15 text-success hover:bg-success/25 disabled:opacity-40 disabled:cursor-default ml-auto"
            :disabled="store.resolveConflictResolving"
            @click="store.resolveConflictWithMode('working')"
          >
            {{ t("conflictActionKeepWorking") }}
          </button>
        </div>
        <button
          class="px-3 py-1.5 rounded-md text-xs font-medium border disabled:opacity-40 ml-auto shrink-0"
          style="border-color: var(--border)"
          :disabled="store.resolveConflictResolving"
          @click="close"
        >
          {{ t("close") }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.conflict-marker-line {
  background: var(--diff-del-bg);
  color: var(--danger);
}
</style>
