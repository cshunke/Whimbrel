import { acceptHMRUpdate, defineStore } from "pinia";
import { computed, ref, shallowRef } from "vue";
import { api } from "@/lib/tauri";
import { git } from "@/lib/git";
import { pickScopedCredential, urlWithinScope } from "@/lib/repoAuth";
import {
  conflictKind,
  isSvnConflicted,
  nextConflictPath,
  resolutionModesForKind,
  type ConflictComparisonMode,
  type ResolutionMode,
} from "@/lib/svnConflict";
import { effectiveLocale, setAppLocale, t, type MessageKey } from "@/lib/i18n";
import { applyAppearanceCssVars, resolveAppIconVariant } from "@/lib/appearance";
import { routeAppError } from "@/lib/errorRouting";
import {
  clearCommitDraft as clearStoredCommitDraft,
  readCommitDraft,
  writeCommitDraft,
  type CommitDraft,
  type CommitDraftInput,
} from "@/lib/commitDraft";
import { useAppUpdateStore } from "@/stores/appUpdate";
import { createConflictActions } from "./workspace/conflictActions";
import { createAiActions } from "./workspace/aiActions";
import { createShelvesActions } from "./workspace/shelvesActions";
import { createRemoteActions } from "./workspace/remoteActions";
import { createSettingsActions } from "./workspace/settingsActions";
import { createConfigAuthActions } from "./workspace/configAuthActions";
import { createQueryActions } from "./workspace/queryActions";
import { createFileActions } from "./workspace/fileActions";
import { createUpdateActions } from "./workspace/updateActions";
import { createWorkspaceActions } from "./workspace/workspaceActions";
import { createWorkingCopyActions } from "./workspace/workingCopyActions";
import { createCommitDraftActions } from "./workspace/commitDraftActions";
import { createLifecycleActions } from "./workspace/lifecycleActions";
import { appendCloneProgress } from "@/lib/gitCloneProgress";
import whimbrelLightIcon from "@/assets/whimbrel-light.png";
import whimbrelDarkIcon from "@/assets/whimbrel-dark.png";
import type {
  AppSettings,
  BlameLine,
  ConflictDetail,
  DiffResult,
  HygieneIssue,
  LocaleSetting,
  LogEntry,
  RepoBookmark,
  RepoListEntry,
  SettingsTab,
  Shelf,
  StatusEntry,
  SvnProperty,
  TaskProgressEvent,
  TranscriptEntry,
  WcHealth,
  WorkingCopy,
  WorkspaceConfig,
} from "@/types/svn";

import type {
  ConfirmDialogState,
  MainTab,
  StatusFilter,
  ToastNotice,
  WorkspaceSummary,
} from "./workspace/types";
export type { ConfirmDialogState, MainTab, StatusFilter, ToastNotice, WorkspaceSummary } from "./workspace/types";

export const useWorkspaceStore = defineStore("workspace", () => {
  const svnVersion = ref<string>("");
  const svnBinaryPath = ref<string>("");
  const gitVersion = ref<string>("");
  const gitBinaryPath = ref<string>("");
  const configPath = ref<string>("");
  const config = ref<WorkspaceConfig>({
    workingCopies: [],
    repositories: [],
    wcGroups: [],
    repoGroups: [],
    recentCommitMessages: [],
    settings: {
      gitBinary: null,
      gitPullMode: "ff-only",
      gitAutoPrune: false,
      gitSignCommits: false,
      gitSigningFormat: "gpg",
      gitSigningKey: null,
      theme: "system",
      accentColor: "blue",
      iconStyle: "auto",
      locale: "system",
      autoWatch: true,
      defaultViewMode: "flat",
      defaultDiffMode: "split",
      fontSize: 12,
      uiFontSize: 14,
      codeLineHeight: 1.55,
      httpProxy: null,
      diffIgnoreWhitespace: false,
      defaultLogLimit: 100,
      trustServerCert: false,
      globalIgnores: [
        ".DS_Store",
        "*.swp",
        "*~",
        "*.pyc",
        "__pycache__",
        "node_modules",
        "target",
        "dist",
        "*.xcuserdata",
      ],
      autoOpenTranscriptOnError: false,
      terminalApp: null,
      externalMergeTool: null,
      ai: {
        endpoint: "https://api.openai.com/v1",
        model: "",
        language: "auto",
        promptCommit: "",
        promptReview: "",
        promptSummary: "",
        promptConflict: "",
      },
    },
  });
  const hasAiKey = ref(false);

  const activeWcId = ref<string | null>(null);
  const activeRepoId = ref<string | null>(null);
  const activeTab = ref<MainTab>("changes");

  // Working copy state (shallowRef avoids deep Vue Proxy traversal on large lists/diffs)
  const statusEntries = shallowRef<StatusEntry[]>([]);
  const statusFilter = ref<StatusFilter>("changed");
  const statusViewMode = ref<"flat" | "tree">(
    typeof localStorage !== "undefined" && localStorage.getItem("whimbrel.statusViewMode") === "tree"
      ? "tree"
      : "flat"
  );
  const searchQuery = ref("");
  const selectedFilePath = ref<string | null>(null);
  const checkedPaths = ref<Set<string>>(new Set());
  const currentDiff = shallowRef<DiffResult | null>(null);
  const diffLoading = ref(false);
  const statusLoading = ref(false);
  const busyAction = ref<string | null>(null);
  let aiResultSeq = 0;
  let aiMergeSeq = 0;
  let healthRequestSeq = 0;

  // Log state
  const logEntries = shallowRef<LogEntry[]>([]);
  const logLoading = ref(false);
  const logSearch = ref("");
  const logFilePath = ref<string | null>(null);
  const logRemoteUrl = ref<string | null>(null);
  const logHasMore = ref(false);
  const selectedLogRev = ref<number | null>(null);
  const logDiff = shallowRef<DiffResult | null>(null);
  const logRangeDiff = shallowRef<DiffResult | null>(null);
  const logCompareLabel = ref<string | null>(null);

  // Blame state
  const blamePath = ref<string | null>(null);
  const blameLines = shallowRef<BlameLine[]>([]);
  const blameLoading = ref(false);
  const blameRevision = ref<number | null>(null);
  const blameIgnoreWhitespace = ref(false);
  const blameInfo = shallowRef<LogEntry | null>(null);

  // Repo browser state
  const repoBrowseUrl = ref<string>("");
  const repoEntries = shallowRef<RepoListEntry[]>([]);
  const repoLoading = ref(false);

  // Transcript & Modals
  const transcript = shallowRef<TranscriptEntry[]>([]);
  const showTranscript = ref(false);
  const gitConflictFile = ref<string | null>(null);
  const showGitCommitModal = ref(false);
  const gitCommitInProgress = ref(false);
  const svnCommitInProgress = ref(false);
  const gitCommitSucceededSeq = ref(0);
  const gitIntegrateMode = ref<"merge" | "rebase" | null>(null);
  const sidebarCollapsed = ref(localStorage.getItem("whimbrel.sidebarCollapsed") === "1");
  function toggleSidebar() {
    sidebarCollapsed.value = !sidebarCollapsed.value;
    localStorage.setItem("whimbrel.sidebarCollapsed", sidebarCollapsed.value ? "1" : "0");
  }
  const showCommitModal = ref(false);
  const showAddModal = ref(false);
  const addModalPreset = ref<{ mode?: "local" | "checkout" | "repo"; group?: string }>({});
  const showBranchModal = ref(false);
  const branchMergeInProgress = ref(false);
  const showSettingsModal = ref(false);
  const settingsTab = ref<SettingsTab>("general");
  const summaryPerspective = ref<"general" | "review" | "release" | "testing" | "risk" | "report">(
    "general"
  );
  const confirmDialog = ref<ConfirmDialogState | null>(null);
  const propsModal = ref<{ path: string; props: SvnProperty[] } | null>(null);
  const statusChangelistFilter = ref<string | null>(null);
  const taskProgress = ref<TaskProgressEvent | null>(null);
  const activeTaskId = ref<string | null>(null);
  const showShelvesModal = ref(false);
  const shelves = ref<Shelf[]>([]);
  const showHealthModal = ref(false);
  const showUpdateRevisionModal = ref(false);
  const updateInProgress = ref(false);
  const health = ref<WcHealth | null>(null);
  const healthLoading = ref(false);
  const showRevisionGraph = ref(false);
  const showCommandPalette = ref(false);
  const commitDraftMessage = ref<string | null>(null);
  const commitDraftUnversioned = ref<string[] | null>(null);
  const commitConflictPaths = ref<string[]>([]);
  const branchPreset = ref<{ mode?: "switch" | "merge" | "branch"; targetUrl?: string } | null>(null);
  const aiResultModal = ref<{
    title: string;
    loading: boolean;
    content: string;
    error: string | null;
  } | null>(null);
  const aiMergePreview = ref<{
    path: string;
    loading: boolean;
    merged: string;
    currentText: string;
    error: string | null;
  } | null>(null);
  const showResolveConflictDialog = ref(false);
  const resolveConflictPath = ref<string | null>(null);
  const resolveConflictDetail = ref<ConflictDetail | null>(null);
  const resolveConflictDetailLoading = ref(false);
  const resolveConflictDetailError = ref<string | null>(null);
  const resolveConflictResolving = ref(false);
  const resolveConflictComparison = ref<ConflictComparisonMode>("mine-vs-theirs");
  let resolveConflictDetailSeq = 0;
  let resolveConflictRequestSeq = 0;
  const authPrompt = ref<{
    vcs: "svn" | "git";
    repoKey: string;
    workingCopyId?: string | null;
    repoId?: string | null;
    message?: string;
    retry?: (username?: string) => Promise<unknown> | unknown;
  } | null>(null);

  const appUpdateStore = useAppUpdateStore();
  const localModalState = ref<Record<string, boolean>>({});
  const localModalClosers = new Map<string, () => void>();
  function setLocalModal(key: string, open: boolean, close?: () => void) {
    if (open && close) localModalClosers.set(key, close);
    if (!open) localModalClosers.delete(key);
    if (Boolean(localModalState.value[key]) === open) return;
    localModalState.value = { ...localModalState.value, [key]: open };
  }
  function closeLocalModal(): boolean {
    const openKey = Object.keys(localModalState.value).find((key) => localModalState.value[key]);
    if (!openKey) return false;
    const closer = localModalClosers.get(openKey);
    setLocalModal(openKey, false);
    closer?.();
    return true;
  }
  function closeCommitModal(): boolean {
    if (svnCommitInProgress.value) return false;
    showCommitModal.value = false;
    commitConflictPaths.value = [];
    return true;
  }
  function clearCommitConflictGuard() {
    commitConflictPaths.value = [];
  }
  function closeBranchModal(): boolean {
    if (branchMergeInProgress.value) return false;
    showBranchModal.value = false;
    return true;
  }
  async function withBranchMergeLock<T>(action: () => Promise<T>): Promise<T | undefined> {
    if (branchMergeInProgress.value) return undefined;
    branchMergeInProgress.value = true;
    try {
      return await action();
    } finally {
      branchMergeInProgress.value = false;
    }
  }
  function requestCloseGitConflict() {
    gitConflictCloseSeq.value++;
  }
  const gitConflictCloseSeq = ref(0);

  const anyModalOpen = computed(() =>
    Boolean(
      appUpdateStore.modalOpen ||
        Object.values(localModalState.value).some(Boolean) ||
        gitConflictFile.value ||
        showGitCommitModal.value ||
        gitIntegrateMode.value ||
        showCommitModal.value ||
        showAddModal.value ||
        showBranchModal.value ||
        showSettingsModal.value ||
        confirmDialog.value ||
        propsModal.value ||
        aiResultModal.value ||
        aiMergePreview.value ||
        showResolveConflictDialog.value ||
        authPrompt.value ||
        showShelvesModal.value ||
        showHealthModal.value ||
        showUpdateRevisionModal.value ||
        showRevisionGraph.value ||
        showCommandPalette.value
    )
  );

  const toasts = ref<ToastNotice[]>([]);

  const activeWc = computed<WorkingCopy | null>(
    () => config.value.workingCopies.find((w) => w.id === activeWcId.value) ?? null
  );

  const isGit = computed(() => activeWc.value?.kind === "git");
  const svnCopies = computed(() => config.value.workingCopies.filter(w => w.kind !== "git"));
  const gitCopies = computed(() => config.value.workingCopies.filter(w => w.kind === "git"));

  const workspaceSummaries = ref<Record<string, WorkspaceSummary>>({});
  function updateWorkspaceSummary(id: string, summary: WorkspaceSummary) {
    workspaceSummaries.value = { ...workspaceSummaries.value, [id]: summary };
  }
  const gitRefreshKey = ref(0);
  const gitCloneProgress = ref<{
    active: boolean;
    percent: number | null;
    lines: string[];
  }>({ active: false, percent: null, lines: [] });
  const gitCloneCancelling = ref(false);

  const gitChangedPaths = ref<string[]>([]);
  const gitSelectFileRequest = ref<{ path: string; seq: number } | null>(null);
  let gitSelectFileSeq = 0;

  function jumpToChangedFile(path: string) {
    if (!path) return;
    if (isGit.value) {
      gitTab.value = "changes";
      gitTabSeq.value++;
      gitSelectFileRequest.value = { path, seq: ++gitSelectFileSeq };
    } else {
      activeTab.value = "changes";
      void selectFile(path);
    }
  }
  const gitTab = ref<"changes" | "history" | "blame">("changes");
  const gitTabSeq = ref(0);
  const gitCommitDraftMessage = ref<string | null>(null);
  const gitCloning = ref(false);

  const {
    flushCommitDraftSave,
    loadCommitDraft,
    consumeCommitDraft,
    saveCommitDraft,
    clearCommitDraft,
    markGitCommitSucceeded,
  } = createCommitDraftActions({
    activeWcId,
    isGit,
    gitCommitDraftMessage,
    commitDraftMessage,
    commitDraftUnversioned,
    gitCommitSucceededSeq,
    showGitCommitModal,
  });


  const activeRepo = computed<RepoBookmark | null>(
    () => config.value.repositories.find((r) => r.id === activeRepoId.value) ?? null
  );

  const lifecycleActions = createLifecycleActions({
    config,
    svnVersion,
    svnBinaryPath,
    gitVersion,
    gitBinaryPath,
    configPath,
    statusViewMode,
    activeWc,
    activeRepo,
    authPrompt,
    toasts,
    transcript,
    showTranscript,
    gitCloning,
    selectWorkingCopy: (id: string) => selectWorkingCopy(id),
    selectRepository: (id: string) => selectRepository(id),
    refreshAllSummaries: () => refreshAllSummaries(),
  });
  const {
    notify,
    handleError,
    refreshTranscript,
    refreshRecentMessages,
    init,
    isDarkTheme,
    activeLogo,
    applySettingsSideEffects,
    startWatching,
  } = lifecycleActions;

  const workspaceActions = createWorkspaceActions({
    activeWcId,
    activeRepoId,
    config,
    statusEntries,
    currentDiff,
    repoBrowseUrl,
    repoEntries,
    repoLoading,
    showAddModal,
    gitCloning,
    gitCloneProgress,
    gitCloneCancelling,
    busyAction,
    scopedRepoAuth,
    selectWorkingCopy: (id: string) => selectWorkingCopy(id),
    selectRepository: (id: string) => selectRepository(id),
    clearCommitDraft,
    newTaskId,
    notify,
    handleError,
    refreshTranscript,
  });
  const {
    applyCloneProgress,
    resetCloneProgress,
    cancelGitClone,
    browseRepo,
    addWorkingCopy,
    removeWorkingCopy,
    addRepository,
    removeRepository,
    checkoutRepo,
    invalidateRepoRequest,
  } = workspaceActions;


  function scopedRepoAuth(target: string): { repoKey?: string; username?: string } {
    const candidates = [];
    if (activeRepo.value) {
      candidates.push({
        repoKey: activeRepo.value.url,
        username: activeRepo.value.username,
        roots: [activeRepo.value.url],
      });
    }
    if (activeWc.value) {
      candidates.push({
        repoKey: activeWc.value.repoRoot || activeWc.value.url,
        username: activeWc.value.username,
        roots: [activeWc.value.repoRoot, activeWc.value.url, activeWc.value.path],
      });
    }
    return pickScopedCredential(target, candidates);
  }

  const isAiConfigured = computed(() => {
    const ai = config.value.settings.ai;
    return Boolean(ai && ai.endpoint?.trim() && ai.model?.trim());
  });

  function toggleSettings() {
    if (anyModalOpen.value && !showSettingsModal.value) return;
    showSettingsModal.value = !showSettingsModal.value;
  }

  function openSettings(tab: SettingsTab = "general") {
    settingsTab.value = tab;
    showSettingsModal.value = true;
  }

  function ensureAiConfigured(): boolean {
    if (isAiConfigured.value) return true;
    notify("info", t("aiNotConfigured"));
    openSettings("ai");
    return false;
  }

  const filteredStatus = computed(() => {
    const q = searchQuery.value.trim().toLowerCase();
    return statusEntries.value.filter((entry) => {
      if (q && !entry.path.toLowerCase().includes(q)) return false;
      if (statusChangelistFilter.value !== null && (entry.changelist || "") !== statusChangelistFilter.value) {
        return false;
      }
      switch (statusFilter.value) {
        case "changed":
          return entry.itemStatus !== "normal" && entry.itemStatus !== "ignored";
        case "conflicted":
          return isSvnConflicted(entry);
        case "unversioned":
          return entry.itemStatus === "unversioned";
        case "locked":
          return Boolean(entry.lock);
        case "all":
          return true;
      }
    });
  });

  const changedCount = computed(
    () =>
      statusEntries.value.filter(
        (e) => e.itemStatus !== "normal" && e.itemStatus !== "ignored"
      ).length
  );

  const conflictCount = computed(
    () =>
      statusEntries.value.filter(
        (e) => isSvnConflicted(e)
      ).length
  );

  const statusNoMatches = computed(
    () => filteredStatus.value.length === 0 && changedCount.value > 0
  );

  function clearStatusFilters() {
    searchQuery.value = "";
    statusFilter.value = "changed";
    statusChangelistFilter.value = null;
  }

  const workingCopyActions = createWorkingCopyActions({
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
    closeResolveConflicts: () => closeResolveConflicts(),
    loadLog: (limit?: number, append?: boolean) => loadLog(limit, append),
    invalidateQueryRequests: () => invalidateQueryRequests(),
    invalidateAiResult: () => invalidateAiResult(),
    browseRepo: (url: string) => browseRepo(url),
    invalidateRepoRequest: () => invalidateRepoRequest(),
    invalidateHealth: () => {
      healthRequestSeq += 1;
    },
  });
  const {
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
  } = workingCopyActions;

  function openInEditor(relOrAbsPath: string, line?: number | null) {
    const wc = activeWc.value;
    const isAbsolute =
      relOrAbsPath.startsWith("/") ||
      /^[A-Za-z]:[\\/]/.test(relOrAbsPath) ||
      relOrAbsPath.startsWith("\\\\");
    const fullPath =
      wc && !isAbsolute ? `${wc.path}/${relOrAbsPath}` : relOrAbsPath;
    api
      .openInEditor(fullPath, line ?? null)
      .catch((e) => handleError(e, wc?.repoRoot));
  }

  const {
    reapplyImportedConfig,
    saveSettings,
    refreshAppearance,
    setStatusViewMode,
    toggleTheme,
    setLocale,
  } = createSettingsActions({
    config,
    svnVersion,
    svnBinaryPath,
    gitVersion,
    gitBinaryPath,
    statusViewMode,
    activeWc,
    activeWcId,
    activeTab,
    selectedFilePath,
    statusEntries,
    currentDiff,
    applySettingsSideEffects,
    startWatching,
    refreshStatus,
    selectWorkingCopy,
    selectRepository,
    loadDiff,
    handleError,
  });

  function newTaskId(): string {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  const {
    applyTaskEvent,
    cancelActiveTask,
    runUpdate,
    updateWc,
    updateWcToRevision,
    openUpdateRevisionDialog,
    closeUpdateRevisionDialog,
    updateAllWorkingCopies,
    cleanupAllWorkingCopies,
    refreshAllSummaries,
    fetchAllGitWorkingCopies,
    checkAllWorkingCopies,
    cleanupWc,
  } = createUpdateActions({
    activeWc,
    activeWcId,
    activeTab,
    config,
    svnCopies,
    gitCopies,
    isGit,
    busyAction,
    taskProgress,
    activeTaskId,
    showUpdateRevisionModal,
    updateInProgress,
    gitRefreshKey,
    updateWorkspaceSummary,
    selectWorkingCopy,
    notify,
    handleError,
    refreshStatus,
    refreshTranscript,
    newTaskId,
    runWcAction,
  });

  function conflictedAmongCommitPaths(paths: string[]): string[] {
    const statusMap = new Map(statusEntries.value.map((entry) => [entry.path, entry]));
    const conflicted: string[] = [];
    for (const path of paths) {
      const entry = statusMap.get(path);
      if (entry && isSvnConflicted(entry) && !conflicted.includes(path)) {
        conflicted.push(path);
      }
    }
    return conflicted;
  }

  async function resolveCommitConflicts() {
    const wc = activeWc.value;
    if (!wc || isGit.value) return;
    const firstPath = commitConflictPaths.value[0] ?? null;
    flushCommitDraftSave();
    showCommitModal.value = false;
    commitConflictPaths.value = [];
    activeTab.value = "changes";
    await openResolveConflicts(firstPath);
  }

  const {
    commitFiles,
    revertFiles,
    addFiles,
    deleteFiles,
    resolveFiles,
    lockFiles,
    unlockFiles,
    assignChangelist,
    removeChangelist,
  } = createFileActions({
    activeWc,
    isGit,
    statusEntries,
    commitConflictPaths,
    svnCommitInProgress,
    busyAction,
    showCommitModal,
    activeTab,
    config,
    checkedPaths,
    conflictedAmongCommitPaths,
    newTaskId,
    clearCommitDraft,
    notify,
    handleError,
    refreshStatus,
    refreshTranscript,
    runWcAction,
  });

  const resolveConflictEntries = computed(() =>
    statusEntries.value.filter((entry) => isSvnConflicted(entry))
  );

  const conflictActions = createConflictActions({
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
  });
  const {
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
  } = conflictActions;

  async function openExternalDiff(relPath: string) {
    const wc = activeWc.value;
    if (!wc) return;
    try {
      await api.openExternalDiff(wc.path, relPath, wc.repoRoot, wc.username);
    } catch (e) {
      handleError(e, wc.repoRoot);
    }
  }

  const queryActions = createQueryActions({
    activeWc,
    activeWcId,
    activeRepoId,
    activeRepo,
    activeTab,
    config,
    logEntries,
    logLoading,
    logSearch,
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
    propsModal,
    scopedRepoAuth,
    browseRepo,
    notify,
    handleError,
    refreshStatus,
    refreshTranscript,
    runWcAction,
  });
  const {
    currentLogContext,
    loadLog,
    openRemoteLog,
    openFileHistory,
    clearFileHistoryFilter,
    mkdirRemote,
    addIgnore,
    openProps,
    refreshProps,
    closeProps,
    setProp,
    delProp,
    createPatch,
    applyPatch,
    loadLogRangeDiff,
    clearLogRangeDiff,
    reverseMergeRevision,
    selectLogRevision,
    openBlame,
    reloadBlame,
    loadRevisionInfo,
    invalidateQueryRequests,
  } = queryActions;

  const aiActions = createAiActions({
    activeWc,
    hasAiKey,
    aiResultModal,
    aiMergePreview,
    summaryPerspective,
    ensureAiConfigured,
    currentLogContext,
    askConfirm,
    runWcAction,
    notify,
    handleError,
  });
  const {
    saveAiKey,
    refreshAiKeyState,
    closeAiResult,
    reviewAiChanges,
    summarizeAiGitCommit,
    summarizeAiRevisions,
    suggestAiConflict,
    requestAiConflictMerge,
    closeAiConflictMerge,
    confirmAiConflictMerge,
    generateAiCommitMessage,
    invalidateAiResult,
  } = aiActions;

  const {
    deleteRemoteEntry,
    moveRemoteEntry,
    importRemoteFile,
    exportRemote,
    relocateWorkingCopy,
    openWcInTerminal,
    openExternalMerge,
  } = createRemoteActions({
    activeWc,
    svnCopies,
    config,
    repoBrowseUrl,
    scopedRepoAuth,
    browseRepo,
    refreshStatus,
    notify,
    handleError,
    refreshTranscript,
  });

  async function checkHealth() {
    const wc = activeWc.value;
    if (!wc) return;
    const seq = ++healthRequestSeq;
    healthLoading.value = true;
    health.value = null;
    showHealthModal.value = true;
    try {
      const result = await api.svnHealth(wc.path, wc.repoRoot, wc.username);
      if (seq !== healthRequestSeq || activeWcId.value !== wc.id) return;
      health.value = result;
    } catch (e) {
      if (seq !== healthRequestSeq || activeWcId.value !== wc.id) return;
      handleError(e, wc.repoRoot);
      showHealthModal.value = false;
    } finally {
      if (seq === healthRequestSeq) healthLoading.value = false;
      await refreshTranscript();
    }
  }

  const {
    loadShelves,
    openShelves,
    saveShelf,
    restoreShelf,
    deleteShelf,
  } = createShelvesActions({
    activeWc,
    shelves,
    showShelvesModal,
    checkedPaths,
    notify,
    handleError,
    refreshStatus,
    refreshTranscript,
  });

  function askConfirm(opts: ConfirmDialogState) {
    confirmDialog.value = opts;
  }

  const {
    openAddModal,
    addGroup,
    renameGroup,
    deleteGroup,
    setWorkingCopyGroup,
    setRepositoryGroup,
    reorderWorkingCopy,
    reorderRepository,
    reorderGroup,
    saveAuth,
    finishGitAuth,
    deleteAuth,
  } = createConfigAuthActions({
    config,
    showAddModal,
    addModalPreset,
    authPrompt,
    activeWc,
    activeTab,
    repoBrowseUrl,
    browseRepo,
    refreshStatus,
    notify,
    handleError,
  });

  return {
    svnVersion,
    svnBinaryPath,
    gitVersion,
    gitBinaryPath,
    configPath,
    config,
    hasAiKey,
    activeLogo,
    isDarkTheme,
    activeWcId,
    activeRepoId,
    activeTab,
    activeWc,
    isGit,
    svnCopies,
    gitCopies,
    workspaceSummaries,
    updateWorkspaceSummary,
    refreshAllSummaries,
    gitRefreshKey,
    gitChangedPaths,
    gitSelectFileRequest,
    jumpToChangedFile,
    gitTab,
    gitTabSeq,
    gitCommitDraftMessage,
    gitCloning,
    gitCloneProgress,
    gitCloneCancelling,
    applyCloneProgress,
    resetCloneProgress,
    cancelGitClone,
    gitConflictFile,
    showGitCommitModal,
    gitCommitInProgress,
    svnCommitInProgress,
    gitCommitSucceededSeq,
    gitIntegrateMode,
    sidebarCollapsed,
    toggleSidebar,
    activeRepo,
    statusEntries,
    filteredStatus,
    changedCount,
    conflictCount,
    statusNoMatches,
    clearStatusFilters,
    statusFilter,
    statusViewMode,
    setStatusViewMode,
    searchQuery,
    selectedFilePath,
    checkedPaths,
    currentDiff,
    diffLoading,
    statusLoading,
    busyAction,
    logEntries,
    logLoading,
    logSearch,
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
    repoBrowseUrl,
    repoEntries,
    repoLoading,
    transcript,
    showTranscript,
    showCommitModal,
    showAddModal,
    addModalPreset,
    showBranchModal,
    branchMergeInProgress,
    showSettingsModal,
    settingsTab,
    summaryPerspective,
    isAiConfigured,
    openSettings,
    toggleSettings,
    ensureAiConfigured,
    confirmDialog,
    propsModal,
    statusChangelistFilter,
    taskProgress,
    activeTaskId,
    showShelvesModal,
    shelves,
    showHealthModal,
    showUpdateRevisionModal,
    updateInProgress,
    health,
    healthLoading,
    showRevisionGraph,
    showCommandPalette,
    commitDraftMessage,
    commitDraftUnversioned,
    commitConflictPaths,
    clearCommitConflictGuard,
    resolveCommitConflicts,
    loadCommitDraft,
    consumeCommitDraft,
    saveCommitDraft,
    flushCommitDraftSave,
    clearCommitDraft,
    markGitCommitSucceeded,
    branchPreset,
    aiResultModal,
    aiMergePreview,
    showResolveConflictDialog,
    resolveConflictEntries,
    resolveConflictPath,
    resolveConflictDetail,
    resolveConflictDetailLoading,
    resolveConflictDetailError,
    resolveConflictResolving,
    resolveConflictComparison,
    openResolveConflicts,
    closeResolveConflicts,
    selectResolveConflict,
    retryResolveConflictDetail,
    setResolveConflictComparison,
    resolveConflictWithMode,
    applyManualConflictMerge,
    authPrompt,
    toasts,
    notify,
    handleError,
    anyModalOpen,
    init,
    refreshAppearance,
    toggleTheme,
    setLocale,
    saveSettings,
    reapplyImportedConfig,
    openExternalDiff,
    openInEditor,
    deleteAuth,
    selectWorkingCopy,
    selectRepository,
    refreshActiveView,
    refreshStatus,
    selectFile,
    loadDiff,
    toggleChecked,
    checkAllVisible,
    clearChecked,
    updateWc,
    updateWcToRevision,
    openUpdateRevisionDialog,
    closeUpdateRevisionDialog,
    updateAllWorkingCopies,
    fetchAllGitWorkingCopies,
    cleanupAllWorkingCopies,
    checkAllWorkingCopies,
    refreshRecentMessages,
    summarizeAiGitCommit,
    applyTaskEvent,
    cancelActiveTask,
    cleanupWc,
    commitFiles,
    revertFiles,
    addFiles,
    deleteFiles,
    resolveFiles,
    requestResolveFiles,
    lockFiles,
    unlockFiles,
    assignChangelist,
    removeChangelist,
    loadLog,
    loadLogRangeDiff,
    clearLogRangeDiff,
    reverseMergeRevision,
    deleteRemoteEntry,
    moveRemoteEntry,
    importRemoteFile,
    exportRemote,
    relocateWorkingCopy,
    openExternalMerge,
    openWcInTerminal,
    checkHealth,
    closeProps,
    closeAiResult,
    requestCloseGitConflict,
    gitConflictCloseSeq,
    setLocalModal,
    closeLocalModal,
    closeCommitModal,
    closeBranchModal,
    withBranchMergeLock,
    loadShelves,
    openShelves,
    saveShelf,
    restoreShelf,
    deleteShelf,
    openRemoteLog,
    openFileHistory,
    clearFileHistoryFilter,
    mkdirRemote,
    addIgnore,
    openProps,
    setProp,
    delProp,
    createPatch,
    applyPatch,
    saveAiKey,
    refreshAiKeyState,
    generateAiCommitMessage,
    reviewAiChanges,
    summarizeAiRevisions,
    suggestAiConflict,
    requestAiConflictMerge,
    closeAiConflictMerge,
    confirmAiConflictMerge,
    askConfirm,
    selectLogRevision,
    openBlame,
    reloadBlame,
    loadRevisionInfo,
    browseRepo,
    addWorkingCopy,
    removeWorkingCopy,
    addRepository,
    removeRepository,
    checkoutRepo,
    addGroup,
    renameGroup,
    deleteGroup,
    openAddModal,
    setWorkingCopyGroup,
    setRepositoryGroup,
    reorderWorkingCopy,
    reorderRepository,
    reorderGroup,
    saveAuth,
    finishGitAuth,
    refreshTranscript,
  };
});

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useWorkspaceStore, import.meta.hot));
}
