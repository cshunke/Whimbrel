<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { X, History, Sparkles, EyeOff, AlertTriangle, Loader2 } from "lucide-vue-next";
import FileTypeIcon from "./FileTypeIcon.vue";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import { api } from "@/lib/tauri";
import type { HygieneIssue } from "@/types/svn";

const store = useWorkspaceStore();
const { t } = useI18n();
const message = ref("");
const showHistory = ref(false);
const generatingAi = ref(false);
const selectedUnversioned = ref<Set<string>>(new Set());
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
  const seq = ++hygieneSeq;
  if (!wc || !store.showCommitModal || allCommitPaths.value.length === 0) {
    hygiene.value = [];
    return;
  }
  try {
    const result = await api.checkCommitHygiene(wc.path, allCommitPaths.value);
    if (seq === hygieneSeq) hygiene.value = result;
  } catch {
    if (seq === hygieneSeq) hygiene.value = [];
  }
}

function restoreDraft() {
  const draft = store.consumeCommitDraft();
  message.value = draft.message;
  const available = new Set(
    store.statusEntries.filter((e) => e.itemStatus === "unversioned").map((e) => e.path)
  );
  selectedUnversioned.value = new Set(draft.unversioned.filter((path) => available.has(path)));
}

watch(
  () => store.showCommitModal,
  (isOpen) => {
    if (isOpen) {
      restoreDraft();
    } else {
      store.flushCommitDraftSave();
    }
  },
  { immediate: true }
);

watch(
  () => store.activeWcId,
  () => {
    if (!store.showCommitModal) return;
    store.flushCommitDraftSave();
    restoreDraft();
  }
);

watch(message, (value) => {
  if (!store.showCommitModal) return;
  store.saveCommitDraft({ message: value, unversioned: Array.from(selectedUnversioned.value) });
});

watch(selectedUnversioned, (value) => {
  if (!store.showCommitModal) return;
  store.saveCommitDraft({ message: message.value, unversioned: Array.from(value) });
});

const unversionedFiles = computed(() =>
  store.statusEntries.filter((e) => e.itemStatus === "unversioned")
);

const trackedSelectedPaths = computed(() => Array.from(store.checkedPaths));

const allCommitPaths = computed(() => [
  ...trackedSelectedPaths.value,
  ...Array.from(selectedUnversioned.value),
]);

watch(
  [() => store.showCommitModal, () => allCommitPaths.value.join("|")],
  () => {
    if (store.showCommitModal) {
      store.clearCommitConflictGuard();
      refreshHygiene();
    } else {
      hygiene.value = [];
    }
  }
);


function toggleUnversioned(path: string) {
  if (store.svnCommitInProgress) return;
  const next = new Set(selectedUnversioned.value);
  if (next.has(path)) next.delete(path);
  else next.add(path);
  selectedUnversioned.value = next;
}

async function ignoreUnversioned(path: string) {
  if (store.svnCommitInProgress) return;
  const next = new Set(selectedUnversioned.value);
  next.delete(path);
  selectedUnversioned.value = next;
  await store.addIgnore(path, false);
}

async function generateWithAi() {
  if (store.svnCommitInProgress || allCommitPaths.value.length === 0 || generatingAi.value) return;
  generatingAi.value = true;
  try {
    const generated = await store.generateAiCommitMessage(allCommitPaths.value);
    if (generated) {
      message.value = generated;
    }
  } finally {
    generatingAi.value = false;
  }
}

async function reviewWithAi() {
  if (store.svnCommitInProgress || allCommitPaths.value.length === 0) return;
  await store.reviewAiChanges(allCommitPaths.value);
}

async function submit() {
  if (store.svnCommitInProgress) return;
  if (!message.value.trim() || allCommitPaths.value.length === 0) return;
  const toAdd = Array.from(selectedUnversioned.value);
  const ok = await store.commitFiles(allCommitPaths.value, message.value.trim(), toAdd);
  if (!ok) return;
  message.value = "";
  selectedUnversioned.value = new Set();
}
</script>

<template>
  <div
    v-if="store.showCommitModal"
    :inert="store.showSettingsModal"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="store.closeCommitModal()"
  >
    <div
      class="w-[560px] max-w-[92vw] max-h-[86vh] rounded-xl border shadow-2xl overflow-hidden flex flex-col"
      style="background: var(--bg-surface); border-color: var(--border)"
      data-guide-dialog="svn-commit"
      data-guide-control="view-commit-dialog-svn"
    >
      <div
        class="px-4 py-3 border-b flex items-center justify-between"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <span class="text-sm font-semibold">
          {{ t("commitTitle", { n: allCommitPaths.length }) }}
        </span>
        <div class="flex items-center gap-1.5">
          <button
            class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-40 disabled:cursor-default"
            :disabled="store.svnCommitInProgress"
            @click="store.closeCommitModal()"
          >
            <X class="w-4 h-4" />
          </button>
        </div>
      </div>

      <div class="p-4 space-y-3 overflow-y-auto flex-1">
        <div>
          <div class="flex items-center justify-between mb-1">
            <label class="text-xs font-medium" style="color: var(--text-secondary)">
              {{ t("commitMessage") }}
            </label>
            <div class="flex items-center gap-3">
              <button
                class="text-[11px] flex items-center gap-1 font-medium hover:underline disabled:opacity-40"
                style="color: var(--accent)"
                :disabled="allCommitPaths.length === 0 || generatingAi || store.svnCommitInProgress"
                @click="generateWithAi"
              >
                <Sparkles class="w-3 h-3" :class="{ 'animate-pulse': generatingAi }" />
                <span>{{ generatingAi ? t("aiGenerating") : t("aiGenerate") }}</span>
              </button>
              <button
                class="text-[11px] flex items-center gap-1 font-medium hover:underline disabled:opacity-40"
                style="color: var(--text-secondary)"
                :disabled="allCommitPaths.length === 0 || store.svnCommitInProgress"
                @click="reviewWithAi"
              >
                <span>{{ t("aiReviewBtn") }}</span>
              </button>
              <button
                v-if="store.config.recentCommitMessages.length > 0"
                class="text-[11px] flex items-center gap-1 hover:underline disabled:opacity-40"
                style="color: var(--text-secondary)"
                :disabled="store.svnCommitInProgress"
                @click="showHistory = !showHistory"
              >
                <History class="w-3 h-3" /> {{ t("recentMessages") }}
              </button>
            </div>
          </div>

          <div
            v-if="showHistory"
            class="mb-2 max-h-32 overflow-y-auto rounded-md border divide-y text-xs"
            style="border-color: var(--border); background: var(--bg-subtle)"
          >
            <button
              v-for="(msg, i) in store.config.recentCommitMessages"
              :key="i"
              class="w-full text-left px-2.5 py-1.5 hover:bg-black/5 dark:hover:bg-white/5 truncate disabled:opacity-40"
              :disabled="store.svnCommitInProgress"
              @click="
                message = msg;
                showHistory = false;
              "
            >
              {{ msg }}
            </button>
          </div>

          <textarea
            v-model="message"
            rows="4"
            :disabled="store.svnCommitInProgress"
            :placeholder="t('commitPlaceholder')"
            class="w-full rounded-lg border p-2.5 text-xs outline-none resize-none disabled:opacity-60"
            style="background: var(--bg-window); border-color: var(--border)"
            @keydown.meta.enter.prevent="submit"
            @keydown.ctrl.enter.prevent="submit"
          />
        </div>

        <div
          v-if="store.commitConflictPaths.length > 0"
          class="rounded-lg border p-3 space-y-2"
          style="border-color: var(--danger); background: var(--bg-window)"
          data-guide-control="control-svn-commit-conflict-warning"
          role="alert"
        >
          <div class="flex items-start gap-2">
            <AlertTriangle class="w-4 h-4 mt-0.5 shrink-0 text-danger" />
            <div class="min-w-0">
              <div class="text-xs font-semibold text-danger">
                {{ t("commitConflictGuardTitle") }}
              </div>
              <div class="text-[11px] mt-0.5" style="color: var(--text-secondary)">
                {{ t("commitConflictGuardDesc") }}
              </div>
            </div>
          </div>
          <ul class="m-0 pl-5 list-disc font-mono-code text-[11px] text-danger space-y-0.5">
            <li v-for="path in store.commitConflictPaths" :key="path" class="break-all">
              {{ path }}
            </li>
          </ul>
          <div class="flex justify-end">
            <button
              class="px-2.5 py-1.5 rounded-md border text-[11px] font-medium disabled:opacity-40 disabled:cursor-default"
              style="border-color: var(--danger); color: var(--danger)"
              :disabled="store.svnCommitInProgress"
              @click="store.resolveCommitConflicts()"
            >
              {{ t("commitResolveConflictsBtn") }}
            </button>
          </div>
        </div>

        <div>
          <div class="text-xs font-medium mb-1" style="color: var(--text-secondary)">
            {{ t("filesToCommit") }}
          </div>
          <div
            class="box-content max-h-[8.75rem] overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-window)] text-xs"
          >
            <div
              v-if="allCommitPaths.length === 0"
              class="p-3 text-center font-sans"
              style="color: var(--text-muted)"
            >
              {{ t("noFilesChecked") }}
            </div>
            <div
              v-for="path in allCommitPaths"
              :key="path"
              :title="path"
              class="flex h-7 items-center gap-2 px-2.5 hover:bg-[var(--bg-hover)]"
            >
              <FileTypeIcon :name="path" :size="14" />
              <span class="truncate font-medium">{{ path.slice(path.lastIndexOf('/') + 1) }}</span>
              <span v-if="path.includes('/')" class="truncate text-[11px] text-[var(--text-muted)]">
                {{ path.slice(0, path.lastIndexOf('/')) }}
              </span>
            </div>
          </div>
        </div>

        <!-- Offline commit checks -->
        <div v-if="hygiene.length > 0">
          <div class="text-xs font-medium mb-1 flex items-center gap-1.5" style="color: var(--warning)">
            <AlertTriangle class="w-3.5 h-3.5" />
            {{ t("hygieneTitle", { n: hygiene.length }) }}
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

        <!-- Unversioned files section: auto-add on check, or ignore in one click -->
        <div v-if="unversionedFiles.length > 0">
          <div class="text-xs font-medium mb-1" style="color: var(--text-secondary)">
            {{ t("unversionedInCommit") }}
          </div>
          <div
            class="max-h-36 overflow-y-auto rounded-lg border divide-y font-mono-code text-[11px]"
            style="border-color: var(--border); background: var(--bg-window)"
          >
            <div
              v-for="u in unversionedFiles"
              :key="u.path"
              class="px-2.5 py-1.5 flex items-center justify-between gap-2"
            >
              <label class="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                <input
                  type="checkbox"
                  class="rounded accent-blue-600"
                  :disabled="store.svnCommitInProgress"
                  :checked="selectedUnversioned.has(u.path)"
                  @change="toggleUnversioned(u.path)"
                />
                <span class="truncate">{{ u.path }}</span>
              </label>
              <button
                class="px-2 py-0.5 rounded border text-[11px] font-sans flex items-center gap-1 shrink-0 hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-40"
                style="border-color: var(--border); color: var(--text-secondary)"
                :disabled="store.svnCommitInProgress"
                @click="ignoreUnversioned(u.path)"
              >
                <EyeOff class="w-3 h-3" /> {{ t("ignoreBtn") }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div
        class="px-4 py-3 border-t flex items-center justify-end gap-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <button
          class="px-3 py-1.5 rounded-md text-xs font-medium border disabled:opacity-40 disabled:cursor-default"
          style="border-color: var(--border)"
          :disabled="store.svnCommitInProgress"
          @click="store.closeCommitModal()"
        >
          {{ t("cancel") }}
        </button>
        <button
          class="px-3.5 py-1.5 rounded-md text-xs font-medium text-white flex items-center gap-1.5 disabled:opacity-40"
          style="background: var(--accent)"
          :disabled="!message.trim() || allCommitPaths.length === 0 || store.svnCommitInProgress || Boolean(store.busyAction)"
          @click="submit"
        >
          <Loader2 v-if="store.svnCommitInProgress" class="w-3.5 h-3.5 animate-spin" />
          <span>{{ store.svnCommitInProgress ? t("running") : t("commit") }}</span>
        </button>
      </div>
    </div>
  </div>
</template>
