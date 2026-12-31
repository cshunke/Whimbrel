import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { usePreview } from "@/lib/useGitPreview";
import { GitCommitHorizontal, GitPullRequestArrow, RotateCcw, Undo2 } from "lucide-vue-next";
import { parseCommitRefs, splitFilePath, type RefPill } from "@/lib/gitRefs";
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

export interface GitHistoryViewProps {
  path: string;
  status: GitStatus;
  disabled: boolean;
  refFilter: string;
  fileFilter?: string;
  refs?: GitRefs;
}

export interface GitHistoryViewEmits {
  clearRef: [];
  clearFile: [];
  selectFileHistory: [filePath: string];
  createTag: [payload: { name: string; commit: string; message?: string }];
  manage: [request: GitManageRequest];
}

export type GitHistoryViewEmit = <K extends keyof GitHistoryViewEmits>(
  event: K,
  ...args: GitHistoryViewEmits[K]
) => void;

export function useGitHistoryView(props: GitHistoryViewProps, emit: GitHistoryViewEmit) {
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

  return {
    store,
    t,
    disposed,
    HIST_ROW_HEIGHT,
    HIST_OVERSCAN,
    HIST_VIRTUAL_THRESHOLD,
    histScrollEl,
    histScrollTop,
    histViewportH,
    histScrollRaf,
    histResizeObs,
    onHistScroll,
    allBranches,
    query,
    searchMode,
    appliedQuery,
    searchTimer,
    submitSearch,
    searchLabel,
    refName,
    pageSize,
    selectedCommit,
    selectedFile,
    refsSignature,
    history,
    historyLoading,
    loadingMore,
    hasMore,
    loadSeq,
    fetchHistory,
    rebaseTarget,
    rebaseSeq,
    canInteractiveRebase,
    openInteractiveRebase,
    tagModal,
    tagOverlayRef,
    openTagModal,
    submitTagModal,
    remoteNames,
    graph,
    graphWidth,
    graphWindow,
    visibleGraph,
    laneX,
    colors,
    laneColor,
    activeRow,
    commitId,
    activeCommit,
    activePills,
    files,
    filesLoading,
    file,
    showFileList,
    diff,
    diffLoading,
    menuId,
    pointer,
    openMenu,
    copyHash,
    formatDateTime,
    pillClass,
    actions,
    unavailable,
    confirmAction,
  };
}
