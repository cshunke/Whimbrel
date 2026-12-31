import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { ArrowDown, ArrowUp, Download, Minus, Plus } from "lucide-vue-next";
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
import { useI18n } from "@/lib/i18n";
import { api } from "@/lib/tauri";
import { useWorkspaceStore } from "@/stores/workspace";
import { isGitChangedCode } from "@/lib/commitSelection";
import {
  contextMenuOpenSource,
  isContextMenuKeyEvent,
  type ContextMenuOpenSource,
} from "@/lib/contextMenu";

export function useGitWorkspaceView() {
  const store = useWorkspaceStore();
  const { t } = useI18n();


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
    { action: "fetch", control: "op-git-fetch", icon: Download, name: t("gitFetch"), tip: t("gitFetchTip") },
    { action: "pull", control: "op-git-pull", icon: ArrowDown, name: t("gitPull"), tip: t("gitPullTip") },
    { action: "push", control: "op-git-push", icon: ArrowUp, name: t("gitPush"), tip: status.value?.upstream || t("gitPushSetUpstreamTip") },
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

  return {
    store,
    t,
    wcId,
    path,
    disposed,
    statusCodeColor,
    onListKeyDown,
    tab,
    status,
    refs,
    remotes,
    worktrees,
    refFilter,
    fileFilter,
    stashId,
    stash,
    selectRef,
    openFileHistory,
    preview,
    selectTab,
    loading,
    action,
    disabled,
    operation,
    remoteActions,
    statusJson,
    refsJson,
    remotesJson,
    worktreesJson,
    files,
    changed,
    untracked,
    canDiscard,
    conflictedFiles,
    hasConflicts,
    staged,
    working,
    FILE_ROW_HEIGHT,
    FILE_OVERSCAN,
    FILE_VIRTUAL_THRESHOLD,
    groupScroll,
    groupScrollRaf,
    groupScrollEls,
    setGroupScrollEl,
    revealChangeRow,
    onGroupScroll,
    groupWindow,
    groups,
    selection,
    selectedChange,
    execute,
    handleTagOp,
    handleRemoteOp,
    handleWorktreeOp,
    openWorktree,
    run,
    manage,
    finishOperation,
    switchToBranch,
    runConfirmed,
    discard,
    commitWithMessage,
    amendWithMessage,
    showWhitespace,
    ignoreWhitespace,
    diff,
    diffLoading,
    hunkAction,
    applyHunk,
    conflictRevision,
    conflict,
    conflictLoading,
    resolveConflict,
    stashDiff,
    stashLoading,
    blameInput,
    blameTarget,
    showBlame,
    lines,
    blameLoading,
    fileCtx,
    openFileCtx,
    copyFilePath,
    revealGitFile,
  };
}
