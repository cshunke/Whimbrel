<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { Cloud, GitBranch, GitMerge, GitPullRequestArrow, Search, X } from "lucide-vue-next";
import type { GitManageRequest, GitRefs, GitStatus } from "@/lib/git";
import { useI18n } from "@/lib/i18n";
import { useWorkspaceStore } from "@/stores/workspace";

const props = defineProps<{
  mode: "merge" | "rebase" | null;
  status: GitStatus;
  refs: GitRefs;
  disabled: boolean;
}>();
const emit = defineEmits<{
  manage: [request: GitManageRequest];
  close: [];
}>();

const store = useWorkspaceStore();
const { t } = useI18n();

const query = ref("");
const target = ref("");
const noFF = ref(false);
const searchRef = ref<HTMLInputElement | null>(null);

watch(
  () => props.mode,
  (next) => {
    if (next) {
      query.value = "";
      target.value = "";
      noFF.value = false;
      nextTick(() => searchRef.value?.focus());
    }
  }
);
watch(() => props.status.branch, () => emit("close"));

const allOptions = computed(() => [
  ...props.refs.local
    .filter((name) => name !== props.status.branch)
    .map((name) => ({ kind: "local" as const, name, ref: `refs/heads/${name}` })),
  ...props.refs.remote.map((name) => ({ kind: "remote" as const, name, ref: `refs/remotes/${name}` })),
]);

const filteredOptions = computed(() => {
  const q = query.value.trim().toLowerCase();
  const list = q ? allOptions.value.filter((item) => item.name.toLowerCase().includes(q)) : allOptions.value;
  return list.slice(0, 120);
});

const selected = computed(() => allOptions.value.find((item) => item.ref === target.value));
const dirty = computed(() => props.status.files.some((file) => file.index !== "?"));
const blocked = computed(() => props.disabled || !props.status.head || !props.status.branch || !!props.refs.operation);
const isMerge = computed(() => props.mode === "merge");
const actionTitle = computed(() => (isMerge.value ? t("gitMerge") : t("gitRebase")));

function submit() {
  const { head, branch } = props.status;
  const action = props.mode;
  const source = selected.value;
  if (!head || !branch || !source || !action || dirty.value || blocked.value) return;
  const forceCommit = action === "merge" && noFF.value;
  store.askConfirm({
    title: isMerge.value
      ? t("gitMergeConfirmTitle", { source: source.name, branch })
      : t("gitRebaseConfirmTitle", { branch, source: source.name }),
    description: isMerge.value
      ? forceCommit
        ? t("gitMergeNoFfDesc")
        : t("gitMergeFfDesc")
      : t("gitRebaseDesc", { branch, source: source.name }),
    danger: !isMerge.value,
    confirmLabel: actionTitle.value,
    onConfirm: () => {
      if (
        blocked.value ||
        dirty.value ||
        head !== props.status.head ||
        branch !== props.status.branch ||
        selected.value?.ref !== source.ref
      ) {
        store.notify("error", t("gitRepoChangedBranches"));
        return;
      }
      emit("close");
      emit("manage", {
        action,
        target: source.ref,
        expectedHead: head,
        value: forceCommit ? "no-ff" : undefined,
      });
    },
  });
}
</script>

<template>
  <div
    v-if="mode"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="emit('close')"
  >
    <form
      class="w-[500px] max-w-[92vw] max-h-[82vh] rounded-xl border shadow-2xl flex flex-col overflow-hidden text-xs"
      style="background: var(--bg-surface); border-color: var(--border)"
      @submit.prevent="submit"
    >
      <div
        class="px-4 py-3 border-b flex items-center justify-between gap-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <div class="flex items-center gap-2 min-w-0">
          <GitMerge v-if="isMerge" class="size-4 shrink-0" style="color: var(--accent)" />
          <GitPullRequestArrow v-else class="size-4 shrink-0" style="color: var(--accent)" />
          <span class="text-sm font-semibold truncate">
            {{
              isMerge
                ? t("gitMergeInto", { branch: status.branch || "" })
                : t("gitRebaseOntoEllipsis", { branch: status.branch || "" })
            }}
          </span>
        </div>
        <button
          type="button"
          class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
          :aria-label="t('close')"
          @click="emit('close')"
        >
          <X class="size-4" />
        </button>
      </div>

      <div class="p-4 flex flex-col gap-3 min-h-0 flex-1 overflow-hidden">
        <p v-if="dirty" class="px-2.5 py-2 rounded-md bg-amber-500/12 text-amber-700 dark:text-amber-300" role="status">
          {{ t("gitCommitOrStashFirst") }}
        </p>

        <label
          class="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
          style="background: var(--bg-window); border-color: var(--border)"
        >
          <Search class="size-3.5 shrink-0" style="color: var(--text-muted)" />
          <input
            ref="searchRef"
            v-model="query"
            type="search"
            class="w-full min-w-0 outline-none bg-transparent"
            :placeholder="t('gitFilterBranchesPlaceholder')"
          />
        </label>

        <div
          class="flex-1 min-h-[180px] max-h-64 overflow-y-auto rounded-lg border divide-y"
          style="background: var(--bg-window); border-color: var(--border)"
        >
          <p v-if="!filteredOptions.length" class="p-4 text-center" style="color: var(--text-muted)">
            {{
              allOptions.length
                ? t("gitNoMatchingBranches")
                : t("gitNoOtherBranches")
            }}
          </p>
          <button
            v-for="item in filteredOptions"
            :key="item.ref"
            type="button"
            class="w-full px-3 py-2 flex items-center gap-2 text-left transition-colors"
            :style="
              target === item.ref
                ? 'background: var(--bg-selected); color: var(--accent)'
                : 'border-color: var(--border-subtle)'
            "
            @click="target = item.ref"
          >
            <GitBranch v-if="item.kind === 'local'" class="size-3.5 shrink-0" />
            <Cloud v-else class="size-3.5 shrink-0 opacity-75" />
            <span class="truncate font-mono-code flex-1" :title="item.name">{{ item.name }}</span>
            <span class="text-[11px] shrink-0" style="color: var(--text-muted)">
              {{ item.kind === "local" ? t("gitLocalTag") : t("gitRemoteTag") }}
            </span>
          </button>
        </div>

        <label v-if="isMerge" class="flex items-center gap-2 cursor-pointer select-none">
          <input v-model="noFF" type="checkbox" style="accent-color: var(--accent)" />
          <span>{{ t("gitMergeNoFfLabel") }}</span>
        </label>
      </div>

      <div
        class="px-4 py-3 border-t flex items-center justify-end gap-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <button
          type="button"
          class="px-3 py-1.5 rounded-md font-medium border hover:bg-black/5 dark:hover:bg-white/5"
          style="border-color: var(--border)"
          @click="emit('close')"
        >
          {{ t("cancel") }}
        </button>
        <button
          type="submit"
          class="px-3.5 py-1.5 rounded-md font-medium text-white disabled:opacity-40"
          style="background: var(--accent)"
          :disabled="blocked || !selected || dirty"
        >
          {{ actionTitle }}…
        </button>
      </div>
    </form>
  </div>
</template>
