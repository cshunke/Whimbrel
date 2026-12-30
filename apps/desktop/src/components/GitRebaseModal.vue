<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { AlertTriangle, ArrowDown, ArrowUp, Loader2, X } from "lucide-vue-next";
import { git, type GitRebaseCommit, type GitRebaseTodoItem } from "@/lib/git";
import {
  createRebasePlan,
  moveRebaseRow,
  rebasePlanIssue,
  setRebaseRowAction,
  type RebaseAction,
  type RebasePlanRow,
} from "@/lib/gitRebase";
import { routeAppError } from "@/lib/errorRouting";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n, type MessageKey } from "@/lib/i18n";

const props = defineProps<{
  path: string;
  base: string;
  expectedHead: string;
  commits: GitRebaseCommit[];
}>();
const emit = defineEmits<{ close: [] }>();

const store = useWorkspaceStore();
const { t } = useI18n();
let disposed = false;
const dialogRef = ref<HTMLElement | null>(null);
const rows = ref<RebasePlanRow[]>(createRebasePlan(props.commits));
const applying = ref(false);
const error = ref<string | null>(null);

watch(
  () => props.commits,
  (commits) => {
    rows.value = createRebasePlan(commits);
    error.value = null;
  }
);

onMounted(() => {
  nextTick(() => dialogRef.value?.focus());
});
onBeforeUnmount(() => {
  disposed = true;
});

const actionOptions = computed<{ value: RebaseAction; label: string }[]>(() => [
  { value: "pick", label: t("gitRebaseActionPick") },
  { value: "reword", label: t("gitRebaseActionReword") },
  { value: "squash", label: t("gitRebaseActionSquash") },
  { value: "fixup", label: t("gitRebaseActionFixup") },
  { value: "drop", label: t("gitRebaseActionDrop") },
]);

const issue = computed(() => rebasePlanIssue(rows.value));
const issueMessage = computed(() => {
  const map: Record<string, MessageKey> = {
    empty: "gitRebaseIssueEmpty",
    mergeCommit: "gitRebaseIssueMerge",
    noKeptCommits: "gitRebaseIssueNoKept",
    squashWithoutPrevious: "gitRebaseIssueSquashWithoutPrevious",
    emptyMessage: "gitRebaseIssueEmptyMessage",
  };
  return issue.value ? t(map[issue.value]) : "";
});

function changeAction(index: number, action: string) {
  if (applying.value) return;
  error.value = null;
  rows.value = setRebaseRowAction(rows.value, index, action as RebaseAction);
}

function moveRow(index: number, direction: -1 | 1) {
  if (applying.value) return;
  error.value = null;
  rows.value = moveRebaseRow(rows.value, index, direction);
}

function rebaseErrorMessage(e: unknown): string {
  const routed = routeAppError(e);
  if (routed.kind === "auth") return routed.message || t("opFailed");
  if (routed.kind === "cancelled") return t("operationCancelled");
  return routed.message;
}

async function applyRebase(plan: GitRebaseTodoItem[]) {
  if (applying.value) return;
  applying.value = true;
  error.value = null;
  try {
    const output = await git.interactiveRebase(
      props.path,
      props.base,
      props.expectedHead,
      plan
    );
    if (disposed) return;
    store.notify("success", output.trim().split("\n", 1)[0] || t("gitRebaseDone"));
    store.gitRefreshKey++;
    void store.refreshTranscript();
    emit("close");
  } catch (e) {
    if (disposed) return;
    error.value = rebaseErrorMessage(e);
    store.gitRefreshKey++;
    void store.refreshTranscript();
  } finally {
    applying.value = false;
  }
}

function startRebase() {
  if (applying.value || issue.value) return;
  const plan: GitRebaseTodoItem[] = rows.value.map((row) => ({
    id: row.id,
    action: row.action,
    message:
      row.action === "reword" || row.action === "squash" ? row.message : null,
  }));
  const kept = rows.value.filter((row) => row.action !== "drop").length;
  store.askConfirm({
    title: t("gitInteractiveRebaseConfirmTitle"),
    description: t("gitRebaseConfirmDesc", {
      n: kept,
      base: props.base.slice(0, 8),
    }),
    confirmLabel: t("gitRebaseStart"),
    danger: true,
    onConfirm: () => applyRebase(plan),
  });
}

function requestClose() {
  if (applying.value) return;
  emit("close");
}
</script>

<template>
  <div
    class="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="requestClose"
    @keydown.esc.stop="requestClose"
  >
    <div
      ref="dialogRef"
      tabindex="-1"
      class="w-[760px] max-w-[94vw] max-h-[86vh] rounded-xl border shadow-2xl overflow-hidden flex flex-col outline-none"
      style="background: var(--bg-surface); border-color: var(--border)"
      data-guide-dialog="git-rebase"
      data-guide-control="view-git-rebase-modal"
    >
      <div
        class="px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <div class="flex items-center gap-2 min-w-0">
          <span class="text-sm font-semibold truncate">{{ t("gitRebaseTitle") }}</span>
          <span class="font-mono-code text-[11px]" style="color: var(--text-muted)">
            {{ base.slice(0, 8) }}
          </span>
        </div>
        <button
          type="button"
          class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-40 disabled:cursor-default"
          :disabled="applying"
          :title="t('close')"
          @click="requestClose"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <div class="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
        <p class="m-0 text-[11px]" style="color: var(--text-muted)">
          {{ t("gitInteractiveRebaseDesc", { base: base.slice(0, 8) }) }}
        </p>

        <div class="space-y-2">
          <div
            v-for="(row, index) in rows"
            :key="row.id"
            class="rounded-lg border p-2.5 space-y-2"
            style="border-color: var(--border-subtle); background: var(--bg-window)"
          >
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-mono-code text-[11px]" style="color: var(--text-muted)">
                {{ row.id.slice(0, 8) }}
              </span>
              <span class="flex-1 min-w-0 truncate font-medium">{{ row.subject }}</span>
              <button
                type="button"
                class="p-1 rounded border disabled:opacity-30 disabled:cursor-default"
                style="border-color: var(--border); color: var(--text-secondary)"
                :title="t('gitRebaseMoveUp')"
                :disabled="applying || index === 0"
                @click="moveRow(index, -1)"
              >
                <ArrowUp class="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                class="p-1 rounded border disabled:opacity-30 disabled:cursor-default"
                style="border-color: var(--border); color: var(--text-secondary)"
                :title="t('gitRebaseMoveDown')"
                :disabled="applying || index === rows.length - 1"
                @click="moveRow(index, 1)"
              >
                <ArrowDown class="w-3.5 h-3.5" />
              </button>
              <select
                class="h-7 px-1.5 rounded-md border text-[11px] outline-none disabled:opacity-50"
                style="background: var(--bg-surface); border-color: var(--border); color: var(--text-secondary)"
                :aria-label="t('gitRebaseActionLabel')"
                :value="row.action"
                :disabled="applying"
                @change="changeAction(index, ($event.target as HTMLSelectElement).value)"
              >
                <option v-for="option in actionOptions" :key="option.value" :value="option.value">
                  {{ option.label }}
                </option>
              </select>
            </div>
            <div
              v-if="row.action === 'reword' || row.action === 'squash'"
              class="space-y-1"
            >
              <label class="block text-[11px]" style="color: var(--text-secondary)">
                {{
                  row.action === "reword"
                    ? t("gitRebaseMessageLabel")
                    : t("gitRebaseSquashMessageLabel")
                }}
              </label>
              <textarea
                v-model="row.message"
                rows="2"
                :disabled="applying"
                class="w-full rounded-md border p-2 font-mono-code text-[11px] leading-[1.5] outline-none resize-y disabled:opacity-60"
                style="background: var(--bg-surface); border-color: var(--border); color: var(--text-primary)"
              />
            </div>
          </div>
        </div>

        <div
          v-if="issueMessage"
          class="text-[11px] text-danger"
          data-guide-surface="error"
        >
          {{ issueMessage }}
        </div>
        <div
          v-if="error"
          class="rounded-lg border p-2.5 text-xs text-danger whitespace-pre-wrap leading-relaxed"
          style="border-color: var(--danger); background: var(--bg-window)"
          data-guide-surface="error"
          :data-guide-error="error"
        >
          {{ error }}
        </div>
      </div>

      <div
        class="px-4 py-3 border-t flex items-center justify-end gap-2 shrink-0"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <button
          type="button"
          class="px-3 py-1.5 rounded-md text-xs font-medium border disabled:opacity-40 disabled:cursor-default"
          style="border-color: var(--border)"
          :disabled="applying"
          @click="requestClose"
        >
          {{ t("cancel") }}
        </button>
        <button
          type="button"
          class="px-3.5 py-1.5 rounded-md text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-default"
          style="background: var(--accent)"
          :disabled="applying || Boolean(issue)"
          @click="startRebase"
        >
          <Loader2 v-if="applying" class="w-3.5 h-3.5 animate-spin" />
          <AlertTriangle v-else-if="issue" class="w-3.5 h-3.5" />
          <span>{{ t("gitRebaseStart") }}</span>
        </button>
      </div>
    </div>
  </div>
</template>
