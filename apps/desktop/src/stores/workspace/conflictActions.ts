import { computed, type ComputedRef, type Ref } from "vue";
import { api } from "@/lib/tauri";
import { t, type MessageKey } from "@/lib/i18n";
import { routeAppError } from "@/lib/errorRouting";
import {
  conflictKind,
  isSvnConflicted,
  nextConflictPath,
  resolutionModesForKind,
  type ConflictComparisonMode,
  type ResolutionMode,
} from "@/lib/svnConflict";
import type { ConflictDetail, HygieneIssue, StatusEntry, WorkingCopy } from "@/types/svn";
import type { ConfirmDialogState, MainTab } from "./types";

export interface ConflictActionDeps {
  activeWc: ComputedRef<WorkingCopy | null>;
  activeWcId: Ref<string | null>;
  isGit: ComputedRef<boolean>;
  activeTab: Ref<MainTab>;
  showResolveConflictDialog: Ref<boolean>;
  resolveConflictPath: Ref<string | null>;
  resolveConflictDetail: Ref<ConflictDetail | null>;
  resolveConflictDetailLoading: Ref<boolean>;
  resolveConflictDetailError: Ref<string | null>;
  resolveConflictResolving: Ref<boolean>;
  resolveConflictComparison: Ref<ConflictComparisonMode>;
  resolveConflictEntries: ComputedRef<StatusEntry[]>;
  showCommitModal: Ref<boolean>;
  commitConflictPaths: Ref<string[]>;
  askConfirm: (opts: ConfirmDialogState) => void;
  flushCommitDraftSave: () => void;
  refreshStatus: () => Promise<void>;
  refreshTranscript: () => Promise<void>;
  resolveFiles: (paths: string[], accept: string) => Promise<boolean>;
}

export function createConflictActions(deps: ConflictActionDeps) {
  const {
    activeWc,
    activeWcId,
    isGit,
    activeTab,
    showResolveConflictDialog,
    resolveConflictPath,
    resolveConflictDetail,
    resolveConflictDetailLoading,
    resolveConflictDetailError,
    resolveConflictResolving,
    resolveConflictComparison,
    resolveConflictEntries,
    showCommitModal,
    commitConflictPaths,
    askConfirm,
    flushCommitDraftSave,
    refreshStatus,
    refreshTranscript,
    resolveFiles,
  } = deps;

  let resolveConflictDetailSeq = 0;
  let resolveConflictRequestSeq = 0;

  function resolveConflictErrorMessage(e: unknown): string {
    const routed = routeAppError(e);
    if (routed.kind === "auth") return routed.message || t("opFailed");
    if (routed.kind === "cancelled") return t("operationCancelled");
    return routed.message;
  }

  async function loadResolveConflictDetail(path: string) {
    const wc = activeWc.value;
    if (!wc || isGit.value) return;
    const wcId = wc.id;
    const seq = ++resolveConflictDetailSeq;
    resolveConflictPath.value = path;
    resolveConflictDetail.value = null;
    resolveConflictDetailError.value = null;
    resolveConflictDetailLoading.value = true;
    try {
      const detail = await api.svnConflictDetail(wc.path, path, wc.repoRoot, wc.username);
      if (seq !== resolveConflictDetailSeq) return;
      if (!showResolveConflictDialog.value || activeWcId.value !== wcId) return;
      resolveConflictDetail.value = detail;
    } catch (e) {
      if (seq !== resolveConflictDetailSeq) return;
      if (!showResolveConflictDialog.value || activeWcId.value !== wcId) return;
      resolveConflictDetailError.value = resolveConflictErrorMessage(e);
    } finally {
      if (seq === resolveConflictDetailSeq) resolveConflictDetailLoading.value = false;
    }
  }

  async function openResolveConflicts(preferredPath?: string | null) {
    const wc = activeWc.value;
    if (!wc || isGit.value) return;
    const wcId = wc.id;
    resolveConflictDetailSeq += 1;
    resolveConflictRequestSeq += 1;
    showResolveConflictDialog.value = true;
    resolveConflictPath.value = null;
    resolveConflictDetail.value = null;
    resolveConflictDetailError.value = null;
    resolveConflictDetailLoading.value = true;
    resolveConflictResolving.value = false;
    resolveConflictComparison.value = "mine-vs-theirs";
    await refreshStatus();
    if (!showResolveConflictDialog.value || activeWcId.value !== wcId || isGit.value) return;
    const entries = resolveConflictEntries.value;
    const preferred =
      preferredPath && entries.some((entry) => entry.path === preferredPath)
        ? preferredPath
        : null;
    const nextPath = preferred ?? entries[0]?.path ?? null;
    if (!nextPath) {
      resolveConflictDetailLoading.value = false;
      return;
    }
    await loadResolveConflictDetail(nextPath);
  }

  function closeResolveConflicts() {
    resolveConflictDetailSeq += 1;
    resolveConflictRequestSeq += 1;
    showResolveConflictDialog.value = false;
    resolveConflictPath.value = null;
    resolveConflictDetail.value = null;
    resolveConflictDetailLoading.value = false;
    resolveConflictDetailError.value = null;
    resolveConflictResolving.value = false;
    resolveConflictComparison.value = "mine-vs-theirs";
  }

  async function selectResolveConflict(path: string) {
    if (resolveConflictResolving.value) return;
    await loadResolveConflictDetail(path);
  }

  async function retryResolveConflictDetail() {
    if (!resolveConflictPath.value) return;
    await loadResolveConflictDetail(resolveConflictPath.value);
  }

  function setResolveConflictComparison(mode: ConflictComparisonMode) {
    resolveConflictComparison.value = mode;
  }

  const RESOLUTION_CONFIRM_KEYS: Record<
    Exclude<ResolutionMode, "working">,
    { title: MessageKey; description: MessageKey; confirm: MessageKey }
  > = {
    "mine-full": {
      title: "confirmTitleResolveMine",
      description: "confirmDescResolveMine",
      confirm: "confirmResolveMine",
    },
    "theirs-full": {
      title: "confirmTitleResolveTheirs",
      description: "confirmDescResolveTheirs",
      confirm: "confirmResolveTheirs",
    },
    base: {
      title: "confirmTitleResolveBase",
      description: "confirmDescResolveBase",
      confirm: "conflictActionUseBase",
    },
    "mine-conflict": {
      title: "confirmTitleResolveMineConflict",
      description: "confirmDescResolveMineConflict",
      confirm: "conflictActionMineConflict",
    },
    "theirs-conflict": {
      title: "confirmTitleResolveTheirsConflict",
      description: "confirmDescResolveTheirsConflict",
      confirm: "conflictActionTheirsConflict",
    },
  };

  async function finishResolvedConflict(
    wcId: string,
    previousIndex: number,
    seq: number
  ): Promise<void> {
    if (seq !== resolveConflictRequestSeq) return;
    if (!showResolveConflictDialog.value || activeWcId.value !== wcId) return;
    await refreshStatus();
    if (seq !== resolveConflictRequestSeq) return;
    if (!showResolveConflictDialog.value || activeWcId.value !== wcId) return;
    const entries = resolveConflictEntries.value;
    if (entries.length === 0) {
      resolveConflictDetailSeq += 1;
      resolveConflictPath.value = null;
      resolveConflictDetail.value = null;
      resolveConflictDetailLoading.value = false;
      resolveConflictDetailError.value = null;
      return;
    }
    const nextPath = nextConflictPath(
      entries.map((entry) => entry.path),
      previousIndex
    );
    if (nextPath) await loadResolveConflictDetail(nextPath);
  }

  async function executeResolveConflict(mode: ResolutionMode) {
    const wc = activeWc.value;
    const path = resolveConflictPath.value;
    if (!wc || isGit.value || !path || resolveConflictResolving.value) return;
    const wcId = wc.id;
    const previousIndex = Math.max(
      0,
      resolveConflictEntries.value.findIndex((entry) => entry.path === path)
    );
    const seq = ++resolveConflictRequestSeq;
    resolveConflictResolving.value = true;
    resolveConflictDetailError.value = null;
    try {
      await api.svnResolve(wc.path, [path], mode);
      await finishResolvedConflict(wcId, previousIndex, seq);
    } catch (e) {
      if (seq !== resolveConflictRequestSeq) return;
      if (!showResolveConflictDialog.value || activeWcId.value !== wcId) return;
      resolveConflictDetailError.value = resolveConflictErrorMessage(e);
    } finally {
      if (seq === resolveConflictRequestSeq) {
        resolveConflictResolving.value = false;
        await refreshTranscript();
      }
    }
  }

  async function executeManualConflictMerge(content: string) {
    const wc = activeWc.value;
    const path = resolveConflictPath.value;
    if (!wc || isGit.value || !path || resolveConflictResolving.value) return;
    const wcId = wc.id;
    const previousIndex = Math.max(
      0,
      resolveConflictEntries.value.findIndex((entry) => entry.path === path)
    );
    const seq = ++resolveConflictRequestSeq;
    resolveConflictResolving.value = true;
    resolveConflictDetailError.value = null;
    try {
      await api.svnApplyConflictMerge(wc.path, path, content);
      await finishResolvedConflict(wcId, previousIndex, seq);
    } catch (e) {
      if (seq !== resolveConflictRequestSeq) return;
      if (!showResolveConflictDialog.value || activeWcId.value !== wcId) return;
      resolveConflictDetailError.value = resolveConflictErrorMessage(e);
    } finally {
      if (seq === resolveConflictRequestSeq) {
        resolveConflictResolving.value = false;
        await refreshTranscript();
      }
    }
  }

  async function applyManualConflictMerge(content: string) {
    const wc = activeWc.value;
    const path = resolveConflictPath.value;
    if (!wc || isGit.value || !path || resolveConflictResolving.value) return;
    askConfirm({
      title: t("confirmTitleResolveManual"),
      description: t("confirmDescResolveManual", { path }),
      confirmLabel: t("conflictManualApply"),
      danger: true,
      onConfirm: () => executeManualConflictMerge(content),
    });
  }

  async function resolveConflictWithMode(mode: ResolutionMode) {
    const wc = activeWc.value;
    const path = resolveConflictPath.value;
    const detail = resolveConflictDetail.value;
    if (!wc || isGit.value || !path || resolveConflictResolving.value) return;
    if (!detail || detail.path !== path) return;
    const kind = conflictKind(detail);
    if (!resolutionModesForKind(kind).includes(mode)) {
      resolveConflictDetailError.value = t("conflictModeUnsupported");
      return;
    }

    if (mode === "working") {
      await resolveWorkingWithMarkerGuard(wc.path, [path], () =>
        executeResolveConflict("working")
      );
      return;
    }

    const keys = RESOLUTION_CONFIRM_KEYS[mode];
    askConfirm({
      title: t(keys.title),
      description: t(keys.description, { paths: path }),
      confirmLabel: t(keys.confirm),
      danger: true,
      onConfirm: () => executeResolveConflict(mode),
    });
  }

  async function resolveWorkingWithMarkerGuard(
    wcPath: string,
    paths: string[],
    run: () => Promise<unknown>
  ): Promise<boolean> {
    let markerIssues: HygieneIssue[] = [];
    try {
      const issues = await api.checkCommitHygiene(wcPath, paths);
      markerIssues = issues.filter((issue) => issue.rule === "conflict-marker");
    } catch {
      // Non-fatal: fall through to resolve when hygiene scan is unavailable
    }
    if (markerIssues.length > 0) {
      const formatted = markerIssues
        .map((issue) => (issue.line ? `${issue.path}:${issue.line}` : issue.path))
        .join("\n");
      askConfirm({
        title: t("confirmTitleResolveWorkingMarkers"),
        description: t("confirmDescResolveWorkingMarkers", { paths: formatted }),
        confirmLabel: t("confirmResolveWorkingAnyway"),
        danger: true,
        onConfirm: run,
      });
      return false;
    }
    await run();
    return true;
  }

  async function requestResolveFiles(
    paths: string[],
    accept: "mine-full" | "theirs-full" | "working"
  ): Promise<boolean> {
    const wc = activeWc.value;
    if (!wc || paths.length === 0) return false;
    if (accept === "working") {
      return await resolveWorkingWithMarkerGuard(wc.path, paths, () =>
        resolveFiles(paths, "working")
      );
    }
    const keys = RESOLUTION_CONFIRM_KEYS[accept];
    askConfirm({
      title: t(keys.title),
      description: t(keys.description, { paths: paths.join(", ") }),
      confirmLabel: t(keys.confirm),
      danger: true,
      onConfirm: () => {
        void resolveFiles(paths, accept);
      },
    });
    return false;
  }

  return {
    loadResolveConflictDetail,
    openResolveConflicts,
    closeResolveConflicts,
    selectResolveConflict,
    retryResolveConflictDetail,
    setResolveConflictComparison,
    executeResolveConflict,
    executeManualConflictMerge,
    applyManualConflictMerge,
    resolveConflictWithMode,
    resolveWorkingWithMarkerGuard,
    requestResolveFiles,
  };
}
