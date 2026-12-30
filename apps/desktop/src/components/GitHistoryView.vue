<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { usePreview } from "@/lib/useGitPreview";
import { parseCommitRefs, splitFilePath, type RefPill } from "@/lib/gitRefs";
import {
  Cloud, Copy, Ellipsis, FileClock, GitBranch, GitCommitHorizontal, GitPullRequestArrow,
  History, Loader2, RotateCcw, Search, Sparkles, Tag, Undo2, X,
} from "lucide-vue-next";
import {
  DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuPortal,
  DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger,
  SplitterGroup, SplitterPanel, SplitterResizeHandle,
} from "reka-ui";
import {
  git,
  type GitCommit,
  type GitManageRequest,
  type GitRebaseCommit,
  type GitRefs,
  type GitStatus,
} from "@/lib/git";
import { layoutHistory } from "@/lib/gitGraph";
import { computeVirtualWindow } from "@/lib/virtualWindow";
import { useI18n } from "@/lib/i18n";
import { useWorkspaceStore } from "@/stores/workspace";
import DiffViewer from "./DiffViewer.vue";
import FileTypeIcon from "./FileTypeIcon.vue";
import GitRebaseModal from "./GitRebaseModal.vue";

const props = defineProps<{
  path: string;
  status: GitStatus;
  disabled: boolean;
  refFilter: string;
  fileFilter?: string;
  refs?: GitRefs;
}>();
const emit = defineEmits<{
  clearRef: [];
  clearFile: [];
  selectFileHistory: [filePath: string];
  createTag: [payload: { name: string; commit: string; message?: string }];
  manage: [request: GitManageRequest];
}>();
const store = useWorkspaceStore();
const { t } = useI18n();
let disposed = false;
const HIST_ROW_HEIGHT = 32;
const HIST_OVERSCAN = 20;
const HIST_VIRTUAL_THRESHOLD = 100;
const histScrollEl = ref<HTMLElement | null>(null);
const histScrollTop = ref(0);
const histViewportH = ref(360);
let histScrollRaf = 0;
let histResizeObs: ResizeObserver | null = null;

function onHistScroll(e: Event) {
  const el = e.target as HTMLElement | null;
  if (!el || histScrollRaf) return;
  histScrollRaf = requestAnimationFrame(() => {
    histScrollRaf = 0;
    histScrollTop.value = el.scrollTop;
    if (el.clientHeight > 0) histViewportH.value = el.clientHeight;
  });
}

watch(histScrollEl, (el) => {
  histResizeObs?.disconnect();
  histResizeObs = null;
  if (!el) return;
  if (el.clientHeight > 0) histViewportH.value = el.clientHeight;
  if (typeof ResizeObserver !== "undefined") {
    histResizeObs = new ResizeObserver(() => {
      if (el.clientHeight > 0) histViewportH.value = el.clientHeight;
    });
    histResizeObs.observe(el);
  }
});

onBeforeUnmount(() => {
  disposed = true;
  if (histScrollRaf) cancelAnimationFrame(histScrollRaf);
  if (searchTimer) clearTimeout(searchTimer);
  histResizeObs?.disconnect();
  store.setLocalModal("git-tag", false);
  store.setLocalModal("git-rebase", false);
});

const allBranches = ref(false);
const query = ref("");
const searchMode = ref<"message" | "author" | "code">("message");
const appliedQuery = ref("");
let searchTimer: ReturnType<typeof setTimeout> | null = null;
watch(query, (value) => {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    searchTimer = null;
    appliedQuery.value = value.trim();
  }, 250);
});
function submitSearch() {
  if (searchTimer) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
  appliedQuery.value = query.value.trim();
}
const searchLabel = computed(() => t("gitHistorySearchPlaceholder"));
const refName = computed(() => props.refFilter.replace(/^refs\/(heads|remotes|tags)\//, ""));
const pageSize = computed(() => Math.max(20, Math.min(500, store.config.settings.defaultLogLimit || 100)));

const selectedCommit = ref("");
const selectedFile = ref("");
const refsSignature = computed(() =>
  JSON.stringify([props.refs?.local ?? [], props.refs?.remote ?? [], props.refs?.tags ?? []])
);
const history = shallowRef<GitCommit[]>([]);
const historyLoading = ref(false);
const loadingMore = ref(false);
const hasMore = ref(false);
let loadSeq = 0;

async function fetchHistory(append = false) {
  const seq = ++loadSeq;
  const skip = append ? history.value.length : 0;
  const limit = pageSize.value;
  if (append) loadingMore.value = true;
  else historyLoading.value = true;
  try {
    const batch = await git.history(
      props.path,
      allBranches.value,
      props.refFilter || undefined,
      props.fileFilter || undefined,
      limit,
      skip,
      appliedQuery.value || undefined,
      appliedQuery.value ? searchMode.value : undefined
    );
    if (disposed || seq !== loadSeq) return;
    history.value = append ? [...history.value, ...batch] : batch;
    if (!append && selectedCommit.value && !batch.some((commit) => commit.id === selectedCommit.value)) {
      selectedCommit.value = "";
      selectedFile.value = "";
    }
    hasMore.value = batch.length >= limit;
  } catch (error) {
    if (!disposed && seq === loadSeq) store.handleError(error);
  } finally {
    if (!disposed && seq === loadSeq) {
      historyLoading.value = false;
      loadingMore.value = false;
    }
  }
}

watch(
  [
    () => props.path,
    () => props.refFilter,
    () => props.fileFilter,
    allBranches,
    () => props.status.head,
    () => props.status.branch,
    () => store.gitRefreshKey,
    refsSignature,
    appliedQuery,
    searchMode,
  ],
  ([p, r, f, a], [prevP, prevR, prevF, prevA]) => {
    if (p !== prevP || r !== prevR || f !== prevF || a !== prevA) {
      selectedCommit.value = "";
      selectedFile.value = "";
    }
    void fetchHistory(false);
  },
  { immediate: true }
);

const rebaseTarget = ref<{
  base: string;
  expectedHead: string;
  commits: GitRebaseCommit[];
} | null>(null);
let rebaseSeq = 0;
watch(rebaseTarget, (target) => {
  store.setLocalModal("git-rebase", Boolean(target), () => {
    rebaseTarget.value = null;
  });
});
function canInteractiveRebase(commit: GitCommit): boolean {
  if (props.disabled) return false;
  if (allBranches.value || props.refFilter) return false;
  const head = props.status.head;
  if (!head || !props.status.branch) return false;
  if (commit.parents.length > 1) return false;
  if (commit.id === head) return false;
  if (props.status.files.some((file) => file.index !== "?")) return false;
  return true;
}
async function openInteractiveRebase(commit: GitCommit) {
  if (!canInteractiveRebase(commit) || !props.status.head) return;
  const head = props.status.head;
  const path = props.path;
  const seq = ++rebaseSeq;
  try {
    const commits = await git.rebasePlan(path, commit.id, head);
    if (disposed || seq !== rebaseSeq || props.path !== path) return;
    if (commits.length === 0) {
      store.notify("error", t("gitRebaseIssueEmpty"));
      return;
    }
    rebaseTarget.value = { base: commit.id, expectedHead: head, commits };
  } catch (error) {
    if (!disposed && seq === rebaseSeq) store.handleError(error);
  }
}

const tagModal = ref<{ commit: string; name: string; message: string } | null>(null);
const tagOverlayRef = ref<HTMLElement | null>(null);
watch(tagModal, (modal) => {
  store.setLocalModal("git-tag", Boolean(modal), () => {
    tagModal.value = null;
  });
  if (modal) nextTick(() => tagOverlayRef.value?.focus());
});
function openTagModal(commit: string) {
  tagModal.value = { commit, name: "", message: "" };
}
function submitTagModal() {
  const dlg = tagModal.value;
  if (!dlg || !dlg.name.trim()) return;
  emit("createTag", {
    name: dlg.name.trim(),
    commit: dlg.commit,
    message: dlg.message.trim() || undefined,
  });
  tagModal.value = null;
}

const remoteNames = computed(() => {
  const names = new Set<string>();
  for (const full of props.refs?.remote ?? []) {
    const idx = full.indexOf("/");
    if (idx > 0) names.add(full.slice(0, idx));
  }
  return [...names];
});

const graph = computed(() => {
  const entries = history.value ?? [];
  const visible = new Set(entries.map((entry) => entry.id));
  const searching = appliedQuery.value.length > 0;
  // During search, hidden parents must not leave dangling lanes through unrelated matches.
  return layoutHistory(
    entries.map((commit) => ({
      commit,
      pills: parseCommitRefs(commit.refs, remoteNames.value),
      id: commit.id,
      parents: searching ? commit.parents.filter((id) => visible.has(id)) : commit.parents,
    }))
  );
});

const graphWidth = computed(() => 10 + 14 * Math.max(1, ...graph.value.map((row) => row.width)));
const graphWindow = computed(() =>
  computeVirtualWindow(
    graph.value.length,
    histScrollTop.value,
    histViewportH.value,
    HIST_ROW_HEIGHT,
    HIST_OVERSCAN,
    HIST_VIRTUAL_THRESHOLD
  )
);
const visibleGraph = computed(() =>
  graph.value.slice(graphWindow.value.start, graphWindow.value.end)
);
const laneX = (column: number) => 12 + column * 14;
const colors = ["var(--accent)", "var(--tok-number)", "var(--tok-string)", "var(--tok-keyword)", "var(--danger)"];
const laneColor = (index: number) => colors[index % colors.length];
const activeRow = computed(
  () => graph.value.find((row) => row.entry.id === selectedCommit.value) ?? graph.value[0]
);
const commitId = computed(() => activeRow.value?.entry.id);
const activeCommit = computed(() => activeRow.value?.entry.commit ?? null);
const activePills = computed(() => activeRow.value?.entry.pills ?? []);

const { data: files, pending: filesLoading } = usePreview(() =>
  commitId.value ? git.commitFiles(props.path, commitId.value) : null
);
const file = computed(() => (files.value?.includes(selectedFile.value) ? selectedFile.value : files.value?.[0]));
const showFileList = computed(() => (files.value?.length ?? 0) > 1);
const { data: diff, pending: diffLoading } = usePreview(
  () =>
    commitId.value && file.value
      ? git.diff(
          props.path,
          { source: "commit", commit: commitId.value, file: file.value },
          store.config.settings.diffIgnoreWhitespace
        )
      : null,
  { keepKey: () => (commitId.value && file.value ? `${commitId.value}:${file.value}` : null) }
);

const menuId = ref("");
const pointer = shallowRef<{ getBoundingClientRect: () => DOMRect }>();
watch(graph, () => { menuId.value = ""; });
function openMenu(id: string, event?: MouseEvent) {
  const point = event && (event.clientX || event.clientY) ? new DOMRect(event.clientX, event.clientY) : null;
  pointer.value = point ? { getBoundingClientRect: () => point } : undefined;
  selectedCommit.value = menuId.value = id;
}

async function copyHash(id: string) {
  const path = props.path;
  try {
    await navigator.clipboard.writeText(id);
    if (!disposed && props.path === path) store.notify("success", t("gitCommitHashCopied"));
  } catch (error) {
    if (!disposed && props.path === path) store.handleError(error);
  }
}

function formatDateTime(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace("T", " ");
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function pillClass(pill: RefPill): string {
  if (pill.kind === "head") return "pill pill-head";
  if (pill.kind === "local") return "pill pill-local";
  if (pill.kind === "tag") return "pill pill-tag";
  return "pill pill-remote";
}

const actions = computed(() => [
  { action: "checkoutCommit", icon: GitCommitHorizontal, danger: false, name: t("gitCheckoutDetached"), description: t("gitCheckoutDetachedDesc") },
  { action: "cherryPick", icon: GitPullRequestArrow, danger: false, name: t("gitCherryPick"), description: t("gitCherryPickDesc") },
  { action: "revert", icon: Undo2, danger: false, name: t("gitRevertCommit"), description: t("gitRevertCommitDesc") },
  { action: "resetSoft", icon: RotateCcw, danger: true, name: t("gitResetSoft"), description: t("gitResetSoftDesc") },
  { action: "resetMixed", icon: RotateCcw, danger: true, name: t("gitResetMixed"), description: t("gitResetMixedDesc") },
] as const);

type CommitAction = (typeof actions.value)[number];
function unavailable(item: CommitAction, commit: GitCommit) {
  return (
    props.disabled ||
    !props.status.head ||
    (commit.parents.length > 1 && (item.action === "cherryPick" || item.action === "revert"))
  );
}
function confirmAction(item: CommitAction, commit: GitCommit) {
  if (disposed || unavailable(item, commit)) return;
  const { path, status } = props;
  const { head, branch } = status;
  const target = commit.id;
  store.askConfirm({
    title: `${item.name} · ${target.slice(0, 8)}`,
    description: `${branch ?? "HEAD"} · ${head?.slice(0, 8)} → ${target.slice(0, 8)}\n${commit.subject || t("noCommitMessage")}\n\n${item.description}`,
    confirmLabel: item.name,
    danger: item.action === "resetSoft" || item.action === "resetMixed",
    onConfirm: () => {
      if (disposed || props.path !== path) return;
      if (
        unavailable(item, commit) ||
        props.status !== status ||
        props.status.head !== head ||
        props.status.branch !== branch ||
        commitId.value !== target
      ) {
        store.notify("error", t("gitRepoOrSelectionChanged"));
        return;
      }
      emit("manage", { action: item.action, target, ...(head ? { expectedHead: head } : {}) });
    },
  });
}
</script>

<template>
  <div
    class="history flex flex-col flex-1 h-full min-w-0 min-h-0 overflow-hidden text-xs"
    data-guide-view="git-history"
  >
    <div
      class="toolbar flex flex-wrap items-center gap-2 px-3 py-1.5 border-b"
      data-guide-control="control-git-history-search"
    >
      <label class="search flex flex-1 min-w-40 items-center gap-2 rounded-md border px-2 py-1">
        <Search class="size-3.5 shrink-0 muted" />
        <input
          v-model="query"
          type="search"
          class="w-full min-w-0 outline-none bg-transparent"
          :placeholder="searchLabel"
          :aria-label="searchLabel"
          @keydown.enter.prevent="submitSearch"
        />
      </label>
      <select
        v-model="searchMode"
        class="scope rounded-md border px-1.5 py-1 outline-none"
        :aria-label="t('gitHistorySearchModeLabel')"
        :title="t('gitHistorySearchModeLabel')"
      >
        <option value="message">{{ t("gitHistorySearchModeMessage") }}</option>
        <option value="author">{{ t("gitHistorySearchModeAuthor") }}</option>
        <option value="code">{{ t("gitHistorySearchModeCode") }}</option>
      </select>
      <button
        v-if="fileFilter"
        class="chip flex items-center gap-1 max-w-[40%] rounded px-2 py-1"
        :title="fileFilter"
        :aria-label="`${t('gitClearFileFilter')} ${fileFilter}`"
        @click="emit('clearFile')"
      >
        <FileClock class="size-3.5 shrink-0" />
        <span class="truncate font-mono-code">{{ splitFilePath(fileFilter).name }}</span>
        <X class="size-3.5 shrink-0" />
      </button>
      <button
        v-if="refFilter"
        class="chip flex items-center gap-1 max-w-[40%] rounded px-2 py-1"
        :title="refFilter"
        :aria-label="`${t('gitClearRefFilter')} ${refName}`"
        @click="emit('clearRef')"
      >
        <component :is="refFilter.startsWith('refs/tags/') ? Tag : GitBranch" class="size-3.5 shrink-0" />
        <span class="truncate">{{ refName }}</span>
        <X class="size-3.5 shrink-0" />
      </button>
      <div v-else class="flex rounded-md border overflow-hidden" role="group" :aria-label="t('gitHistoryScope')">
        <button class="scope px-2 py-1" :aria-pressed="!allBranches" @click="allBranches = false">{{ t("gitCurrentBranch") }}</button>
        <button class="scope px-2 py-1" :aria-pressed="allBranches" @click="allBranches = true">{{ t("gitAllBranches") }}</button>
      </div>
      <span v-if="historyLoading" class="flex items-center gap-1.5 muted" role="status">
        <Loader2 class="size-3.5 animate-spin" />
        <span>{{ t("gitHistoryLoading") }}</span>
      </span>
    </div>

    <SplitterGroup direction="vertical" class="flex-1 min-h-0">
      <SplitterPanel :default-size="40" :min-size="18">
        <div
          ref="histScrollEl"
          class="h-full overflow-auto pane-isolated"
          :aria-busy="historyLoading"
          @scroll.passive="onHistScroll"
        >
          <div
            v-if="!graph.length"
            class="p-4 text-center muted flex flex-col items-center gap-2"
            role="status"
            data-guide-surface="empty-state"
          >
            <span>{{ historyLoading ? t("gitHistoryLoading") : t("noLogEntries") }}</span>
          </div>
          <div v-else :style="{ minWidth: graphWidth + 415 + 'px' }">
            <div v-if="graphWindow.topPad > 0" :style="{ height: graphWindow.topPad + 'px' }" aria-hidden="true" />
            <div
              v-for="{ entry: { commit, pills }, column, color, incoming, edges } in visibleGraph"
              :key="commit.id"
              class="row flex items-center"
              :class="{ selected: commit.id === commitId }"
              @contextmenu.prevent="openMenu(commit.id, $event)"
              @keydown.shift.f10.prevent="openMenu(commit.id)"
              @keydown.context-menu.prevent="openMenu(commit.id)"
            >
              <button
                class="flex flex-1 min-w-0 items-center gap-2.5 text-left"
                :title="commit.subject"
                :aria-pressed="commit.id === commitId"
                @click="selectedCommit = commit.id"
              >
                <svg :width="graphWidth" height="32" class="shrink-0" fill="none" stroke-width="2" aria-hidden="true">
                  <path v-if="incoming" :d="`M${laneX(column)} 0V16`" :stroke="laneColor(color)" />
                  <path
                    v-for="(edge, index) in edges"
                    :key="index"
                    :stroke="laneColor(edge.color)"
                    :d="`M${laneX(edge.from)} ${edge.from === column ? 16 : 0}V16 C${laneX(edge.from)} 25 ${laneX(edge.to)} 23 ${laneX(edge.to)} 32`"
                  />
                  <circle
                    :cx="laneX(column)"
                    cy="16"
                    r="4.5"
                    :stroke="laneColor(color)"
                    :fill="commit.parents.length > 1 ? 'var(--bg-surface)' : laneColor(color)"
                  />
                </svg>

                <span class="flex flex-1 min-w-0 items-center gap-1.5">
                  <span v-if="pills.length" class="flex items-center gap-1 shrink-0 max-w-[44%] overflow-hidden">
                    <span
                      v-for="(pill, idx) in pills.slice(0, 3)"
                      :key="idx"
                      :class="pillClass(pill)"
                      :title="pill.title"
                    >
                      <Tag v-if="pill.kind === 'tag'" class="size-2.5 shrink-0" />
                      <Cloud v-else-if="pill.kind === 'remote'" class="size-2.5 shrink-0 opacity-75" />
                      <span class="truncate">{{ pill.label }}</span>
                      <Cloud v-if="pill.synced" class="size-2.5 shrink-0 opacity-80" />
                    </span>
                    <span
                      v-if="pills.length > 3"
                      class="pill pill-remote"
                      :title="pills.slice(3).map((p) => p.title).join(', ')"
                    >
                      +{{ pills.length - 3 }}
                    </span>
                  </span>
                  <span class="truncate font-medium">{{ commit.subject || t("noCommitMessage") }}</span>
                </span>

                <span class="truncate muted w-[14%]" :title="commit.author">{{ commit.author }}</span>
                <time class="muted tabular-nums shrink-0" :title="formatDateTime(commit.date)" :datetime="commit.date">
                  {{ commit.date.slice(0, 10) }}
                </time>
                <span class="font-mono-code muted shrink-0" :title="commit.id">{{ commit.id.slice(0, 8) }}</span>
                <span v-if="commit.parents.length" class="sr-only">
                  {{ t("gitParents") }} {{ commit.parents.map((id) => id.slice(0, 8)).join(", ") }}
                </span>
              </button>
              <DropdownMenuRoot :open="menuId === commit.id" @update:open="$event ? openMenu(commit.id) : (menuId = '')">
                <DropdownMenuTrigger class="trigger mx-1 p-1 rounded" :aria-label="`${t('gitCommitActions')} ${commit.id.slice(0, 8)}`">
                  <Ellipsis class="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuPortal v-if="menuId === commit.id">
                  <DropdownMenuContent class="git-history-menu p-1.5 rounded-xl shadow-2xl text-xs" :reference="pointer" align="end" :collision-padding="8">
                    <DropdownMenuLabel class="px-2.5 py-1 text-[11px] font-mono-code" style="color: var(--text-muted)">
                      {{ commit.id.slice(0, 8) }}
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator class="my-1 border-t" style="border-color: var(--border-subtle)" />
                    <DropdownMenuItem class="git-history-menu-item" @select="copyHash(commit.id)">
                      <Copy class="size-3.5 shrink-0 opacity-70" />
                      <span>{{ t("gitCopyFullHash") }}</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      class="git-history-menu-item"
                      :disabled="disabled"
                      @select="openTagModal(commit.id)"
                    >
                      <Tag class="size-3.5 shrink-0 opacity-70" />
                      <span>{{ t("gitCreateTagEllipsis") }}</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      class="git-history-menu-item"
                      data-guide-control="op-git-interactive-rebase"
                      :disabled="!canInteractiveRebase(commit)"
                      @select="openInteractiveRebase(commit)"
                    >
                      <History class="size-3.5 shrink-0 opacity-70" />
                      <span>{{ t("gitInteractiveRebaseEllipsis") }}</span>
                    </DropdownMenuItem>
                    <DropdownMenuSeparator class="my-1 border-t" style="border-color: var(--border-subtle)" />
                    <template v-for="(item, idx) in actions" :key="item.action">
                      <DropdownMenuSeparator v-if="idx === 3" class="my-1 border-t" style="border-color: var(--border-subtle)" />
                      <DropdownMenuItem
                        class="git-history-menu-item"
                        :class="{ 'git-history-menu-danger': item.danger }"
                        :disabled="unavailable(item, commit)"
                        @select="confirmAction(item, commit)"
                      >
                        <component :is="item.icon" class="size-3.5 shrink-0 opacity-75" />
                        <span>{{ item.name }}…</span>
                      </DropdownMenuItem>
                    </template>
                  </DropdownMenuContent>
                </DropdownMenuPortal>
              </DropdownMenuRoot>
            </div>
            <div v-if="graphWindow.bottomPad > 0" :style="{ height: graphWindow.bottomPad + 'px' }" aria-hidden="true" />
            <div v-if="hasMore" class="p-2 text-center border-t">
              <button
                type="button"
                class="copy-hash px-3 py-1 rounded-md text-xs font-medium disabled:opacity-45"
                :disabled="loadingMore"
                @click="fetchHistory(true)"
              >
                {{ loadingMore ? t("gitHistoryLoading") : t("gitLoadMoreCommits") }}
              </button>
            </div>
          </div>
        </div>
      </SplitterPanel>

      <SplitterResizeHandle class="handle h-1" :aria-label="t('gitResizeHistoryHeight')" />

      <SplitterPanel :default-size="60" :min-size="25">
        <SplitterGroup :key="showFileList ? 'with-files' : 'single-file'" direction="horizontal">
          <SplitterPanel
            v-if="showFileList"
            :default-size="18"
            :min-size="12"
            :max-size="36"
            class="flex flex-col min-w-0"
          >
            <h2 class="toolbar flex items-center gap-2 px-3 h-8 shrink-0 border-b font-semibold text-[11.5px]">
              <span class="truncate">{{ filesLoading ? t("running") : t("filesCount", { n: files?.length ?? 0 }) }}</span>
              <span v-if="commitId" class="font-mono-code muted ml-auto" :title="commitId">{{ commitId.slice(0, 8) }}</span>
            </h2>
            <div class="flex-1 overflow-auto">
              <div
                v-for="filePath in files"
                :key="filePath"
                class="group/cf row flex items-center gap-1 w-full px-2 py-1.5"
                :class="{ selected: filePath === file }"
              >
                <button
                  type="button"
                  class="flex items-center gap-2 flex-1 min-w-0 text-left"
                  :title="filePath"
                  :aria-pressed="filePath === file"
                  @click="selectedFile = filePath"
                >
                  <FileTypeIcon :name="filePath" :size="14" />
                  <span class="min-w-0 flex-1 leading-tight">
                    <span class="block truncate font-medium">{{ splitFilePath(filePath).name }}</span>
                    <span v-if="splitFilePath(filePath).dir" class="block truncate text-[10.5px] muted">
                      {{ splitFilePath(filePath).dir }}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  class="opacity-0 group-hover/cf:opacity-100 focus:opacity-100 p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0 muted"
                  :title="t('gitFileHistory')"
                  :aria-label="`${t('gitFileHistory')} ${filePath}`"
                  @click.stop="emit('selectFileHistory', filePath)"
                >
                  <History class="size-3.5" />
                </button>
              </div>
            </div>
          </SplitterPanel>

          <SplitterResizeHandle
            v-if="showFileList"
            class="handle w-1"
            :aria-label="t('gitResizeFileListWidth')"
          />

          <SplitterPanel
            :default-size="showFileList ? 82 : 100"
            :min-size="showFileList ? 55 : 100"
            class="flex flex-col min-w-0 min-h-0"
          >
            <!-- Compact Commit Details Header -->
            <div v-if="activeCommit" class="commit-meta px-3 py-2 border-b shrink-0 select-text">
              <div class="flex items-start justify-between gap-2">
                <div class="font-semibold text-[12.5px] leading-snug break-words min-w-0 flex-1">
                  {{ activeCommit.subject || t("noCommitMessage") }}
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    class="copy-hash inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium"
                    style="color: var(--accent)"
                    :title="t('gitAiSummarize')"
                    @click="store.summarizeAiGitCommit(activeCommit.id)"
                  >
                    <Sparkles class="size-3" />
                    <span>{{ t("gitAiSummarize") }}</span>
                  </button>
                  <button
                    type="button"
                    class="copy-hash inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono-code text-[11px]"
                    :title="t('gitCopyFullHash')"
                    @click="copyHash(activeCommit.id)"
                  >
                    <span>{{ activeCommit.id.slice(0, 8) }}</span>
                    <Copy class="size-3 opacity-70" />
                  </button>
                </div>
              </div>
              <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1 text-[11px] muted">
                <span>{{ activeCommit.author }}</span>
                <time :datetime="activeCommit.date" class="tabular-nums">{{ formatDateTime(activeCommit.date) }}</time>
                <span v-for="(pill, idx) in activePills" :key="idx" :class="pillClass(pill)" :title="pill.title">
                  <Tag v-if="pill.kind === 'tag'" class="size-2.5 shrink-0" />
                  <Cloud v-else-if="pill.kind === 'remote'" class="size-2.5 shrink-0 opacity-75" />
                  <span class="truncate">{{ pill.label }}</span>
                </span>
              </div>
              <pre
                v-if="activeCommit.body"
                class="mt-1.5 pt-1.5 border-t max-h-24 overflow-y-auto whitespace-pre-wrap font-sans text-[11.5px] leading-relaxed"
                style="color: var(--text-secondary)"
              >{{ activeCommit.body }}</pre>
            </div>

            <div class="flex-1 min-h-0">
              <DiffViewer :diff="diff" :loading="filesLoading || diffLoading" />
            </div>
          </SplitterPanel>
        </SplitterGroup>
      </SplitterPanel>
    </SplitterGroup>

    <!-- Create Tag Modal -->
    <div
      v-if="tagModal"
      ref="tagOverlayRef"
      tabindex="-1"
      class="fixed inset-0 z-[75] flex items-center justify-center bg-black/40 backdrop-blur-[1px] outline-none"
      @click.self="tagModal = null"
      @keydown.esc.stop="tagModal = null"
    >
      <form
        class="w-[420px] max-w-[92vw] rounded-xl border shadow-2xl overflow-hidden text-xs"
        style="background: var(--bg-surface); border-color: var(--border)"
        @submit.prevent="submitTagModal"
        @keydown.esc.stop="tagModal = null"
      >
        <div
          class="px-4 py-3 border-b flex items-center justify-between"
          style="background: var(--bg-window); border-color: var(--border)"
        >
          <span class="text-sm font-semibold flex items-center gap-2">
            <Tag class="size-4" style="color: var(--accent)" />
            <span>{{ t("gitCreateTag") }} · <span class="font-mono-code">{{ tagModal.commit.slice(0, 8) }}</span></span>
          </span>
          <button type="button" class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10" @click="tagModal = null">
            <X class="size-4" />
          </button>
        </div>
        <div class="p-4 space-y-3">
          <input
            v-model="tagModal.name"
            type="text"
            required
            autofocus
            :placeholder="t('gitTagNamePlaceholder')"
            class="w-full px-3 py-1.5 rounded-md border text-xs font-mono-code outline-none"
            style="background: var(--bg-window); border-color: var(--border)"
          />
          <input
            v-model="tagModal.message"
            type="text"
            :placeholder="t('gitTagMsgPlaceholder')"
            class="w-full px-3 py-1.5 rounded-md border text-xs outline-none"
            style="background: var(--bg-window); border-color: var(--border)"
          />
        </div>
        <div
          class="px-4 py-3 border-t flex justify-end gap-2"
          style="background: var(--bg-window); border-color: var(--border)"
        >
          <button
            type="button"
            class="px-3 py-1.5 rounded-md border font-medium"
            style="border-color: var(--border)"
            @click="tagModal = null"
          >
            {{ t("cancel") }}
          </button>
          <button
            type="submit"
            class="px-3.5 py-1.5 rounded-md font-medium text-white disabled:opacity-45"
            style="background: var(--accent)"
            :disabled="!tagModal.name.trim()"
          >
            {{ t("gitCreateTag") }}
          </button>
        </div>
      </form>
    </div>

    <GitRebaseModal
      v-if="rebaseTarget"
      :key="rebaseTarget.base + rebaseTarget.expectedHead"
      :path="props.path"
      :base="rebaseTarget.base"
      :expected-head="rebaseTarget.expectedHead"
      :commits="rebaseTarget.commits"
      @close="rebaseTarget = null"
    />
  </div>
</template>

<style scoped>
.history, .search { background: var(--bg-surface); }
.history * { border-color: var(--border-subtle); }
.toolbar, .commit-meta { background: var(--bg-window); }
.muted { color: var(--text-muted); }
.search:focus-within, button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.row:hover, .scope:hover, .trigger:hover, .copy-hash:hover { background: var(--bg-hover); }
.selected, .selected:hover, .chip, .scope[aria-pressed=true] {
  background: var(--bg-selected);
  color: var(--accent);
}
.copy-hash {
  color: var(--text-secondary);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
}
.pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  max-width: 9.5rem;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 500;
  line-height: 1.45;
  flex-shrink: 0;
}
.pill-head {
  background: var(--accent);
  color: var(--accent-fg);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16);
}
.pill-local {
  background: var(--bg-selected);
  color: var(--accent);
  border: 1px solid var(--border-accent);
}
.pill-remote {
  background: var(--bg-subtle);
  color: var(--text-secondary);
  border: 1px solid var(--border);
}
.pill-tag {
  background: color-mix(in srgb, var(--warning) 14%, transparent);
  color: var(--warning);
  border: 1px solid color-mix(in srgb, var(--warning) 30%, transparent);
}
.handle { flex-shrink: 0; background: var(--border-subtle); }
.handle:hover, .handle:focus-visible, .handle[data-state=drag] { background: var(--accent); }
</style>

<style>
.git-history-menu {
  z-index: 80;
  min-width: 13rem;
  max-height: var(--reka-dropdown-menu-content-available-height);
  overflow-y: auto;
  background: var(--bg-surface);
  border: 1px solid var(--border);
  color: var(--text-primary);
}
.git-history-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 6px;
  outline: none;
  cursor: pointer;
}
.git-history-menu-item[data-highlighted] {
  background: var(--bg-selected);
  color: var(--accent);
}
.git-history-menu-danger {
  color: var(--danger);
}
.git-history-menu-danger[data-highlighted] {
  background: color-mix(in srgb, var(--danger) 15%, transparent);
  color: var(--danger);
}
.git-history-menu-item[data-disabled] {
  opacity: 0.42;
  cursor: not-allowed;
}
</style>
