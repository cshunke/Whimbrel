import type { ComputedRef, Ref, ShallowRef } from "vue";
import { api } from "@/lib/tauri";
import { t } from "@/lib/i18n";
import { isSvnConflicted } from "@/lib/svnConflict";
import type {
  BlameLine,
  DiffResult,
  LogEntry,
  StatusEntry,
  WorkingCopy,
  WorkspaceConfig,
} from "@/types/svn";
import type { MainTab, StatusFilter, WorkspaceSummary } from "./types";

export interface WorkingCopyActionDeps {
  activeWcId: Ref<string | null>;
  activeRepoId: Ref<string | null>;
  activeTab: Ref<MainTab>;
  activeWc: ComputedRef<WorkingCopy | null>;
  isGit: ComputedRef<boolean>;
  config: Ref<WorkspaceConfig>;
  statusEntries: ShallowRef<StatusEntry[]>;
  statusFilter: Ref<StatusFilter>;
  statusViewMode: Ref<"flat" | "tree">;
  filteredStatus: ComputedRef<StatusEntry[]>;
  selectedFilePath: Ref<string | null>;
  checkedPaths: Ref<Set<string>>;
  currentDiff: ShallowRef<DiffResult | null>;
  diffLoading: Ref<boolean>;
  statusLoading: Ref<boolean>;
  busyAction: Ref<string | null>;
  repoLoading: Ref<boolean>;
  healthLoading: Ref<boolean>;
  showResolveConflictDialog: Ref<boolean>;
  logSearch: Ref<string>;
  logEntries: ShallowRef<LogEntry[]>;
  logLoading: Ref<boolean>;
  logFilePath: Ref<string | null>;
  logRemoteUrl: Ref<string | null>;
  logHasMore: Ref<boolean>;
  selectedLogRev: Ref<number | null>;
  logDiff: ShallowRef<DiffResult | null>;
  logRangeDiff: ShallowRef<DiffResult | null>;
  logCompareLabel: Ref<string | null>;
  blamePath: Ref<string | null>;
  blameLines: ShallowRef<BlameLine[]>;
  blameLoading: Ref<boolean>;
  blameRevision: Ref<number | null>;
  blameIgnoreWhitespace: Ref<boolean>;
  blameInfo: ShallowRef<LogEntry | null>;
  gitRefreshKey: Ref<number>;
  repoBrowseUrl: Ref<string>;
  clearStatusFilters: () => void;
  startWatching: (path: string) => void;
  updateWorkspaceSummary: (id: string, summary: WorkspaceSummary) => void;
  notify: (kind: "info" | "success" | "error", message: string) => void;
  handleError: (
    err: unknown,
    contextRepoKey?: string,
    retry?: (username?: string) => Promise<unknown> | unknown
  ) => void;
  refreshTranscript: () => Promise<void>;
  closeResolveConflicts: () => void;
  loadLog: (limit?: number, append?: boolean) => Promise<void>;
  invalidateQueryRequests: () => void;
  invalidateAiResult: () => void;
  browseRepo: (url: string) => Promise<void>;
  invalidateRepoRequest: () => void;
  invalidateHealth: () => void;
}

export function createWorkingCopyActions(deps: WorkingCopyActionDeps) {
  const {
    activeWcId,
    activeRepoId,
    activeTab,
    activeWc,
    isGit,
    config,
    statusEntries,
    statusFilter,
    statusViewMode,
    filteredStatus,
    selectedFilePath,
    checkedPaths,
    currentDiff,
    diffLoading,
    statusLoading,
    busyAction,
    repoLoading,
    healthLoading,
    showResolveConflictDialog,
    logSearch,
    logEntries,
    logLoading,
    logFilePath,
    logRemoteUrl,
    logHasMore,
    selectedLogRev,
    logDiff,
    logRangeDiff,
    logCompareLabel,
    blamePath,
    blameLines,
    blameLoading,
    blameRevision,
    blameIgnoreWhitespace,
    blameInfo,
    gitRefreshKey,
    repoBrowseUrl,
    clearStatusFilters,
    startWatching,
    updateWorkspaceSummary,
    notify,
    handleError,
    refreshTranscript,
    closeResolveConflicts,
    loadLog,
    invalidateQueryRequests,
    invalidateAiResult,
    browseRepo,
    invalidateRepoRequest,
    invalidateHealth,
  } = deps;

  let diffRequestSeq = 0;
  let statusRequestSeq = 0;

  function resetTransientFilters() {
    clearStatusFilters();
    logSearch.value = "";
  }

  async function selectWorkingCopy(id: string) {
    if (showResolveConflictDialog.value) closeResolveConflicts();
    activeWcId.value = id;
    activeRepoId.value = null;
    if (isGit.value || activeTab.value === "repo") {
      activeTab.value = "changes";
    }
    resetTransientFilters();
    selectedFilePath.value = null;
    currentDiff.value = null;
    checkedPaths.value = new Set();
    statusEntries.value = [];
    statusRequestSeq++;
    invalidateQueryRequests();
    invalidateRepoRequest();
    diffRequestSeq++;
    invalidateAiResult();
    invalidateHealth();
    statusLoading.value = false;
    repoLoading.value = false;
    diffLoading.value = false;
    healthLoading.value = false;
    logLoading.value = false;
    blamePath.value = null;
    blameLines.value = [];
    blameRevision.value = null;
    blameLoading.value = false;
    logRemoteUrl.value = null;
    logFilePath.value = null;
    selectedLogRev.value = null;
    logDiff.value = null;
    logEntries.value = [];
    logRangeDiff.value = null;
    logCompareLabel.value = null;
    blameInfo.value = null;
    const wc = config.value.workingCopies.find((w) => w.id === id);
    if (!wc) return;
    if (config.value.settings.autoWatch) {
      startWatching(wc.path);
    }
    if (activeWcId.value !== id || isGit.value) return;
    await refreshStatus();
    if (activeWcId.value === id && activeTab.value === "log") {
      await loadLog();
    }
  }

  async function selectRepository(id: string) {
    if (showResolveConflictDialog.value) closeResolveConflicts();
    if (isGit.value) activeWcId.value = null;
    activeRepoId.value = id;
    activeTab.value = "repo";
    resetTransientFilters();
    statusRequestSeq++;
    invalidateQueryRequests();
    diffRequestSeq++;
    invalidateAiResult();
    invalidateHealth();
    diffLoading.value = false;
    statusLoading.value = false;
    repoLoading.value = false;
    logLoading.value = false;
    healthLoading.value = false;
    blamePath.value = null;
    blameLines.value = [];
    blameRevision.value = null;
    blameLoading.value = false;
    logRemoteUrl.value = null;
    logFilePath.value = null;
    selectedLogRev.value = null;
    logDiff.value = null;
    logEntries.value = [];
    logRangeDiff.value = null;
    logCompareLabel.value = null;
    blameInfo.value = null;
    const repo = config.value.repositories.find((r) => r.id === id);
    if (!repo) return;
    await browseRepo(repo.url);
  }

  async function refreshActiveView() {
    if (isGit.value) {
      await refreshStatus();
      return;
    }
    if (activeTab.value === "log") await loadLog();
    else if (activeTab.value === "repo" && repoBrowseUrl.value) await browseRepo(repoBrowseUrl.value);
    else await refreshStatus();
  }

  async function refreshStatus() {
    if (isGit.value) {
      gitRefreshKey.value++;
      return;
    }
    const wc = activeWc.value;
    if (!wc) return;
    const seq = ++statusRequestSeq;
    statusLoading.value = true;
    try {
      const showAll = statusFilter.value === "all" || statusViewMode.value === "tree";
      const [entries, info] = await Promise.all([
        api.svnStatus(wc.path, showAll, wc.repoRoot, wc.username),
        api.svnInfo(wc.path, wc.repoRoot, wc.username).catch(() => null),
      ]);
      if (seq !== statusRequestSeq || wc.id !== activeWcId.value) return;
      statusEntries.value = entries;
      updateWorkspaceSummary(wc.id, {
        changed: entries.filter((e) => e.itemStatus !== "normal" && e.itemStatus !== "ignored").length,
        conflicted: entries.filter((e) => isSvnConflicted(e)).length,
        ahead: 0,
        behind: 0,
      });
      if (info) {
        wc.revision = info.revision;
        wc.url = info.url;
      }
      // Drop checked paths that disappeared or are no longer committable
      const byPath = new Map(entries.map((e) => [e.path, e]));
      const nextChecked = new Set<string>();
      for (const p of checkedPaths.value) {
        const e = byPath.get(p);
        if (e && e.itemStatus !== "normal" && e.itemStatus !== "ignored" && e.itemStatus !== "unversioned") {
          nextChecked.add(p);
        }
      }
      if (nextChecked.size !== checkedPaths.value.size) {
        checkedPaths.value = nextChecked;
      }
      // Clear selection & right-side preview when the selected file is no longer visible
      const visiblePaths = new Set(filteredStatus.value.map((e) => e.path));
      if (selectedFilePath.value && !visiblePaths.has(selectedFilePath.value)) {
        selectedFilePath.value = null;
        currentDiff.value = null;
      }
      if (!selectedFilePath.value) {
        const first = filteredStatus.value.find(
          (e) => e.itemStatus !== "normal" && !e.isDir
        );
        if (first) {
          await selectFile(first.path);
        }
      } else {
        await loadDiff(selectedFilePath.value);
      }
    } catch (e) {
      if (seq === statusRequestSeq) {
        handleError(e, wc.repoRoot, () => refreshStatus());
      }
    } finally {
      if (seq === statusRequestSeq) statusLoading.value = false;
      await refreshTranscript();
    }
  }

  async function selectFile(relPath: string) {
    selectedFilePath.value = relPath;
    await loadDiff(relPath);
  }

  async function loadDiff(relPath: string) {
    const wc = activeWc.value;
    if (!wc) return;
    const seq = ++diffRequestSeq;
    diffLoading.value = true;
    const entry = statusEntries.value.find((e) => e.path === relPath);
    try {
      const result = await api.svnDiffFile(
        wc.path,
        relPath,
        entry?.itemStatus ?? null,
        config.value.settings.diffIgnoreWhitespace,
        wc.repoRoot,
        wc.username
      );
      if (seq !== diffRequestSeq) return;
      currentDiff.value = result;
    } catch (e) {
      if (seq !== diffRequestSeq) return;
      handleError(e, wc.repoRoot, () => loadDiff(relPath));
    } finally {
      if (seq === diffRequestSeq) diffLoading.value = false;
      await refreshTranscript();
    }
  }

  function toggleChecked(relPath: string) {
    const next = new Set(checkedPaths.value);
    if (next.has(relPath)) next.delete(relPath);
    else next.add(relPath);
    checkedPaths.value = next;
  }

  function checkAllVisible() {
    const next = new Set<string>();
    for (const e of filteredStatus.value) {
      if (e.itemStatus !== "normal" && e.itemStatus !== "unversioned") {
        next.add(e.path);
      }
    }
    checkedPaths.value = next;
  }

  function clearChecked() {
    checkedPaths.value = new Set();
  }

  async function runWcAction(
    label: string,
    fn: (usernameOverride?: string) => Promise<string | void>,
    successMessage?: string
  ): Promise<boolean> {
    busyAction.value = label;
    try {
      await fn();
      notify("success", successMessage ?? t("completed", { action: label }));
      await refreshStatus();
      return true;
    } catch (e) {
      handleError(e, activeWc.value?.repoRoot, (username) =>
        runWcAction(label, () => fn(username), successMessage)
      );
      return false;
    } finally {
      busyAction.value = null;
      await refreshTranscript();
    }
  }

  return {
    selectWorkingCopy,
    selectRepository,
    refreshActiveView,
    refreshStatus,
    selectFile,
    loadDiff,
    toggleChecked,
    checkAllVisible,
    clearChecked,
    runWcAction,
  };
}
