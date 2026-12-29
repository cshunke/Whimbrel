<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { AlertTriangle, CheckCircle2, History, Layers, Loader2, ShieldCheck, Sparkles, X } from "lucide-vue-next";
import { git, type GitFile } from "@/lib/git";
import type { CommitSplitGroup, HygieneIssue } from "@/types/svn";
import { api } from "@/lib/tauri";
import { effectiveLocale, useI18n } from "@/lib/i18n";
import { useWorkspaceStore } from "@/stores/workspace";
import FileTypeIcon from "./FileTypeIcon.vue";
import GuideButton from "./GuideButton.vue";

const props = defineProps<{
  open: boolean;
  branch: string | null;
  head: string | null;
  staged: GitFile[];
  working: GitFile[];
  hasConflicts: boolean;
  disabled: boolean;
}>();

const emit = defineEmits<{
  close: [];
  commit: [message: string];
  amend: [message: string];
  stageAll: [];
}>();

const store = useWorkspaceStore();
const { t } = useI18n();

const message = ref("");
const generating = ref(false);
const splitting = ref(false);
const applyingSplit = ref(false);
const splitGroups = ref<CommitSplitGroup[]>([]);
const showHistory = ref(false);
const textareaRef = ref<HTMLTextAreaElement | null>(null);
const hygiene = ref<HygieneIssue[]>([]);

function ruleLabel(rule: string): string {
  switch (rule) {
    case "conflict-marker":
      return t("hygieneConflictMarker");
    case "trailing-whitespace":
      return t("hygieneTrailingWs");
    case "mixed-line-endings":
      return t("hygieneMixedEol");
    case "no-final-newline":
      return t("hygieneNoNewline");
    case "secret":
      return t("hygieneSecret");
    case "debug-print":
      return t("hygieneDebug");
    case "large-file":
      return t("hygieneLargeFile");
    default:
      return rule;
  }
}

let hygieneSeq = 0;
async function refreshHygiene() {
  const wc = store.activeWc;
  const paths = props.staged.map((f) => f.path);
  const seq = ++hygieneSeq;
  if (!wc || !props.open || paths.length === 0) {
    hygiene.value = [];
    return;
  }
  try {
    const result = await api.checkCommitHygiene(wc.path, paths);
    if (seq === hygieneSeq) hygiene.value = result;
  } catch {
    if (seq === hygieneSeq) hygiene.value = [];
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      showHistory.value = false;
      splitGroups.value = [];
      message.value = store.consumeCommitDraft().message;
      void refreshHygiene();
      nextTick(() => textareaRef.value?.focus());
    } else {
      store.flushCommitDraftSave();
      hygiene.value = [];
    }
  },
  { immediate: true }
);

watch(message, (value) => {
  if (!props.open) return;
  store.saveCommitDraft({ message: value });
});

onBeforeUnmount(() => store.flushCommitDraftSave());

watch(
  () => store.gitCommitSucceededSeq,
  () => {
    message.value = "";
  }
);

watch(
  () => props.staged.map((f) => f.path).join("|"),
  () => {
    if (props.open) void refreshHygiene();
  }
);

const canCommit = computed(
  () =>
    !props.disabled &&
    !generating.value &&
    !props.hasConflicts &&
    props.staged.length > 0 &&
    message.value.trim().length > 0
);

const canAmend = computed(
  () => !props.disabled && !generating.value && !props.hasConflicts && Boolean(props.head)
);

async function generateMessage() {
  if (props.disabled || generating.value || props.staged.length === 0) return;
  generating.value = true;
  try {
    const result = await store.generateAiCommitMessage(props.staged.map((f) => f.path));
    if (result) message.value = result;
  } finally {
    generating.value = false;
  }
}

const totalChangedCount = computed(() => {
  const paths = new Set<string>();
  for (const f of props.staged) if (!f.conflicted) paths.add(f.path);
  for (const f of props.working) if (!f.conflicted) paths.add(f.path);
  return paths.size;
});

async function planSmartSplit() {
  const wc = store.activeWc;
  if (!wc || props.disabled || splitting.value || totalChangedCount.value < 2) return;
  if (!store.ensureAiConfigured()) return;
  splitting.value = true;
  try {
    splitGroups.value = await api.aiPlanGitSplit(wc.path, effectiveLocale.value);
  } catch (e) {
    store.handleError(e);
  } finally {
    splitting.value = false;
  }
}

async function applySplitGroup(group: CommitSplitGroup) {
  const wc = store.activeWc;
  if (!wc || props.disabled || applyingSplit.value) return;
  applyingSplit.value = true;
  try {
    const groupSet = new Set(group.files);
    const toUnstage = props.staged.map((f) => f.path).filter((p) => !groupSet.has(p));
    if (toUnstage.length > 0) {
      await git.action(wc.path, { action: "unstage", files: toUnstage });
    }
    await git.action(wc.path, { action: "stage", files: group.files });
    message.value = group.message;
    store.gitRefreshKey++;
  } catch (e) {
    store.handleError(e);
  } finally {
    applyingSplit.value = false;
  }
}

function submitCommit() {
  if (!canCommit.value) return;
  emit("commit", message.value.trim());
}

function submitAmend() {
  if (!canAmend.value) return;
  emit("amend", message.value.trim());
}

function close() {
  if (props.disabled || generating.value) return;
  emit("close");
}
</script>

<template>
  <div
    v-if="open"
    :inert="store.showSettingsModal"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="close"
  >
    <div
      class="w-[620px] max-w-[92vw] max-h-[85vh] rounded-xl border shadow-2xl flex flex-col overflow-hidden"
      style="background: var(--bg-surface); border-color: var(--border)"
    >
      <!-- Header -->
      <div
        class="px-4 py-3 border-b flex items-center justify-between gap-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <div class="min-w-0">
          <div class="text-sm font-semibold">
            {{ t("gitCommitModalTitle") }}
          </div>
          <div class="text-[11px] truncate" style="color: var(--text-muted)">
            {{ branch || t("gitDetachedHead") }}
            <span v-if="head" class="font-mono-code"> · {{ head.slice(0, 8) }}</span>
          </div>
        </div>
        <div class="flex items-center gap-1.5">
          <GuideButton
            :question="t('guideQuestionOperation', { name: t('commit') })"
            :context="{ dialog: 'git-commit', control: 'control-git-commit' }"
          />
          <button
            class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
            :aria-label="t('close')"
            @click="close"
          >
            <X class="w-4 h-4" />
          </button>
        </div>
      </div>

      <!-- Body -->
      <div class="p-4 flex flex-col gap-3 overflow-auto flex-1">
        <!-- Message -->
        <div class="flex flex-col gap-1.5">
          <div class="flex items-center justify-between gap-2">
            <label for="git-commit-modal-msg" class="text-xs font-medium" style="color: var(--text-secondary)">
              {{ t("commitMessage") }}
            </label>
            <div class="flex items-center gap-3">
              <button
                v-if="totalChangedCount >= 2 && !hasConflicts"
                type="button"
                class="text-xs flex items-center gap-1 hover:underline disabled:opacity-45"
                style="color: var(--accent)"
                :disabled="disabled || generating || splitting || applyingSplit"
                @click="planSmartSplit"
              >
                <Loader2 v-if="splitting" class="w-3.5 h-3.5 animate-spin" />
                <Layers v-else class="w-3.5 h-3.5" />
                <span>{{ splitting ? t("gitSmartSplitLoading") : t("gitSmartSplit") }}</span>
              </button>
              <button
                type="button"
                class="text-xs flex items-center gap-1 hover:underline disabled:opacity-45"
                style="color: var(--accent)"
                :disabled="disabled || generating || staged.length === 0"
                @click="store.reviewAiChanges(staged.map((f) => f.path))"
              >
                <ShieldCheck class="w-3.5 h-3.5" />
                <span>{{ t("gitAiReview") }}</span>
              </button>
              <button
                type="button"
                class="text-xs flex items-center gap-1 hover:underline disabled:opacity-45"
                style="color: var(--accent)"
                :disabled="disabled || generating || staged.length === 0"
                @click="generateMessage"
              >
                <Sparkles class="w-3.5 h-3.5" />
                <span>{{ generating ? t("aiGenerating") : t("aiGenerate") }}</span>
              </button>
              <button
                v-if="store.config.recentCommitMessages.length > 0"
                type="button"
                class="text-xs flex items-center gap-1 hover:underline"
                style="color: var(--accent)"
                @click="showHistory = !showHistory"
              >
                <History class="w-3.5 h-3.5" /> {{ t("recentMessages") }}
              </button>
            </div>
          </div>

          <div
            v-if="showHistory"
            class="max-h-32 overflow-auto rounded-lg border divide-y text-xs"
            style="background: var(--bg-window); border-color: var(--border)"
          >
            <button
              v-for="(m, idx) in store.config.recentCommitMessages"
              :key="idx"
              type="button"
              class="w-full text-left px-2.5 py-1.5 hover:bg-black/5 dark:hover:bg-white/5 truncate"
              @click="
                message = m;
                showHistory = false;
              "
            >
              {{ m }}
            </button>
          </div>

          <textarea
            id="git-commit-modal-msg"
            ref="textareaRef"
            v-model="message"
            rows="4"
            :disabled="disabled || generating"
            :placeholder="t('gitCommitPlaceholder')"
            class="w-full p-2.5 rounded-lg border text-xs outline-none resize-y font-sans"
            style="background: var(--bg-window); border-color: var(--border)"
            @keydown.meta.enter.prevent="submitCommit"
            @keydown.ctrl.enter.prevent="submitCommit"
          />
        </div>

        <p v-if="hasConflicts" class="text-xs text-danger">
          {{ t("gitResolveBeforeCommit") }}
        </p>

        <!-- Smart Split Groups -->
        <div
          v-if="splitGroups.length > 0"
          class="rounded-lg border p-2.5 flex flex-col gap-2"
          style="background: var(--bg-window); border-color: var(--border)"
        >
          <div class="flex items-center justify-between gap-2 text-[11px]" style="color: var(--text-secondary)">
            <span class="font-medium flex items-center gap-1">
              <Layers class="w-3.5 h-3.5" style="color: var(--accent)" />
              {{ t("gitSmartSplit") }} ({{ splitGroups.length }}) · {{ t("gitSmartSplitHint") }}
            </span>
            <button
              type="button"
              class="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
              @click="splitGroups = []"
            >
              <X class="w-3.5 h-3.5" />
            </button>
          </div>
          <div class="max-h-40 overflow-y-auto flex flex-col gap-1.5">
            <div
              v-for="(g, idx) in splitGroups"
              :key="idx"
              class="rounded-md border px-2.5 py-2 flex items-start justify-between gap-2 text-xs"
              style="background: var(--bg-surface); border-color: var(--border-subtle)"
            >
              <div class="min-w-0 flex-1 space-y-1">
                <div class="font-medium truncate">{{ g.title }} ({{ g.files.length }})</div>
                <div class="text-[11px] truncate" style="color: var(--text-secondary)">{{ g.message }}</div>
                <div class="flex flex-wrap gap-1">
                  <span
                    v-for="file in g.files"
                    :key="file"
                    class="px-1.5 py-0.5 rounded text-[10px] font-mono-code"
                    style="background: var(--bg-subtle); color: var(--text-muted)"
                  >
                    {{ file }}
                  </span>
                </div>
              </div>
              <button
                type="button"
                class="shrink-0 px-2 py-1 rounded-md border text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-45"
                style="border-color: var(--border); color: var(--accent)"
                :disabled="disabled || applyingSplit"
                @click="applySplitGroup(g)"
              >
                {{ t("gitSmartSplitApply") }}
              </button>
            </div>
          </div>
        </div>

        <!-- Staged files -->
        <div class="flex flex-col gap-1.5">
          <div class="flex items-center justify-between text-xs">
            <span class="font-medium" style="color: var(--text-secondary)">
              {{ t("gitStagedFilesLabel") }} ({{ staged.length }})
            </span>
            <button
              v-if="working.length > 0 && !hasConflicts"
              type="button"
              class="hover:underline disabled:opacity-45"
              style="color: var(--accent)"
              :disabled="disabled"
              @click="emit('stageAll')"
            >
              {{ t("gitStageAllUnstaged", { n: working.length }) }}
            </button>
          </div>
          <div
            class="max-h-44 overflow-auto rounded-lg border divide-y text-xs"
            style="border-color: var(--border); background: var(--bg-window)"
          >
            <div
              v-if="staged.length === 0"
              class="px-3 py-4 text-center"
              style="color: var(--text-muted)"
            >
              {{ t("gitNoStagedFilesHint") }}
            </div>
            <div
              v-for="file in staged"
              :key="file.path"
              class="px-2.5 py-1.5 flex items-center gap-2"
              style="border-color: var(--border-subtle)"
            >
              <span class="w-4 text-center font-mono-code font-semibold shrink-0" style="color: var(--accent)">
                {{ file.index }}
              </span>
              <FileTypeIcon :name="file.path" :size="14" />
              <span class="font-mono-code truncate" :title="file.path">{{ file.path }}</span>
            </div>
          </div>
        </div>

        <!-- Offline pre-commit hygiene checks -->
        <div v-if="hygiene.length > 0" class="flex flex-col gap-1">
          <div class="text-xs font-medium flex items-center gap-1.5" style="color: var(--warning)">
            <AlertTriangle class="w-3.5 h-3.5" />
            <span>{{ t("hygieneTitle", { n: hygiene.length }) }}</span>
          </div>
          <div
            class="max-h-32 overflow-y-auto rounded-lg border divide-y text-[11px]"
            style="border-color: var(--border); background: var(--bg-window)"
          >
            <div v-for="(issue, idx) in hygiene" :key="idx" class="px-2.5 py-1.5 flex items-start gap-2">
              <span class="font-mono-code truncate flex-1" :title="issue.path">{{ issue.path }}</span>
              <span class="shrink-0 font-medium" style="color: var(--warning)">
                {{ ruleLabel(issue.rule) }}
                <span v-if="issue.line" class="opacity-70">:{{ issue.line }}</span>
                <span v-if="issue.detail" class="opacity-70"> ({{ issue.detail }})</span>
              </span>
            </div>
          </div>
        </div>
      </div>

      <!-- Footer -->
      <div
        class="px-4 py-3 border-t flex items-center justify-between gap-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <button
          type="button"
          class="px-3 py-1.5 rounded-md text-xs font-medium border hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-40"
          style="border-color: var(--border)"
          :disabled="!canAmend"
          @click="submitAmend"
        >
          {{ t("gitAmendLastEllipsis") }}
        </button>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="px-3 py-1.5 rounded-md text-xs font-medium border hover:bg-black/5 dark:hover:bg-white/5"
            style="border-color: var(--border)"
            @click="close"
          >
            {{ t("cancel") }}
          </button>
          <button
            type="button"
            class="px-3.5 py-1.5 rounded-md text-xs font-medium text-white flex items-center gap-1.5 disabled:opacity-40"
            style="background: var(--accent)"
            :disabled="!canCommit"
            @click="submitCommit"
          >
            <CheckCircle2 class="w-3.5 h-3.5" />
            <span>{{ t("commit") }} ({{ staged.length }})</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
