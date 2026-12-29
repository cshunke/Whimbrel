<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { usePreview } from "@/lib/useGitPreview";
import { splitFilePath } from "@/lib/gitRefs";
import { computeVirtualWindow, scrollTopToRevealRow } from "@/lib/virtualWindow";
import {
  resolveChangesListKey,
  resolveGitChangeSelection,
  type GitChangeEntry,
  type GitChangeSource,
  type KeyboardTargetLike,
} from "@/lib/changesKeyboard";
import {
  AlertTriangle, ArrowDown, ArrowUp, Check, CheckCircle2, ChevronDown, Copy, Download,
  FileClock, FileCode2, FolderOpen, GitBranch, GitMerge, GitPullRequestArrow, HelpCircle, History,
  Loader2, Minus, Plus, RotateCcw, X,
} from "lucide-vue-next";
import {
  DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuPortal,
  DropdownMenuRoot, DropdownMenuSeparator, DropdownMenuTrigger,
  SplitterGroup, SplitterPanel, SplitterResizeHandle,
} from "reka-ui";
import {
  git,
  type GitAction,
  type GitResolution,
  type GitManageRequest,
  type GitRefs,
  type GitRemote,
  type GitStash,
  type GitFile,
  type GitStatus,
  type GitWorktree,
} from "@/lib/git";
import GitRefsPanel from "./GitRefsPanel.vue";
import GitIntegrate from "./GitIntegrate.vue";
import GitStashPreview from "./GitStashPreview.vue";
import GitCommitModal from "./GitCommitModal.vue";
import { useI18n } from "@/lib/i18n";
import { api } from "@/lib/tauri";
import { useWorkspaceStore } from "@/stores/workspace";
import { isGitChangedCode } from "@/lib/commitSelection";
import {
  contextMenuOpenSource,
  isContextMenuKeyEvent,
  type ContextMenuOpenSource,
} from "@/lib/contextMenu";
import DiffViewer from "./DiffViewer.vue";
import FileTypeIcon from "./FileTypeIcon.vue";
import ContextMenu from "./ContextMenu.vue";
import ContextMenuItem from "./ContextMenuItem.vue";
import GuideButton from "./GuideButton.vue";
import { useGuideStore } from "@/stores/guide";

const GitConflictEditor = defineAsyncComponent(() => import("./GitConflictEditor.vue"));
const GitHistoryView = defineAsyncComponent(() => import("./GitHistoryView.vue"));
const store = useWorkspaceStore();
const guide = useGuideStore();
const { t } = useI18n();

function askGuideOperation(control: string, name: string) {
  void guide.askGuide(t("guideQuestionOperation", { name }), {
    view: "toolbar",
    control,
  });
}

function gitGuideControl(action: string): string {
  if (action === "fetch") return "op-git-fetch";
  if (action === "pull") return "op-git-pull";
  return "op-git-push";
}
// App keys the view by workspace ID. Keep every pending command bound to that repository.
const { id: wcId, path } = store.activeWc!;
let disposed = false;
function statusCodeColor(code: string): string {
  switch (code) {
    case "A":
    case "?":
      return "var(--success)";
    case "D":
      return "var(--danger)";
    case "M":
    case "T":
      return "var(--warning)";
    default:
      return "var(--accent)";
  }
}

function onListKeyDown(e: KeyboardEvent) {
  if (tab.value !== "changes" || store.anyModalOpen || store.gitConflictFile || stash.value) return;
  const target = e.target instanceof HTMLElement ? e.target : document.activeElement;
  const action = resolveChangesListKey(e.key, target as KeyboardTargetLike | null);
  if (action !== "next" && action !== "previous") return;

  const flat: GitChangeEntry[] = [];
  for (const g of groups.value) {
    for (const f of g.entries) {
      flat.push({ source: g.source, file: f.path, conflicted: f.conflicted });
    }
  }
  if (flat.length === 0) return;
  e.preventDefault();
  const next = resolveGitChangeSelection(flat, selectedChange.value, action);
  if (next) {
    selection.value = { source: next.source, file: next.file };
    revealChangeRow(next.source, next.file);
  }
}

onMounted(() => window.addEventListener("keydown", onListKeyDown));
onUnmounted(() => {
  disposed = true;
  window.removeEventListener("keydown", onListKeyDown);
  if (groupScrollRaf.working) cancelAnimationFrame(groupScrollRaf.working);
  if (groupScrollRaf.staged) cancelAnimationFrame(groupScrollRaf.staged);
  store.gitConflictFile = null;
  store.showGitCommitModal = false;
  store.gitCommitInProgress = false;
  store.gitIntegrateMode = null;
});

const tab = computed({
  get: () => store.gitTab,
  set: (v) => { store.gitTab = v; },
});
const status = shallowRef<GitStatus | null>(null);
const refs = shallowRef<GitRefs>({ local: [], remote: [], tags: [], stashes: [], operation: null });
const remotes = shallowRef<GitRemote[]>([]);
const worktrees = shallowRef<GitWorktree[]>([]);
const refFilter = ref("");
const fileFilter = ref("");
const stashId = ref("");
const stash = computed(() => refs.value.stashes.find((item) => item.id === stashId.value));
watch(
  () => store.gitSelectFileRequest,
  (req) => {
    if (!req) return;
    const match = files.value.find((f) => f.path === req.path);
    if (!match) return;
    const source: "staged" | "working" =
      staged.value.some((f) => f.path === req.path) && !working.value.some((f) => f.path === req.path)
        ? "staged"
        : "working";
    selection.value = { source, file: req.path };
  }
);

watch([() => store.gitTab, () => store.gitTabSeq], () => {
  stashId.value = "";
});

function selectRef(name: string) {
  stashId.value = "";
  refFilter.value = name;
  tab.value = "history";
}
function openFileHistory(relPath: string) {
  stashId.value = "";
  fileFilter.value = relPath;
  tab.value = "history";
}
function preview(item: GitStash) {
  stashId.value = item.id;
}
function selectTab(id: "changes" | "history" | "blame") {
  stashId.value = "";
  tab.value = id;
}

const loading = ref(true);
const action = ref<GitAction["action"] | GitManageRequest["action"] | "resolve" | "hunk" | null>(null);
const disabled = computed(() => !status.value || loading.value || !!action.value);
const operation = computed(() => refs.value.operation);
const remoteActions = computed(() => [
  { action: "fetch", icon: Download, name: t("gitFetch"), tip: t("gitFetchTip") },
  { action: "pull", icon: ArrowDown, name: t("gitPull"), tip: t("gitPullTip") },
  { action: "push", icon: ArrowUp, name: t("gitPush"), tip: status.value?.upstream || t("gitPushSetUpstreamTip") },
] as const);

let statusJson = "";
let refsJson = "";
let remotesJson = "";
let worktreesJson = "";
watch([() => store.gitRefreshKey, action], async ([refreshKey, curAction], [prevKey, prevAction], onCleanup) => {
  if (curAction) return;
  // Manual and watcher refreshes may overlap; the latest response wins.
  const isBackground = Boolean(status.value) && refreshKey !== prevKey && prevAction === curAction;
  let stale = false;
  onCleanup(() => { stale = true; });
  if (!isBackground) loading.value = true;
  try {
    const [nextStatus, nextRefs, nextRemotes, nextWorktrees] = await Promise.all([
      git.status(path),
      git.refs(path),
      git.remotes(path).catch(() => remotes.value),
      git.worktrees(path).catch(() => worktrees.value),
    ]);
    if (stale) return;
    const nextStatusJson = JSON.stringify(nextStatus);
    if (nextStatusJson !== statusJson) {
      statusJson = nextStatusJson;
      status.value = nextStatus;
    }
    store.gitChangedPaths = nextStatus.files.map((f) => f.path);
    store.updateWorkspaceSummary(wcId, {
      changed: nextStatus.files.length,
      conflicted: nextStatus.files.filter((f) => f.conflicted).length,
      ahead: nextStatus.ahead,
      behind: nextStatus.behind,
      branch: nextStatus.branch,
    });
    const nextRefsJson = JSON.stringify(nextRefs);
    if (nextRefsJson !== refsJson) {
      refsJson = nextRefsJson;
      refs.value = nextRefs;
    }
    const nextRemotesJson = JSON.stringify(nextRemotes);
    if (nextRemotesJson !== remotesJson) {
      remotesJson = nextRemotesJson;
      remotes.value = nextRemotes;
    }
    const nextWorktreesJson = JSON.stringify(nextWorktrees);
    if (nextWorktreesJson !== worktreesJson) {
      worktreesJson = nextWorktreesJson;
      worktrees.value = nextWorktrees;
    }
    if (!stash.value) stashId.value = "";
    if (
      refFilter.value &&
      ![
        ...nextRefs.local.map((name) => "refs/heads/" + name),
        ...nextRefs.remote.map((name) => "refs/remotes/" + name),
        ...nextRefs.tags.map((name) => "refs/tags/" + name),
      ].includes(refFilter.value)
    ) {
      refFilter.value = "";
    }
    if (hasConflicts.value && (nextRefs.operation || stash.value)) selectTab("changes");
  } catch (error) {
    if (!stale) {
      if (!store.gitConflictFile) status.value = null;
      store.handleError(error);
    }
  } finally {
    if (!stale) loading.value = false;
  }
}, { immediate: true });

const files = computed(() => status.value?.files ?? []);
const changed = isGitChangedCode;
const untracked = (file: GitFile) => file.index === "?" || file.worktree === "?";
const canDiscard = (file: GitFile) =>
  !file.conflicted && !untracked(file) && changed(file.worktree) && !["R", "C"].includes(file.worktree);
const conflictedFiles = computed(() => files.value.filter((file) => file.conflicted));
const hasConflicts = computed(() => conflictedFiles.value.length > 0);
const staged = computed(() =>
  files.value.filter((file) => !file.conflicted && !untracked(file) && changed(file.index))
);
const working = computed(() => [
  ...conflictedFiles.value,
  ...files.value.filter((file) => !file.conflicted && (untracked(file) || changed(file.worktree))),
]);
const FILE_ROW_HEIGHT = 36;
const FILE_OVERSCAN = 15;
const FILE_VIRTUAL_THRESHOLD = 120;
const groupScroll = ref<Record<"working" | "staged", { top: number; height: number }>>({
  working: { top: 0, height: 420 },
  staged: { top: 0, height: 320 },
});
const groupScrollRaf: Record<"working" | "staged", number> = { working: 0, staged: 0 };
const groupScrollEls: Record<GitChangeSource, HTMLElement | null> = { working: null, staged: null };

function setGroupScrollEl(source: GitChangeSource, el: unknown) {
  groupScrollEls[source] = (el as HTMLElement | null) ?? null;
}

function revealChangeRow(source: GitChangeSource, file: string) {
  const group = groups.value.find((g) => g.source === source);
  const idx = group ? group.entries.findIndex((entry) => entry.path === file) : -1;
  const el = groupScrollEls[source];
  if (!group || idx < 0 || !el) return;
  nextTick(() => {
    const findRow = () =>
      Array.from(el.querySelectorAll<HTMLElement>("[data-git-change-row]")).find(
        (row) => row.dataset.gitChangeRow === `${source}:${file}`
      ) ?? null;
    const rendered = findRow();
    if (rendered) {
      rendered.scrollIntoView({ block: "nearest" });
      return;
    }
    // The target row is outside the virtual window: jump the window to it,
    // then let layout measure the real row height before fine-tuning scroll.
    const state = groupScroll.value[source];
    const height = el.clientHeight > 0 ? el.clientHeight : state.height;
    const top = scrollTopToRevealRow(idx, group.entries.length, el.scrollTop, height, FILE_ROW_HEIGHT);
    el.scrollTop = top;
    groupScroll.value[source] = { top, height };
    nextTick(() => findRow()?.scrollIntoView({ block: "nearest" }));
  });
}

function onGroupScroll(source: "working" | "staged", event: Event) {
  const el = event.target as HTMLElement | null;
  if (!el || groupScrollRaf[source]) return;
  groupScrollRaf[source] = requestAnimationFrame(() => {
    groupScrollRaf[source] = 0;
    groupScroll.value[source] = {
      top: el.scrollTop,
      height: el.clientHeight > 0 ? el.clientHeight : groupScroll.value[source].height,
    };
  });
}

function groupWindow(source: "working" | "staged", total: number) {
  const state = groupScroll.value[source];
  return computeVirtualWindow(
    total,
    state.top,
    state.height,
    FILE_ROW_HEIGHT,
    FILE_OVERSCAN,
    FILE_VIRTUAL_THRESHOLD
  );
}

const groups = computed(() => [
  {
    source: "working",
    name: t("gitUnstaged"),
    entries: working.value,
    action: "stage",
    button: t("gitStage"),
    all: t("gitStageAll"),
    icon: Plus,
    defaultSize: 58,
  },
  {
    source: "staged",
    name: t("gitStaged"),
    entries: staged.value,
    action: "unstage",
    button: t("gitUnstage"),
    all: t("gitUnstageAll"),
    icon: Minus,
    defaultSize: 42,
  },
] as const);

const selection = ref<{ source: "working" | "staged"; file: string } | null>(null);
const selectedChange = computed(() => {
  const choice = selection.value;
  if (choice) {
    // A staged deletion and a newly created, untracked file can share a path.
    const stagedFile = staged.value.find((file) => file.path === choice.file);
    const workingFile = working.value.find((file) => !file.conflicted && file.path === choice.file);
    const source = stagedFile && workingFile ? choice.source : stagedFile ? "staged" : workingFile ? "working" : null;
    const file = source === "staged" ? stagedFile : source === "working" ? workingFile : undefined;
    if (source && file) return { source, file: file.path, previousPath: file.previousPath };
  }
  const fallbackWorking = working.value.find((file) => !file.conflicted);
  if (fallbackWorking) return { source: "working" as const, file: fallbackWorking.path, previousPath: fallbackWorking.previousPath };
  const fallbackStaged = staged.value[0];
  if (fallbackStaged) return { source: "staged" as const, file: fallbackStaged.path, previousPath: fallbackStaged.previousPath };
  return null;
});

async function execute(name: NonNullable<typeof action.value>, command: () => Promise<string | void>) {
  if (disposed || disabled.value) return;
  action.value = name;
  if (name === "commit" || name === "amend") store.gitCommitInProgress = true;
  try {
    const result = await command();
    if (disposed) return;
    if (name === "commit" || name === "amend") {
      store.markGitCommitSucceeded();
      void store.refreshRecentMessages();
    }
    if (["createBranch", "switch", "trackBranch", "checkoutCommit"].includes(name)) {
      selection.value = null;
      refFilter.value = "";
      stashId.value = "";
    }
    if (["stashApply", "stashPop", "resetSoft", "resetMixed"].includes(name)) selectTab("changes");
    store.notify("success", result?.trim().split("\n", 1)[0] || t("gitOpCompleted"));
  } catch (error) {
    store.handleError(error, undefined, () => execute(name, command));
  } finally {
    if (name === "commit" || name === "amend") store.gitCommitInProgress = false;
    action.value = null;
    void store.refreshTranscript();
  }
}

function handleTagOp(payload: { op: "create" | "delete" | "push"; name: string; commit?: string; message?: string }) {
  return execute("hunk", () => git.manageTag(path, payload.op, payload.name, payload.commit, payload.message));
}

function handleRemoteOp(payload: { op: "add" | "remove" | "setUrl"; name: string; url?: string }) {
  return execute("hunk", () => git.manageRemote(path, payload.op, payload.name, payload.url));
}

function handleWorktreeOp(payload: { op: "add" | "remove"; worktreePath: string; branch?: string; createBranch?: boolean }) {
  return execute("hunk", () =>
    git.manageWorktree(path, payload.op, payload.worktreePath, payload.branch, payload.createBranch)
  );
}

async function openWorktree(worktreePath: string) {
  const existing = store.config.workingCopies.find((w) => w.path === worktreePath);
  if (existing) {
    await store.selectWorkingCopy(existing.id);
  } else {
    await store.addWorkingCopy(worktreePath, undefined, store.activeWc?.group || undefined);
  }
}

function run(request: GitAction) {
  return execute(request.action, () => git.action(path, request));
}

function manage(request: GitManageRequest) {
  return execute(request.action, () => git.manage(path, request));
}

function finishOperation(abort: boolean) {
  const target = operation.value;
  const expectedHead = status.value?.head;
  if (!target || !expectedHead) return;
  if (!abort) return manage({ action: "continueOperation", target, expectedHead });
  store.askConfirm({
    title: t("gitAbortTitle", { op: target }),
    description: t("gitAbortDesc"),
    danger: true,
    confirmLabel: t("gitAbortConfirm"),
    onConfirm: () => manage({ action: "abortOperation", target, expectedHead }),
  });
}

function switchToBranch(value: string) {
  if (!value || !status.value || value === status.value.branch) return;
  const current = status.value;
  const request = { action: "switch", value } as const;
  if (!current.files.length) return run(request);
  store.askConfirm({
    title: t("gitSwitchToTitle", { name: value }),
    description: t("gitSwitchToDesc"),
    confirmLabel: t("gitSwitchConfirm"),
    onConfirm: () => runConfirmed(request, current.head, current === status.value),
  });
}

function runConfirmed(request: GitAction, head: string | null, valid: boolean) {
  if (disposed) return;
  if (disabled.value || head !== status.value?.head || !valid) {
    store.notify("error", t("gitRepoChangedReview"));
    return;
  }
  return run(request);
}

function discard(file: GitFile) {
  if (!status.value || !canDiscard(file)) return;
  const head = status.value.head;
  store.askConfirm({
    title: t("gitDiscardTitle"),
    description: t("gitDiscardDesc", { path: file.path }),
    danger: true,
    confirmLabel: t("gitDiscardConfirm"),
    onConfirm: () =>
      runConfirmed(
        { action: "discard", files: [file.path] },
        head,
        working.value.some((current) => current.path === file.path && canDiscard(current))
      ),
  });
}

function commitWithMessage(value: string) {
  if (!operation.value && !disabled.value && !hasConflicts.value && staged.value.length > 0 && value.trim()) {
    void run({ action: "commit", value: value.trim() });
  }
}

function amendWithMessage(value: string) {
  const head = status.value?.head;
  if (!head || hasConflicts.value) return;
  const trimmed = value.trim();
  store.askConfirm({
    title: t("gitAmendTitle"),
    description:
      t("gitAmendDesc", { head: head.slice(0, 8) }) +
      "\n\n" +
      (trimmed ? t("gitAmendReplaceMsg", { msg: trimmed }) : t("gitAmendKeepMsg")),
    danger: true,
    confirmLabel: t("gitAmendConfirm"),
    onConfirm: () => runConfirmed({ action: "amend", value: trimmed }, head, !hasConflicts.value),
  });
}

const showWhitespace = ref(false);
const ignoreWhitespace = computed(() => store.config.settings.diffIgnoreWhitespace && !showWhitespace.value);
const { data: diff, pending: diffLoading } = usePreview(
  () =>
    !store.gitConflictFile && !stash.value && tab.value === "changes" && selectedChange.value
      ? git.diff(path, selectedChange.value, ignoreWhitespace.value)
      : null,
  { keepKey: () => (selectedChange.value ? `${selectedChange.value.source}:${selectedChange.value.file}` : null) }
);
const hunkAction = computed(() => {
  const change = selectedChange.value;
  const patch = diff.value;
  if (!change || !patch || patch.path !== change.file || patch.isBinary || patch.isImage) return null;
  const file = files.value.find((item) => item.path === change.file);
  if (!file || file.conflicted || file.previousPath || ![file.index, file.worktree].every((code) => code === "M" || !changed(code))) {
    return null;
  }
  if (/^(?:old mode|new mode|new file mode|deleted file mode|index .* (?:120000|160000)$)/m.test(patch.unifiedDiff)) {
    return null;
  }
  return change.source === "staged" ? t("gitUnstageHunk") : t("gitStageHunk");
});
function applyHunk(index: number) {
  const change = selectedChange.value;
  const patch = diff.value;
  if (!change || !patch || !hunkAction.value || ignoreWhitespace.value) return;
  return execute("hunk", () => git.applyHunk(path, change.file, change.source === "staged", patch.unifiedDiff, index));
}

// File watcher refreshes must never replace an in-progress resolution.
const conflictRevision = ref(0);
const { data: conflict, pending: conflictLoading } = usePreview(() => {
  void conflictRevision.value;
  return store.gitConflictFile ? git.conflict(path, store.gitConflictFile) : null;
});
function resolveConflict(request: GitResolution) {
  const file = store.gitConflictFile;
  if (!file || conflict.value?.token !== request.token) return;
  return execute("resolve", async () => {
    await git.resolveConflict(path, file, request);
    if (!disposed) {
      const next = conflictedFiles.value.find((item) => item.path !== file)?.path ?? null;
      store.gitConflictFile = next;
    }
  });
}
const { data: stashDiff, pending: stashLoading } = usePreview(() =>
  stash.value ? git.stashDiff(path, stash.value.id) : null
);

const blameInput = ref("");
const blameTarget = ref<{ file: string } | null>(null);
function showBlame(file: string) {
  if (!file) return;
  blameInput.value = file;
  blameTarget.value = { file };
  tab.value = "blame";
}
const { data: lines, pending: blameLoading } = usePreview(() => {
  void store.gitRefreshKey;
  return tab.value === "blame" && blameTarget.value && status.value ? git.blame(path, blameTarget.value.file) : null;
});

const fileCtx = ref<
  (ContextMenuOpenSource & { source: "working" | "staged"; file: GitFile }) | null
>(null);
function openFileCtx(event: MouseEvent | KeyboardEvent, source: "working" | "staged", file: GitFile) {
  if (event instanceof KeyboardEvent && !isContextMenuKeyEvent(event)) return;
  event.preventDefault();
  event.stopPropagation();
  if (!file.conflicted) selection.value = { source, file: file.path };
  fileCtx.value = { ...contextMenuOpenSource(event), source, file };
}
function openFileGuide() {
  const file = fileCtx.value?.file;
  fileCtx.value = null;
  const control = file?.conflicted ? "control-git-conflict" : "control-git-stage";
  void guide.askGuide(t("guideQuestionControl"), { view: "git-changes", control });
}
async function copyFilePath(relPath: string) {
  try {
    await navigator.clipboard.writeText(relPath);
    store.notify("success", t("pathCopied"));
  } catch (error) {
    store.handleError(error);
  }
}
async function revealGitFile(relPath: string) {
  try {
    await api.revealInFinder(`${path}/${relPath}`);
  } catch (error) {
    store.handleError(error);
  }
}
</script>

<template>
  <!-- Teleport Git Refs & Stashes into the main Sidebar's lower half -->
  <Teleport defer to="#sidebar-git-refs">
    <GitRefsPanel
      v-if="status"
      :refs="refs"
      :status="status"
      :remotes="remotes"
      :worktrees="worktrees"
      :current-path="path"
      :disabled="disabled || !!operation"
      :selected-stash="stash?.id ?? null"
      :active-ref="tab === 'history' ? refFilter : ''"
      @manage="manage"
      @preview="preview"
      @select-ref="selectRef"
      @switch="run({ action: 'switch', value: $event })"
      @create="run({ action: 'createBranch', value: $event })"
      @tag-op="handleTagOp"
      @remote-op="handleRemoteOp"
      @worktree-op="handleWorktreeOp"
      @open-worktree="openWorktree"
    />
  </Teleport>

  <!-- Teleport Branch Switcher + Merge/Rebase menu into TitleBar left -->
  <Teleport defer to="#titlebar-git-left">
    <DropdownMenuRoot v-if="status">
      <DropdownMenuTrigger
        class="tb-btn tb-branch min-w-0 max-w-52"
        :disabled="disabled || !!operation"
        :title="
          (status.branch || t('gitDetachedHead')) +
          (status.upstream ? ` · ${status.upstream}` : '')
        "
      >
        <GitBranch class="size-3.5 shrink-0" style="color: var(--accent)" />
        <span class="truncate font-semibold">{{ status.branch || t("gitDetachedHead") }}</span>
        <span
          v-if="status.upstream && (status.ahead > 0 || status.behind > 0)"
          class="text-[11px] font-mono-code tabular-nums shrink-0"
          style="color: var(--text-muted)"
        >
          <template v-if="status.ahead > 0">↑{{ status.ahead }}</template>
          <template v-if="status.behind > 0">↓{{ status.behind }}</template>
        </span>
        <ChevronDown class="size-3 shrink-0 opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuPortal>
        <DropdownMenuContent class="tb-menu p-1 rounded-xl shadow-2xl text-xs" align="start" :side-offset="6">
          <DropdownMenuLabel class="px-2.5 py-1.5 text-[11px]" style="color: var(--text-muted)">
            <div class="font-semibold truncate" style="color: var(--text-primary)">{{ store.activeWc?.name }}</div>
            <div class="truncate font-mono-code mt-0.5">
              {{ status.head ? status.head.slice(0, 8) : t("gitNoCommitsYet") }}
              <template v-if="status.upstream"> · {{ status.upstream }}</template>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator class="my-1 border-t" style="border-color: var(--border-subtle)" />
          <DropdownMenuLabel class="px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider" style="color: var(--text-muted)">
            {{ t("gitSwitchLocalBranch") }}
          </DropdownMenuLabel>
          <div class="max-h-48 overflow-y-auto">
            <DropdownMenuItem
              v-for="branch in refs.local"
              :key="branch"
              class="tb-menu-item"
              :disabled="branch === status.branch"
              @select="switchToBranch(branch)"
            >
              <Check class="size-3.5 shrink-0" :class="branch === status.branch ? 'opacity-100' : 'opacity-0'" style="color: var(--accent)" />
              <span class="truncate">{{ branch }}</span>
            </DropdownMenuItem>
          </div>
          <DropdownMenuSeparator class="my-1 border-t" style="border-color: var(--border-subtle)" />
          <DropdownMenuItem
            class="tb-menu-item"
            :disabled="!status.branch || !status.head"
            @select="store.gitIntegrateMode = 'merge'"
          >
            <GitMerge class="size-3.5 shrink-0" />
            <span>{{ t("gitMergeBranchEllipsis") }}</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            class="tb-menu-item"
            :disabled="!status.branch || !status.head"
            @select="store.gitIntegrateMode = 'rebase'"
          >
            <GitPullRequestArrow class="size-3.5 shrink-0" />
            <span>{{ t("gitRebaseBranchEllipsis") }}</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator class="my-1 border-t" style="border-color: var(--border-subtle)" />
          <DropdownMenuItem
            class="tb-menu-item"
            @select="askGuideOperation('op-git-branch', t('gitLocalBranches'))"
          >
            <HelpCircle class="size-3.5 shrink-0" />
            <span>{{ t("guideOpen") }}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenuPortal>
    </DropdownMenuRoot>
    <Loader2 v-if="loading || action" class="size-3.5 animate-spin shrink-0" style="color: var(--accent)" :aria-label="t('running')" />
  </Teleport>

  <!-- Teleport Sync & Commit buttons into TitleBar right -->
  <Teleport defer to="#titlebar-git-right">
    <template v-if="status">
      <template v-for="op in remoteActions" :key="op.action">
        <button
          class="tb-btn"
          :title="op.tip"
          :disabled="disabled || !!operation || (op.action === 'push' && (!status.branch || !status.head))"
          @click="run({ action: op.action })"
        >
          <component :is="op.icon" class="size-3.5 shrink-0" />
          <span class="tb-label">{{ op.name }}</span>
        </button>
        <GuideButton
          compact
          :question="t('guideQuestionOperation', { name: op.name })"
          :context="{ view: 'toolbar', control: gitGuideControl(op.action) }"
        />
      </template>
      <button
        v-if="!operation"
        class="tb-btn tb-btn-primary"
        :disabled="disabled || hasConflicts"
        :title="t('gitCommitTip')"
        @click="store.showGitCommitModal = true"
      >
        <CheckCircle2 class="size-3.5 shrink-0" />
        <span>{{ t("commit") }}</span>
        <span v-if="staged.length > 0" class="px-1 rounded-full text-[10px] font-semibold bg-white/20 tabular-nums">
          {{ staged.length }}
        </span>
      </button>
      <GuideButton
        v-if="!operation"
        compact
        :question="t('guideQuestionOperation', { name: t('commit') })"
        :context="{ view: 'toolbar', control: 'op-commit' }"
      />
    </template>
  </Teleport>

  <GitConflictEditor
    v-if="store.gitConflictFile"
    :key="store.gitConflictFile"
    :file="store.gitConflictFile"
    :conflict="conflict"
    :loading="conflictLoading"
    :disabled="disabled"
    :operation="operation"
    @resolve="resolveConflict"
    @reload="conflictRevision++"
    @close="store.gitConflictFile = null"
  />
  <div v-else class="git-view flex flex-col h-full overflow-hidden text-xs">
    <div v-if="!status" class="m-auto muted" role="status">{{ loading ? t("running") : t("opFailed") }}</div>
    <template v-else>
      <div v-if="operation" class="flex items-center gap-2 px-3 py-1.5 border-b bg-warning/10" role="status">
        <span class="flex-1">
          {{
            hasConflicts
              ? t("gitOpInProgress", { op: operation, n: conflictedFiles.length })
              : t("gitOpReady", { op: operation })
          }}
        </span>
        <button v-if="hasConflicts" class="control primary" :disabled="disabled" @click="store.gitConflictFile = conflictedFiles[0].path">
          {{ t("gitResolveConflictEllipsis") }}
        </button>
        <button class="control" :class="hasConflicts ? 'bordered' : 'primary'" :disabled="disabled || hasConflicts" @click="finishOperation(false)">
          {{ t("gitContinue") }}
        </button>
        <button class="control bordered" :disabled="disabled" @click="finishOperation(true)">
          {{ t("gitAbortEllipsis") }}
        </button>
      </div>

      <div class="flex flex-1 min-h-0 overflow-hidden">
        <section v-if="stash" class="flex flex-col flex-1 min-w-0">
          <header class="flex items-center gap-2 toolbar px-3 py-2 border-b">
            <span class="font-mono-code">{{ stash.selector }}</span>
            <span class="truncate flex-1" :title="stash.subject">{{ stash.subject }}</span>
            <button class="icon" :aria-label="t('close')" @click="stashId = ''"><X class="size-4" /></button>
          </header>
          <GitStashPreview :key="stash.id" :diff="stashDiff" :loading="stashLoading" />
        </section>

        <GitHistoryView
          v-else-if="tab === 'history'"
          :path="path"
          :status="status"
          :refs="refs"
          :disabled="disabled || !!operation"
          :ref-filter="refFilter"
          :file-filter="fileFilter"
          @clear-ref="refFilter = ''"
          @clear-file="fileFilter = ''"
          @select-file-history="openFileHistory"
          @create-tag="handleTagOp({ op: 'create', ...$event })"
          @manage="manage"
        />

        <SplitterGroup v-else-if="tab === 'changes'" direction="horizontal" class="flex-1 min-w-0 min-h-0">
          <SplitterPanel :default-size="24" :min-size="16" :max-size="45" class="flex flex-col min-w-0 min-h-0">
            <div
              v-if="!files.length"
              class="m-auto p-4 text-center flex flex-col items-center gap-2 muted"
            >
              <span>{{ t("wcClean") }}</span>
              <GuideButton
                :question="t('guideQuestionEmpty')"
                :context="{ view: 'git-changes', surface: 'empty-state' }"
              />
            </div>
            <SplitterGroup v-else direction="vertical" class="flex-1 min-h-0">
              <template v-for="(group, gIdx) in groups" :key="group.source">
                <SplitterResizeHandle
                  v-if="gIdx > 0"
                  class="handle h-1"
                  :aria-label="t('gitResizeChangesLists')"
                />
                <SplitterPanel :default-size="group.defaultSize" :min-size="15" class="flex flex-col min-h-0">
                  <div class="toolbar px-3 h-8 shrink-0 border-b flex items-center justify-between">
                    <h2 class="font-semibold text-[11.5px]">
                      {{ group.name }}
                      <span class="muted tabular-nums ml-0.5">{{ group.entries.length }}</span>
                    </h2>
                    <div class="flex items-center gap-1.5">
                      <GuideButton v-if="gIdx === 0" compact :context="{ view: 'git-changes' }" />
                      <button
                        class="link text-[11.5px]"
                        :disabled="disabled || !group.entries.length || (group.source === 'working' && hasConflicts)"
                        @click="run({ action: group.action, files: group.entries.map((file) => file.path) })"
                      >
                        {{ group.all }}
                      </button>
                    </div>
                  </div>
                  <div
                    :ref="(el) => setGroupScrollEl(group.source, el)"
                    class="flex-1 overflow-y-auto min-h-0"
                    @scroll.passive="onGroupScroll(group.source, $event)"
                  >
                    <p v-if="!group.entries.length" class="px-3 py-3 text-[11px] muted">
                      {{ group.source === "staged" ? t("gitNothingStaged") : t("gitNoUnstagedChanges") }}
                    </p>
                    <div
                      v-if="groupWindow(group.source, group.entries.length).topPad > 0"
                      aria-hidden="true"
                      :style="{ height: groupWindow(group.source, group.entries.length).topPad + 'px' }"
                    />
                    <div
                      v-for="file in group.entries.slice(
                        groupWindow(group.source, group.entries.length).start,
                        groupWindow(group.source, group.entries.length).end
                      )"
                      :key="file.path"
                      :data-git-change-row="`${group.source}:${file.path}`"
                      class="group/row row flex items-center gap-1 px-2"
                      :class="{ selected: selectedChange?.source === group.source && selectedChange.file === file.path }"
                      tabindex="0"
                      @contextmenu="openFileCtx($event, group.source, file)"
                      @keydown="openFileCtx($event, group.source, file)"
                    >
                      <button
                        class="flex items-center gap-1.5 min-w-0 flex-1 text-left py-1.5"
                        :title="file.previousPath ? `${file.previousPath} → ${file.path}` : file.path"
                        :aria-pressed="selectedChange?.source === group.source && selectedChange.file === file.path"
                        :disabled="file.conflicted && disabled"
                        @click="file.conflicted ? (store.gitConflictFile = file.path) : (selection = { source: group.source, file: file.path })"
                      >
                        <span v-if="file.conflicted" class="text-danger font-semibold text-[10.5px] shrink-0">!</span>
                        <span
                          v-else
                          class="w-3.5 shrink-0 text-center font-mono-code font-semibold text-[11px]"
                          :style="{ color: statusCodeColor(group.source === 'staged' ? file.index : untracked(file) ? '?' : file.worktree) }"
                        >
                          {{ group.source === "staged" ? file.index : untracked(file) ? "?" : file.worktree }}
                        </span>
                        <FileTypeIcon :name="file.path" :size="14" />
                        <span class="min-w-0 flex-1 leading-tight">
                          <span class="block truncate font-medium">{{ splitFilePath(file.path).name }}</span>
                          <span v-if="splitFilePath(file.path).dir" class="block truncate text-[10.5px] muted">
                            {{ splitFilePath(file.path).dir }}
                          </span>
                        </span>
                      </button>
                      <div class="flex items-center shrink-0">
                        <button
                          v-if="!untracked(file) && file.worktree !== 'D' && file.index !== 'D'"
                          class="icon hidden group-hover/row:inline-flex group-focus-within/row:inline-flex"
                          :aria-label="`${t('tabBlame')} ${file.path}`"
                          :title="t('tabBlame')"
                          @click="showBlame(file.path)"
                        >
                          <FileClock class="size-3.5" />
                        </button>
                        <button
                          v-if="group.source === 'working' && canDiscard(file)"
                          class="icon hidden group-hover/row:inline-flex group-focus-within/row:inline-flex hover:text-danger"
                          :disabled="disabled"
                          :aria-label="t('gitDiscardAria', { path: file.path })"
                          :title="t('gitDiscardTip')"
                          @click="discard(file)"
                        >
                          <RotateCcw class="size-3.5" />
                        </button>
                        <button
                          v-if="file.conflicted"
                          class="link px-1"
                          :disabled="disabled"
                          @click="store.gitConflictFile = file.path"
                        >
                          {{ t("gitResolveEllipsis") }}
                        </button>
                        <button
                          v-else
                          class="icon"
                          :title="group.button"
                          :aria-label="`${group.button} ${file.path}`"
                          :disabled="disabled"
                          @click="run({ action: group.action, files: [file.path] })"
                        >
                          <component :is="group.icon" class="size-4" />
                        </button>
                      </div>
                    </div>
                    <div
                      v-if="groupWindow(group.source, group.entries.length).bottomPad > 0"
                      aria-hidden="true"
                      :style="{ height: groupWindow(group.source, group.entries.length).bottomPad + 'px' }"
                    />
                  </div>
                </SplitterPanel>
              </template>
            </SplitterGroup>
          </SplitterPanel>
          <SplitterResizeHandle class="handle w-1" :aria-label="t('gitResizeFileListWidth')" />
          <SplitterPanel :default-size="76" :min-size="45" class="flex flex-col min-w-0">
            <button v-if="hunkAction && ignoreWhitespace" class="link py-1" @click="showWhitespace = true">
              {{ t("gitShowWhitespaceForHunks") }}
            </button>
            <div class="flex-1 min-h-0">
              <DiffViewer :diff="diff" :loading="diffLoading">
                <template #hunk="{ index }">
                  <button
                    v-if="hunkAction && !ignoreWhitespace"
                    class="control bordered hunk"
                    :disabled="disabled"
                    :aria-label="hunkAction + ' ' + (index + 1)"
                    @click="applyHunk(index)"
                  >
                    {{ hunkAction }}
                  </button>
                </template>
              </DiffViewer>
            </div>
          </SplitterPanel>
        </SplitterGroup>

        <div v-else class="flex flex-col flex-1 min-w-0 min-h-0">
          <form class="flex items-center gap-2 p-2 border-b" @submit.prevent="showBlame(blameInput)">
            <input
              v-model="blameInput"
              class="field flex-1 min-w-0 font-mono-code"
              required
              :aria-label="t('gitRepoRelPath')"
              :placeholder="t('gitBlameInputPlaceholder')"
            />
            <button type="submit" class="control bordered" :disabled="!blameInput || blameLoading">{{ t("tabBlame") }}</button>
            <GuideButton :context="{ view: 'git-blame' }" />
          </form>
          <p v-if="blameLoading" class="m-auto muted" role="status">{{ t("running") }}</p>
          <div v-else-if="lines && blameTarget" class="flex-1 overflow-auto select-text">
            <table class="w-full text-left border-collapse font-mono-code" style="font-size: var(--code-font-size, 13px); line-height: var(--code-line-height, 1.55)">
              <caption class="text-left px-3 py-2 muted">{{ blameTarget.file }} · {{ t("linesCount", { n: lines.length }) }}</caption>
              <thead class="sr-only">
                <tr>
                  <th>{{ t("commit") }}</th>
                  <th>{{ t("colAuthor") }}</th>
                  <th>{{ t("gitBlameLineCol") }}</th>
                  <th>{{ t("gitBlameCodeCol") }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="line in lines" :key="line.line" class="row">
                  <td class="px-3 w-px" style="color: var(--accent)" :title="line.commit">{{ line.commit.slice(0, 8) }}</td>
                  <td class="pr-3 max-w-48 truncate muted" :title="line.author">{{ line.author }}</td>
                  <td class="px-2 w-px text-right border-x muted">{{ line.line }}</td>
                  <td class="px-3 whitespace-pre">{{ line.text }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-else class="m-auto flex flex-col items-center gap-2 muted">
            <span>{{ t("gitBlameEmptyHint") }}</span>
            <GuideButton
              :question="t('guideQuestionEmpty')"
              :context="{ view: 'git-blame', surface: 'empty-state' }"
            />
          </div>
        </div>
      </div>

      <GitCommitModal
        :open="store.showGitCommitModal && !operation"
        :branch="status.branch"
        :head="status.head"
        :staged="staged"
        :working="working"
        :has-conflicts="hasConflicts"
        :disabled="disabled"
        @close="store.showGitCommitModal = false"
        @commit="commitWithMessage"
        @amend="amendWithMessage"
        @stage-all="run({ action: 'stage', files: working.map((file) => file.path) })"
      />
      <GitIntegrate
        :mode="operation ? null : store.gitIntegrateMode"
        :status="status"
        :refs="refs"
        :disabled="disabled"
        @close="store.gitIntegrateMode = null"
        @manage="manage"
      />

      <!-- Git Changed File Context Menu -->
      <ContextMenu
        :open="!!fileCtx"
        :anchor="fileCtx?.anchor ?? null"
        :keyboard="fileCtx?.keyboard ?? false"
        :label="t('contextMenuLabel')"
        @close="fileCtx = null"
      >
        <template v-if="fileCtx">
          <div
            class="px-3 py-1 text-[11px] font-mono-code truncate"
            role="presentation"
            style="color: var(--text-muted)"
          >
            {{ splitFilePath(fileCtx.file.path).name }}
          </div>
          <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
          <ContextMenuItem
            v-if="fileCtx.file.conflicted"
            class="text-warning"
            :disabled="disabled"
            @click="store.gitConflictFile = fileCtx.file.path"
          >
            <AlertTriangle class="size-3.5 shrink-0" />
            <span>{{ t("gitResolveConflictEllipsis") }}</span>
          </ContextMenuItem>
          <ContextMenuItem
            v-else
            :disabled="disabled"
            @click="run({ action: fileCtx.source === 'staged' ? 'unstage' : 'stage', files: [fileCtx.file.path] })"
          >
            <Minus v-if="fileCtx.source === 'staged'" class="size-3.5 shrink-0 muted" />
            <Plus v-else class="size-3.5 shrink-0 muted" />
            <span>{{ fileCtx.source === "staged" ? t("gitUnstageFile") : t("gitStageFile") }}</span>
          </ContextMenuItem>
          <ContextMenuItem
            v-if="fileCtx.source === 'working' && canDiscard(fileCtx.file)"
            class="text-danger"
            :disabled="disabled"
            @click="discard(fileCtx.file)"
          >
            <RotateCcw class="size-3.5 shrink-0" />
            <span>{{ t("gitDiscardTip") }}</span>
          </ContextMenuItem>
          <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
          <ContextMenuItem v-if="!untracked(fileCtx.file)" @click="openFileHistory(fileCtx.file.path)">
            <History class="size-3.5 shrink-0 muted" />
            <span>{{ t("gitFileHistory") }}</span>
          </ContextMenuItem>
          <ContextMenuItem
            v-if="!untracked(fileCtx.file) && fileCtx.file.worktree !== 'D' && fileCtx.file.index !== 'D'"
            @click="showBlame(fileCtx.file.path)"
          >
            <FileClock class="size-3.5 shrink-0 muted" />
            <span>{{ t("tabBlame") }}</span>
          </ContextMenuItem>
          <ContextMenuItem
            v-if="fileCtx.file.worktree !== 'D'"
            @click="store.openInEditor(fileCtx.file.path)"
          >
            <FileCode2 class="size-3.5 shrink-0 muted" />
            <span>{{ t("openInEditor") }}</span>
          </ContextMenuItem>
          <ContextMenuItem @click="revealGitFile(fileCtx.file.path)">
            <FolderOpen class="size-3.5 shrink-0 muted" />
            <span>{{ t("revealInFinder") }}</span>
          </ContextMenuItem>
          <ContextMenuItem @click="openFileGuide">
            <HelpCircle class="size-3.5 shrink-0 muted" />
            <span>{{ t("guideOpen") }}</span>
          </ContextMenuItem>
          <ContextMenuItem @click="copyFilePath(fileCtx.file.path)">
            <Copy class="size-3.5 shrink-0 muted" />
            <span>{{ t("copyRelPath") }}</span>
          </ContextMenuItem>
        </template>
      </ContextMenu>
    </template>
  </div>
</template>

<style scoped>
.git-view, .field { background: var(--bg-surface); }
.git-view * { border-color: var(--border-subtle); }
.handle { flex-shrink: 0; background: var(--border-subtle); }
.handle:hover, .handle:focus-visible, .handle[data-state=drag] { background: var(--accent); }
.toolbar { background: var(--bg-window); }
.muted { color: var(--text-muted); }
.control, .icon, .field {
  border-radius: 6px;
  padding: 5px 8px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--text-secondary);
}
.icon { padding: 4px; }
.control.hunk { margin-right: 8px; padding: 2px 6px; font: inherit; color: var(--accent); background: var(--bg-surface); }
.bordered, .field { border: 1px solid var(--border); }
.control:enabled:hover, .icon:enabled:hover, .row:hover { background: var(--bg-hover); }
.selected, .selected:hover, .control[aria-pressed=true] {
  background: var(--bg-selected);
  color: var(--accent);
}
.link { color: var(--accent); font-weight: 500; }
.link:enabled:hover { text-decoration: underline; }
.primary, .primary:enabled:hover { background: var(--accent); color: var(--accent-fg); }
button:disabled { opacity: 0.45; }
</style>
