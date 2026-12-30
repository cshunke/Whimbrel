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

export interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  source?: "assistant";
  onConfirm: () => Promise<unknown> | unknown;
  onCancel?: () => Promise<unknown> | unknown;
}

export type MainTab = "changes" | "log" | "blame" | "repo";
export type StatusFilter = "changed" | "conflicted" | "unversioned" | "locked" | "all";

export interface WorkspaceSummary {
  changed: number;
  conflicted: number;
  ahead: number;
  behind: number;
  branch?: string | null;
}

export interface ToastNotice {
  id: number;
  kind: "info" | "success" | "error";
  message: string;
}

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
  let diffRequestSeq = 0;
  let logDiffRequestSeq = 0;
  let statusRequestSeq = 0;
  let logRequestSeq = 0;
  let blameRequestSeq = 0;
  let repoRequestSeq = 0;
  let logRangeRequestSeq = 0;
  let propsRequestSeq = 0;
  let aiResultSeq = 0;
  let aiMergeSeq = 0;
  let healthRequestSeq = 0;
  let blameInfoRequestSeq = 0;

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
  let batchCancelRequested = false;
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
  let toastSeq = 0;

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
  let activeCloneTaskId: string | null = null;

  function applyCloneProgress(line: string) {
    gitCloneProgress.value = appendCloneProgress(gitCloneProgress.value, line);
  }

  function resetCloneProgress() {
    if (gitCloning.value) return;
    gitCloneProgress.value = { active: false, percent: null, lines: [] };
    gitCloneCancelling.value = false;
  }

  async function cancelGitClone() {
    if (!activeCloneTaskId || gitCloneCancelling.value) return;
    gitCloneCancelling.value = true;
    try {
      await api.cancelTask(activeCloneTaskId);
    } catch {
      gitCloneCancelling.value = false;
    }
  }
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

  const COMMIT_DRAFT_SAVE_DELAY_MS = 300;
  let commitDraftSaveTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingCommitDraftSave: { workspaceId: string; draft: CommitDraftInput } | null = null;

  function flushCommitDraftSave(): void {
    if (commitDraftSaveTimer !== null) {
      clearTimeout(commitDraftSaveTimer);
      commitDraftSaveTimer = null;
    }
    if (!pendingCommitDraftSave) return;
    const { workspaceId, draft } = pendingCommitDraftSave;
    pendingCommitDraftSave = null;
    writeCommitDraft(workspaceId, draft);
  }

  function loadCommitDraft(): CommitDraft {
    const workspaceId = activeWcId.value;
    return workspaceId ? readCommitDraft(workspaceId) : { message: "", unversioned: [] };
  }

  function consumeCommitDraft(): CommitDraft {
    flushCommitDraftSave();
    const stored = loadCommitDraft();
    if (isGit.value) {
      const oneShot = gitCommitDraftMessage.value;
      if (oneShot === null) return stored;
      gitCommitDraftMessage.value = null;
      return { message: oneShot, unversioned: [] };
    }
    let message = stored.message;
    let unversioned = stored.unversioned;
    if (commitDraftMessage.value !== null) {
      message = commitDraftMessage.value;
      commitDraftMessage.value = null;
    }
    if (commitDraftUnversioned.value !== null) {
      unversioned = [...commitDraftUnversioned.value];
      commitDraftUnversioned.value = null;
    }
    return { message, unversioned };
  }

  function draftInputMatches(a: CommitDraftInput, b: CommitDraftInput): boolean {
    if (a.message !== b.message) return false;
    const left = a.unversioned ?? [];
    const right = b.unversioned ?? [];
    return left.length === right.length && left.every((item, index) => item === right[index]);
  }

  function saveCommitDraft(draft: CommitDraftInput): void {
    const workspaceId = activeWcId.value;
    if (!workspaceId) return;
    if (pendingCommitDraftSave && pendingCommitDraftSave.workspaceId !== workspaceId) {
      flushCommitDraftSave();
    }
    const current: CommitDraftInput =
      pendingCommitDraftSave?.workspaceId === workspaceId
        ? pendingCommitDraftSave.draft
        : readCommitDraft(workspaceId);
    if (draftInputMatches(draft, current)) return;
    pendingCommitDraftSave = {
      workspaceId,
      draft: {
        message: draft.message,
        ...(draft.unversioned !== undefined ? { unversioned: [...draft.unversioned] } : {}),
      },
    };
    if (commitDraftSaveTimer !== null) clearTimeout(commitDraftSaveTimer);
    commitDraftSaveTimer = setTimeout(() => {
      commitDraftSaveTimer = null;
      flushCommitDraftSave();
    }, COMMIT_DRAFT_SAVE_DELAY_MS);
  }

  function clearCommitDraft(workspaceId?: string): void {
    const id = workspaceId ?? activeWcId.value;
    if (!id) return;
    if (pendingCommitDraftSave?.workspaceId === id) {
      if (commitDraftSaveTimer !== null) {
        clearTimeout(commitDraftSaveTimer);
        commitDraftSaveTimer = null;
      }
      pendingCommitDraftSave = null;
    }
    clearStoredCommitDraft(id);
  }

  function markGitCommitSucceeded(): void {
    gitCommitSucceededSeq.value++;
    showGitCommitModal.value = false;
    clearCommitDraft();
  }

  const activeRepo = computed<RepoBookmark | null>(
    () => config.value.repositories.find((r) => r.id === activeRepoId.value) ?? null
  );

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

  function notify(kind: ToastNotice["kind"], message: string) {
    const id = ++toastSeq;
    toasts.value.push({ id, kind, message });
    setTimeout(() => {
      toasts.value = toasts.value.filter((t) => t.id !== id);
    }, 4500);
  }

  function handleError(
    err: unknown,
    contextRepoKey?: string,
    retry?: (username?: string) => Promise<unknown> | unknown
  ) {
    const routed = routeAppError(err);
    if (routed.kind === "auth") {
      if (routed.vcs === "git") {
        if (!routed.url) {
          notify("error", routed.message || t("opFailed"));
          return;
        }
        const detail = routed.message ?? "";
        const failed = /authentication failed|returned error: 40[13]|access denied|invalid username or password/i.test(
          detail
        );
        authPrompt.value = {
          vcs: "git",
          repoKey: routed.url,
          workingCopyId: null,
          repoId: null,
          message: failed ? t("gitAuthFailedHint") : t("gitAuthRequiredHint"),
          retry,
        };
        return;
      }
      const repoKey = contextRepoKey || routed.url || activeWc.value?.repoRoot || activeRepo.value?.url || "";
      const wc = activeWc.value;
      const repo = activeRepo.value;
      const wcMatches = Boolean(
        wc &&
          repoKey &&
          ((wc.repoRoot && urlWithinScope(repoKey, wc.repoRoot)) ||
            (wc.url && urlWithinScope(repoKey, wc.url)))
      );
      const repoMatches = Boolean(repo && repoKey && urlWithinScope(repoKey, repo.url));
      authPrompt.value = {
        vcs: "svn",
        repoKey,
        workingCopyId: wcMatches ? wc!.id : null,
        repoId: repoMatches ? repo!.id : null,
        message: routed.message,
        retry,
      };
      return;
    }
    if (routed.kind === "cancelled") {
      notify("info", t("operationCancelled"));
      return;
    }
    if (!gitCloning.value && config.value.settings.autoOpenTranscriptOnError) {
      showTranscript.value = true;
    }
    notify("error", routed.message);
  }

  async function refreshTranscript() {
    try {
      transcript.value = await api.getTranscript();
    } catch {
      // ignore
    }
  }

  async function refreshRecentMessages() {
    try {
      const latest = await api.loadWorkspace();
      config.value = {
        ...config.value,
        recentCommitMessages: latest.recentCommitMessages,
      };
    } catch {
      // ignore
    }
  }

  async function init() {
    try {
      // Do not read the credential store at startup: unsigned macOS builds prompt
      // for the keychain password on every read. SettingsModal asks on demand.
      const [ver, bin, gVer, gBin, cfgPath] = await Promise.all([
        api.svnVersion().catch(() => ""),
        api.getSvnBinaryPath().catch(() => ""),
        git.version().catch(() => ""),
        git.binaryPath().catch(() => ""),
        api.getConfigPath().catch(() => ""),
      ]);
      svnVersion.value = ver;
      svnBinaryPath.value = bin;
      gitVersion.value = gVer;
      gitBinaryPath.value = gBin;
      configPath.value = cfgPath;
    } catch (e) {
      handleError(e);
    }
    try {
      config.value = await api.loadWorkspace();
      applySettingsSideEffects(config.value.settings);
      statusViewMode.value = config.value.settings.defaultViewMode || "flat";
      if (config.value.workingCopies.length > 0) {
        await selectWorkingCopy(config.value.workingCopies[0].id);
      } else if (config.value.repositories.length > 0) {
        await selectRepository(config.value.repositories[0].id);
      }
      void refreshAllSummaries();
    } catch (e) {
      handleError(e);
    }
    await refreshTranscript();
  }

  const isDarkTheme = ref(false);
  let appliedAppIcon: "light" | "dark" | null = null;

  function resolveAppIcon(settings: AppSettings, dark: boolean): "light" | "dark" {
    return resolveAppIconVariant(settings, dark);
  }

  function syncAppIcon(settings: AppSettings, dark: boolean) {
    const variant = resolveAppIcon(settings, dark);
    if (appliedAppIcon === variant) return;
    appliedAppIcon = variant;
    api.setAppIcon(variant).catch(() => {
      appliedAppIcon = null;
    });
  }

  const activeLogo = computed(() =>
    resolveAppIcon(config.value.settings, isDarkTheme.value) === "dark"
      ? whimbrelDarkIcon
      : whimbrelLightIcon
  );

  function applySettingsSideEffects(settings: AppSettings) {
    applyTheme(settings.theme);
    const dark = document.documentElement.classList.contains("dark");
    isDarkTheme.value = dark;
    syncAppIcon(settings, dark);
    setAppLocale(settings.locale || "system");
    applyAppearanceCssVars(settings, dark);
  }

  async function reapplyImportedConfig() {
    applySettingsSideEffects(config.value.settings);
    statusViewMode.value = config.value.settings.defaultViewMode || "flat";
    await saveSettings(config.value.settings);
    if (activeWcId.value && !config.value.workingCopies.some((w) => w.id === activeWcId.value)) {
      activeWcId.value = null;
    }
    if (activeWcId.value && activeWc.value) {
      if (config.value.settings.autoWatch) {
        startWatching(activeWc.value.path);
      }
      await refreshStatus();
    } else if (config.value.workingCopies.length > 0) {
      await selectWorkingCopy(config.value.workingCopies[0].id);
    } else if (config.value.repositories.length > 0) {
      await selectRepository(config.value.repositories[0].id);
    } else {
      statusEntries.value = [];
      currentDiff.value = null;
    }
  }

  async function saveSettings(next: AppSettings) {
    const prevSettings = config.value.settings;
    const prevViewMode = prevSettings.defaultViewMode;
    const prevIgnores = JSON.stringify(prevSettings.globalIgnores || []);
    const prevIgnoreWs = prevSettings.diffIgnoreWhitespace;

    // Apply immediately so Theme, Accent, Icon, Language, Font Size, Line Height render in real time
    config.value = { ...config.value, settings: next };
    applySettingsSideEffects(next);
    if (next.defaultViewMode && next.defaultViewMode !== prevViewMode) {
      statusViewMode.value = next.defaultViewMode;
      try {
        localStorage.setItem("whimbrel.statusViewMode", next.defaultViewMode);
      } catch {
        // ignore storage errors
      }
    }

    try {
      config.value = await api.updateSettings(next);
      applySettingsSideEffects(config.value.settings);
      svnBinaryPath.value = await api.getSvnBinaryPath().catch(() => svnBinaryPath.value);
      svnVersion.value = await api.svnVersion().catch(() => svnVersion.value);
      gitBinaryPath.value = await git.binaryPath().catch(() => gitBinaryPath.value);
      gitVersion.value = await git.version().catch(() => gitVersion.value);
      if (activeWc.value && next.autoWatch) {
        startWatching(activeWc.value.path);
      }
      const ignoresChanged = JSON.stringify(next.globalIgnores || []) !== prevIgnores;
      if (activeWc.value && activeTab.value === "changes" && (ignoresChanged || next.defaultViewMode !== prevViewMode)) {
        await refreshStatus();
      } else if (selectedFilePath.value && activeTab.value === "changes" && next.diffIgnoreWhitespace !== prevIgnoreWs) {
        await loadDiff(selectedFilePath.value);
      }
    } catch (e) {
      config.value = { ...config.value, settings: prevSettings };
      applySettingsSideEffects(prevSettings);
      statusViewMode.value = prevViewMode || "flat";
      handleError(e);
    }
  }

  function refreshAppearance() {
    applySettingsSideEffects(config.value.settings);
  }

  async function setStatusViewMode(mode: "flat" | "tree") {
    statusViewMode.value = mode;
    try {
      localStorage.setItem("whimbrel.statusViewMode", mode);
    } catch {
      // ignore storage errors
    }
    if (config.value.settings.defaultViewMode !== mode) {
      const next: AppSettings = { ...config.value.settings, defaultViewMode: mode };
      config.value = { ...config.value, settings: next };
      try {
        config.value = await api.updateSettings(next);
      } catch {
        // Keep local preference even if config file write fails
      }
    }
  }

  function applyTheme(theme: "system" | "light" | "dark") {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else if (theme === "light") {
      root.classList.remove("dark");
    } else {
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      root.classList.toggle("dark", prefersDark);
    }
  }

  async function toggleTheme() {
    const isDark = document.documentElement.classList.contains("dark");
    const nextTheme = isDark ? "light" : "dark";
    await saveSettings({
      ...config.value.settings,
      theme: nextTheme,
    });
  }

  async function setLocale(locale: LocaleSetting) {
    const prevLocale = config.value.settings.locale;
    setAppLocale(locale);
    try {
      config.value = await api.updateSettings({
        ...config.value.settings,
        locale,
      });
    } catch (e) {
      setAppLocale(prevLocale);
      handleError(e);
    }
  }

  // Registration touches the filesystem; never let it delay showing the workspace.
  function startWatching(path: string): void {
    void api.watchWorkingCopy(path).catch(() => {});
  }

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
    logRangeRequestSeq++;
    repoRequestSeq++;
    diffRequestSeq++;
    propsRequestSeq++;
    aiResultSeq++;
    healthRequestSeq++;
    blameInfoRequestSeq++;
    statusLoading.value = false;
    repoLoading.value = false;
    diffLoading.value = false;
    healthLoading.value = false;
    logRequestSeq++;
    blameRequestSeq++;
    logDiffRequestSeq++;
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
    logRangeRequestSeq++;
    logRequestSeq++;
    blameRequestSeq++;
    logDiffRequestSeq++;
    diffRequestSeq++;
    propsRequestSeq++;
    aiResultSeq++;
    healthRequestSeq++;
    blameInfoRequestSeq++;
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

  function newTaskId(): string {
    return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  function applyTaskEvent(ev: TaskProgressEvent) {
    if (ev.done) {
      taskProgress.value = ev;
      if (activeTaskId.value === ev.taskId) activeTaskId.value = null;
      setTimeout(() => {
        if (taskProgress.value?.taskId === ev.taskId && taskProgress.value?.done) {
          taskProgress.value = null;
        }
      }, ev.ok ? 1200 : 2200);
    } else {
      taskProgress.value = ev;
      activeTaskId.value = ev.taskId;
    }
  }

  async function cancelActiveTask() {
    const id = activeTaskId.value;
    if (!id) return;
    if (id.startsWith("batch-")) {
      batchCancelRequested = true;
      notify("info", t("operationCancelled"));
      return;
    }
    try {
      await api.cancelTask(id);
    } catch {
      // ignore
    }
  }

  async function runUpdate(revision: number | null): Promise<boolean> {
    const wc = activeWc.value;
    if (!wc) return false;
    const taskId = newTaskId();
    updateInProgress.value = true;
    busyAction.value = t("taskUpdate");
    try {
      await api.svnUpdateTask(taskId, wc.path, wc.repoRoot, wc.username, revision);
      notify(
        "success",
        t("completed", {
          action: revision === null ? t("actionUpdate") : t("actionUpdateToRevision"),
        })
      );
      await refreshStatus();
      return true;
    } catch (e) {
      handleError(e, wc.repoRoot, () => runUpdate(revision));
      return false;
    } finally {
      updateInProgress.value = false;
      busyAction.value = null;
      await refreshTranscript();
    }
  }

  function updateWc(): Promise<boolean> {
    return runUpdate(null);
  }

  function updateWcToRevision(revision: number | null): Promise<boolean> {
    return runUpdate(revision);
  }

  function openUpdateRevisionDialog(wcId?: string) {
    if (wcId && wcId !== activeWcId.value) void selectWorkingCopy(wcId);
    showUpdateRevisionModal.value = true;
  }

  function closeUpdateRevisionDialog(): boolean {
    if (updateInProgress.value) return false;
    showUpdateRevisionModal.value = false;
    return true;
  }

  async function updateAllWorkingCopies() {
    const wcs = svnCopies.value;
    if (wcs.length === 0 || busyAction.value) return;
    const taskId = `batch-update-${Date.now()}`;
    batchCancelRequested = false;
    activeTaskId.value = taskId;
    busyAction.value = t("updateAll");
    taskProgress.value = {
      taskId,
      label: t("updateAll"),
      line: "",
      done: false,
      ok: true,
    };
    let done = 0;
    let failed = 0;
    let cancelled = false;
    for (const wc of wcs) {
      if (batchCancelRequested) {
        cancelled = true;
        break;
      }
      taskProgress.value = {
        taskId,
        label: t("updateAll"),
        line: `${wc.name} (${done + 1}/${wcs.length})`,
        done: false,
        ok: true,
      };
      try {
        await api.svnUpdate(wc.path, wc.repoRoot, wc.username);
      } catch (e) {
        failed += 1;
        handleError(e, wc.repoRoot);
      }
      done += 1;
    }
    taskProgress.value = {
      taskId,
      label: t("updateAll"),
      line: "",
      done: true,
      ok: failed === 0 && !cancelled,
      message: cancelled ? t("operationCancelled") : null,
    };
    if (activeTaskId.value === taskId) activeTaskId.value = null;
    busyAction.value = null;
    if (!cancelled) {
      notify(failed > 0 ? "error" : "success", t("updateAllDone", { n: done - failed, failed }));
    }
    batchCancelRequested = false;
    if (activeWc.value) await refreshStatus();
    await refreshTranscript();
    setTimeout(() => {
      if (taskProgress.value?.taskId === taskId) taskProgress.value = null;
    }, 1600);
  }

  async function cleanupAllWorkingCopies() {
    const wcs = svnCopies.value;
    if (wcs.length === 0 || busyAction.value) return;
    busyAction.value = t("cleanupAll");
    let failed = 0;
    for (const wc of wcs) {
      try {
        await api.svnCleanup(wc.path);
      } catch (e) {
        failed += 1;
        handleError(e, wc.repoRoot);
      }
    }
    busyAction.value = null;
    notify(failed > 0 ? "error" : "success", t("cleanupAllDone", { n: wcs.length - failed, failed }));
    await refreshTranscript();
  }

  async function refreshAllSummaries() {
    const wcs = [...config.value.workingCopies];
    for (const wc of wcs) {
      try {
        if (wc.kind === "git") {
          const st = await git.status(wc.path);
          updateWorkspaceSummary(wc.id, {
            changed: st.files.length,
            conflicted: st.files.filter((f) => f.conflicted).length,
            ahead: st.ahead,
            behind: st.behind,
            branch: st.branch,
          });
        } else {
          const entries = await api.svnStatus(wc.path, false, wc.repoRoot, wc.username);
          updateWorkspaceSummary(wc.id, {
            changed: entries.filter((e) => e.itemStatus !== "normal" && e.itemStatus !== "ignored").length,
            conflicted: entries.filter((e) => isSvnConflicted(e)).length,
            ahead: 0,
            behind: 0,
          });
        }
      } catch {
        // Silent background probe; individual workspace errors surface when selected.
      }
    }
  }

  async function fetchAllGitWorkingCopies() {
    const wcs = gitCopies.value;
    if (wcs.length === 0 || busyAction.value) return;
    const taskId = `batch-git-fetch-${Date.now()}`;
    batchCancelRequested = false;
    activeTaskId.value = taskId;
    busyAction.value = t("fetchAllGit");
    taskProgress.value = {
      taskId,
      label: t("fetchAllGit"),
      line: "",
      done: false,
      ok: true,
    };
    let done = 0;
    let failed = 0;
    let cancelled = false;
    for (const wc of wcs) {
      if (batchCancelRequested) {
        cancelled = true;
        break;
      }
      taskProgress.value = {
        taskId,
        label: t("fetchAllGit"),
        line: `${wc.name} (${done + 1}/${wcs.length})`,
        done: false,
        ok: true,
      };
      try {
        await git.action(wc.path, { action: "fetch" });
        const st = await git.status(wc.path);
        updateWorkspaceSummary(wc.id, {
          changed: st.files.length,
          conflicted: st.files.filter((f) => f.conflicted).length,
          ahead: st.ahead,
          behind: st.behind,
          branch: st.branch,
        });
      } catch (e) {
        failed += 1;
        handleError(e, wc.repoRoot, () => git.action(wc.path, { action: "fetch" }));
      }
      done += 1;
    }
    taskProgress.value = {
      taskId,
      label: t("fetchAllGit"),
      line: "",
      done: true,
      ok: failed === 0 && !cancelled,
      message: cancelled ? t("operationCancelled") : null,
    };
    if (activeTaskId.value === taskId) activeTaskId.value = null;
    busyAction.value = null;
    if (!cancelled) {
      notify(failed > 0 ? "error" : "success", t("fetchAllGitDone", { n: done - failed, failed }));
    }
    batchCancelRequested = false;
    if (isGit.value) gitRefreshKey.value++;
    await refreshTranscript();
    setTimeout(() => {
      if (taskProgress.value?.taskId === taskId) taskProgress.value = null;
    }, 1600);
  }

  async function checkAllWorkingCopies() {
    const wcs = config.value.workingCopies;
    if (wcs.length === 0 || busyAction.value) return;
    busyAction.value = t("checkAllWorkspaces");
    let total = 0;
    let failed = 0;
    for (const wc of wcs) {
      try {
        if (wc.kind === "git") {
          const st = await git.status(wc.path);
          total += st.files.length;
          updateWorkspaceSummary(wc.id, {
            changed: st.files.length,
            conflicted: st.files.filter((f) => f.conflicted).length,
            ahead: st.ahead,
            behind: st.behind,
            branch: st.branch,
          });
        } else {
          const entries = await api.svnStatus(wc.path, false, wc.repoRoot, wc.username);
          const changed = entries.filter(
            (e) => e.itemStatus !== "normal" && e.itemStatus !== "ignored"
          ).length;
          const conflicted = entries.filter(
            (e) => isSvnConflicted(e)
          ).length;
          total += changed;
          updateWorkspaceSummary(wc.id, { changed, conflicted, ahead: 0, behind: 0 });
        }
      } catch (e) {
        failed += 1;
        handleError(e, wc.repoRoot);
      }
    }
    busyAction.value = null;
    notify(failed > 0 ? "error" : "info", t("checkAllWorkspacesDone", { total, failed }));
    await refreshTranscript();
  }

  async function cleanupWc(): Promise<boolean> {
    const wc = activeWc.value;
    if (!wc) return false;
    return await runWcAction(t("actionCleanup"), () => api.svnCleanup(wc.path));
  }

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

  async function commitFiles(
    paths: string[],
    message: string,
    addPaths: string[] = []
  ): Promise<boolean> {
    const wc = activeWc.value;
    if (!wc || svnCommitInProgress.value) return false;
    const conflicted = conflictedAmongCommitPaths(Array.from(new Set([...paths, ...addPaths])));
    if (conflicted.length > 0) {
      commitConflictPaths.value = conflicted;
      return false;
    }
    commitConflictPaths.value = [];
    svnCommitInProgress.value = true;
    try {
      if (addPaths.length > 0) {
        const added = await addFiles(addPaths);
        if (!added) return false;
      }
      const taskId = newTaskId();
      busyAction.value = t("taskCommit");
      try {
        await api.svnCommitTask(taskId, wc.path, paths, message, wc.repoRoot, wc.username);
        config.value = await api.loadWorkspace();
        clearCommitDraft(wc.id);
        checkedPaths.value = new Set();
        showCommitModal.value = false;
        notify("success", t("completed", { action: t("actionCommit") }));
        await refreshStatus();
        return true;
      } catch (e) {
        handleError(e, wc.repoRoot, () => commitFiles(paths, message));
        return false;
      } finally {
        busyAction.value = null;
        await refreshTranscript();
      }
    } finally {
      svnCommitInProgress.value = false;
    }
  }

  async function revertFiles(paths: string[]): Promise<boolean> {
    const wc = activeWc.value;
    if (!wc || paths.length === 0) return false;
    return await runWcAction(t("actionRevert"), () => api.svnRevert(wc.path, paths));
  }

  async function addFiles(paths: string[]): Promise<boolean> {
    const wc = activeWc.value;
    if (!wc || paths.length === 0) return false;
    return await runWcAction(t("actionAdd"), () => api.svnAdd(wc.path, paths));
  }

  async function deleteFiles(paths: string[], force = false): Promise<boolean> {
    const wc = activeWc.value;
    if (!wc || paths.length === 0) return false;
    return await runWcAction(t("actionDelete"), () => api.svnDelete(wc.path, paths, force));
  }

  async function resolveFiles(paths: string[], accept: string): Promise<boolean> {
    const wc = activeWc.value;
    if (!wc || paths.length === 0) return false;
    return await runWcAction(`${t("actionResolve")} (${accept})`, () =>
      api.svnResolve(wc.path, paths, accept)
    );
  }

  const resolveConflictEntries = computed(() =>
    statusEntries.value.filter((entry) => isSvnConflicted(entry))
  );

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

  async function lockFiles(paths: string[], steal = false): Promise<boolean> {
    const wc = activeWc.value;
    if (!wc || paths.length === 0) return false;
    return await runWcAction(t("actionLock"), (usernameOverride) =>
      api.svnLock(wc.path, paths, null, steal, wc.repoRoot, usernameOverride ?? wc.username)
    );
  }

  async function unlockFiles(paths: string[], force = false): Promise<boolean> {
    const wc = activeWc.value;
    if (!wc || paths.length === 0) return false;
    return await runWcAction(t("actionUnlock"), (usernameOverride) =>
      api.svnUnlock(wc.path, paths, force, wc.repoRoot, usernameOverride ?? wc.username)
    );
  }

  async function assignChangelist(name: string, paths: string[]) {
    const wc = activeWc.value;
    if (!wc || paths.length === 0) return;
    await runWcAction(`${t("actionChangelist")}: ${name}`, () =>
      api.svnChangelistAdd(wc.path, name, paths)
    );
  }

  async function removeChangelist(paths: string[]) {
    const wc = activeWc.value;
    if (!wc || paths.length === 0) return;
    await runWcAction(t("actionRemoveChangelist"), () => api.svnChangelistRemove(wc.path, paths));
  }

  async function openExternalDiff(relPath: string) {
    const wc = activeWc.value;
    if (!wc) return;
    try {
      await api.openExternalDiff(wc.path, relPath, wc.repoRoot, wc.username);
    } catch (e) {
      handleError(e, wc.repoRoot);
    }
  }

  function currentLogContext(): { target?: string; repoKey?: string; username?: string } {
    const target =
      logRemoteUrl.value ?? activeRepo.value?.url ?? activeWc.value?.path ?? undefined;
    if (!target) return {};
    const auth = scopedRepoAuth(target);
    return { target, repoKey: auth.repoKey, username: auth.username };
  }

  async function loadLog(limit?: number, append = false) {
    const { target, repoKey, username } = currentLogContext();
    if (!target) return;
    const seq = ++logRequestSeq;
    logLoading.value = true;
    try {
      const effectiveLimit = limit ?? config.value.settings.defaultLogLimit ?? 100;
      const startRev =
        append && logEntries.value.length > 0
          ? logEntries.value[logEntries.value.length - 1].revision - 1
          : null;
      if (append && startRev !== null && startRev <= 0) {
        logHasMore.value = false;
        return;
      }
      const next = await api.svnLog(
        target,
        effectiveLimit,
        logSearch.value || null,
        startRev,
        logRemoteUrl.value ? null : logFilePath.value,
        repoKey,
        username
      );
      if (seq !== logRequestSeq) return;
      logEntries.value = append ? [...logEntries.value, ...next] : next;
      if (!append) {
        logRangeRequestSeq++;
        logRangeDiff.value = null;
        logCompareLabel.value = null;
      }
      logHasMore.value = next.length >= effectiveLimit;
      if (!append && logEntries.value.length > 0) {
        await selectLogRevision(logEntries.value[0].revision);
      }
    } catch (e) {
      if (seq !== logRequestSeq) return;
      handleError(
        e,
        repoKey ?? logRemoteUrl.value ?? undefined,
        () => loadLog()
      );
    } finally {
      if (seq === logRequestSeq) logLoading.value = false;
      await refreshTranscript();
    }
  }

  async function openRemoteLog(url: string) {
    logRemoteUrl.value = url;
    logFilePath.value = null;
    activeTab.value = "log";
    await loadLog();
  }

  async function openFileHistory(relPath: string) {
    activeRepoId.value = null;
    logRemoteUrl.value = null;
    logFilePath.value = relPath;
    activeTab.value = "log";
    await loadLog();
  }

  async function clearFileHistoryFilter() {
    logFilePath.value = null;
    logRemoteUrl.value = null;
    await loadLog();
  }

  async function mkdirRemote(parentUrl: string, folderName: string) {
    const clean = folderName.trim().replace(/^\/+|\/+$/g, "");
    if (!clean) return;
    const targetUrl = `${parentUrl.replace(/\/+$/, "")}/${clean}`;
    const auth = scopedRepoAuth(parentUrl);
    const repoKey = auth.repoKey ?? parentUrl;
    const username = auth.username;
    try {
      await api.svnMkdirRemote(targetUrl, t("remoteMkdirMsg", { name: clean }), repoKey, username);
      notify("success", t("remoteFolderCreated"));
      await browseRepo(parentUrl);
    } catch (e) {
      handleError(e, repoKey);
    } finally {
      await refreshTranscript();
    }
  }

  async function addIgnore(relPath: string, byExtension: boolean): Promise<boolean> {
    const wc = activeWc.value;
    if (!wc) return false;
    return await runWcAction(
      t("actionAdd"),
      () => api.svnAddIgnore(wc.path, relPath, byExtension),
      t("ignoredAdded")
    );
  }

  async function openProps(relPath: string) {
    const wc = activeWc.value;
    if (!wc) return;
    const seq = ++propsRequestSeq;
    try {
      const props = await api.svnListProps(wc.path, relPath);
      if (seq !== propsRequestSeq) return;
      propsModal.value = { path: relPath, props };
    } catch (e) {
      if (seq === propsRequestSeq) handleError(e, wc.repoRoot);
    } finally {
      await refreshTranscript();
    }
  }

  async function refreshProps(relPath: string) {
    const wc = activeWc.value;
    if (!wc || !propsModal.value) return;
    const seq = ++propsRequestSeq;
    try {
      const props = await api.svnListProps(wc.path, relPath);
      if (seq !== propsRequestSeq || !propsModal.value || propsModal.value.path !== relPath) return;
      propsModal.value = { path: relPath, props };
    } catch (e) {
      if (seq === propsRequestSeq) handleError(e, wc.repoRoot);
    }
  }

  function closeProps() {
    propsRequestSeq += 1;
    propsModal.value = null;
  }

  async function setProp(relPath: string, name: string, value: string) {
    const wc = activeWc.value;
    if (!wc) return;
    try {
      await api.svnSetProp(wc.path, relPath, name, value);
      notify("success", t("propSaved"));
      await refreshProps(relPath);
      await refreshStatus();
    } catch (e) {
      handleError(e, wc.repoRoot);
    }
  }

  async function delProp(relPath: string, name: string): Promise<boolean> {
    const wc = activeWc.value;
    if (!wc) return false;
    try {
      await api.svnDelProp(wc.path, relPath, name);
      notify("success", t("propDeleted"));
      await refreshProps(relPath);
      await refreshStatus();
      return true;
    } catch (e) {
      handleError(e, wc.repoRoot);
      return false;
    }
  }

  async function createPatch(paths: string[], destFile: string) {
    const wc = activeWc.value;
    if (!wc) return;
    try {
      await api.svnCreatePatch(wc.path, paths, destFile, wc.repoRoot, wc.username);
      notify("success", t("patchSaved"));
    } catch (e) {
      handleError(e, wc.repoRoot);
    } finally {
      await refreshTranscript();
    }
  }

  async function applyPatch(patchFile: string) {
    const wc = activeWc.value;
    if (!wc) return;
    return await runWcAction(
      t("actionApplyPatch"),
      () => api.svnApplyPatch(wc.path, patchFile, false),
      t("patchApplied")
    );
  }

  async function saveAiKey(apiKey: string) {
    try {
      await api.saveAiApiKey(apiKey);
      // The backend stores the trimmed key or deletes the entry when blank; mirror
      // that here instead of reading the keychain back (which would prompt).
      hasAiKey.value = apiKey.trim().length > 0;
      notify("success", t("aiKeySavedToast"));
    } catch (e) {
      handleError(e);
    }
  }

  async function refreshAiKeyState() {
    hasAiKey.value = await api.hasAiApiKey().catch(() => hasAiKey.value);
  }

  function closeAiResult() {
    aiResultSeq += 1;
    aiResultModal.value = null;
  }

  async function runAiResult(title: string, task: () => Promise<string>) {
    const seq = ++aiResultSeq;
    aiResultModal.value = { title, loading: true, content: "", error: null };
    try {
      const content = await task();
      if (seq !== aiResultSeq) return;
      aiResultModal.value = { title, loading: false, content, error: null };
    } catch (e: unknown) {
      if (seq !== aiResultSeq) return;
      const msg =
        typeof e === "object" && e && "message" in e
          ? String((e as { message: string }).message)
          : String(e);
      aiResultModal.value = { title, loading: false, content: "", error: msg };
    }
  }

  async function reviewAiChanges(paths: string[]) {
    if (!ensureAiConfigured()) return;
    const wc = activeWc.value;
    if (!wc) return;
    if (wc.kind !== "git" && paths.length === 0) return;
    await runAiResult(t("aiReviewTitle"), () =>
      api.reviewAiDiff(wc.path, paths, effectiveLocale.value, wc.repoRoot, wc.username)
    );
  }

  async function summarizeAiGitCommit(
    commit: string,
    perspective?: "general" | "review" | "release" | "testing" | "risk" | "report"
  ) {
    if (!ensureAiConfigured()) return;
    const wc = activeWc.value;
    if (!wc || wc.kind !== "git") return;
    const mode = perspective ?? summaryPerspective.value;
    const modeLabels: Record<string, string> = {
      general: t("perspectiveGeneral"),
      review: t("perspectiveReview"),
      release: t("perspectiveRelease"),
      testing: t("perspectiveTesting"),
      risk: t("perspectiveRisk"),
      report: t("perspectiveReport"),
    };
    const title = `${t("aiSummarizeTitle")} · ${commit.slice(0, 8)} · ${modeLabels[mode] ?? mode}`;
    await runAiResult(title, () =>
      api.summarizeAiGitCommit(wc.path, commit, effectiveLocale.value, mode)
    );
  }

  async function summarizeAiRevisions(
    fromRev: number,
    toRev: number,
    perspective?: "general" | "review" | "release" | "testing" | "risk" | "report"
  ) {
    if (!ensureAiConfigured()) return;
    const { target, repoKey, username } = currentLogContext();
    if (!target) return;
    const mode = perspective ?? summaryPerspective.value;
    const modeLabels: Record<string, string> = {
      general: t("perspectiveGeneral"),
      review: t("perspectiveReview"),
      release: t("perspectiveRelease"),
      testing: t("perspectiveTesting"),
      risk: t("perspectiveRisk"),
      report: t("perspectiveReport"),
    };
    await runAiResult(`${t("aiSummarizeTitle")} · ${modeLabels[mode]}`, () =>
      api.summarizeAiRevision(
        target,
        fromRev,
        toRev,
        effectiveLocale.value,
        mode,
        repoKey,
        username
      )
    );
  }

  async function suggestAiConflict(relPath: string) {
    if (!ensureAiConfigured()) return;
    const wc = activeWc.value;
    if (!wc) return;
    await runAiResult(t("aiConflictTitle"), () =>
      api.suggestAiConflict(wc.path, relPath, effectiveLocale.value)
    );
  }

  async function requestAiConflictMerge(relPath: string) {
    if (!ensureAiConfigured()) return;
    const wc = activeWc.value;
    if (!wc) return;
    const seq = ++aiMergeSeq;
    aiMergePreview.value = { path: relPath, loading: true, merged: "", currentText: "", error: null };
    try {
      const [mergedResult, currentResult] = await Promise.allSettled([
        api.aiMergeSvnConflict(wc.path, relPath, effectiveLocale.value),
        api.svnReadWorkingFile(wc.path, relPath),
      ]);
      if (seq !== aiMergeSeq) return;
      if (mergedResult.status === "rejected") throw mergedResult.reason;
      const currentText = currentResult.status === "fulfilled" ? currentResult.value : "";
      aiMergePreview.value = {
        path: relPath,
        loading: false,
        merged: mergedResult.value,
        currentText,
        error: null,
      };
    } catch (e: unknown) {
      if (seq !== aiMergeSeq) return;
      const msg =
        typeof e === "object" && e && "message" in e
          ? String((e as { message: string }).message)
          : String(e);
      aiMergePreview.value = { path: relPath, loading: false, merged: "", currentText: "", error: msg };
    }
  }

  function closeAiConflictMerge() {
    aiMergeSeq += 1;
    aiMergePreview.value = null;
  }

  function confirmAiConflictMerge() {
    const preview = aiMergePreview.value;
    const wc = activeWc.value;
    if (!preview || preview.loading || preview.error || !wc) return;
    askConfirm({
      title: t("aiMergeConfirmTitle", { path: preview.path }),
      description: t("aiMergeConfirmDesc", { path: preview.path }),
      confirmLabel: t("aiMergeApply"),
      danger: true,
      onConfirm: async () => {
        const ok = await runWcAction(
          t("actionAiMerge"),
          () => api.svnApplyConflictMerge(wc.path, preview.path, preview.merged),
          t("aiMergeApplied", { path: preview.path })
        );
        if (ok) closeAiConflictMerge();
      },
    });
  }

  async function generateAiCommitMessage(paths: string[]): Promise<string | null> {
    if (!ensureAiConfigured()) return null;
    const wc = activeWc.value;
    if (!wc || paths.length === 0) return null;
    try {
      return await api.generateCommitMessage(
        wc.path,
        paths,
        effectiveLocale.value,
        wc.repoRoot,
        wc.username
      );
    } catch (e) {
      handleError(e, wc.repoRoot);
      return null;
    }
  }


  async function loadLogRangeDiff(fromRev: number, toRev: number) {
    const { target, repoKey, username } = currentLogContext();
    if (!target) return;
    const seq = ++logRangeRequestSeq;
    try {
      const unifiedDiff = await api.svnDiffRange(target, fromRev, toRev, repoKey, username);
      if (seq !== logRangeRequestSeq) return;
      logDiff.value = null;
      logRangeDiff.value = {
        path: `r${fromRev}:r${toRev}`,
        isBinary: false,
        isImage: false,
        isUnchanged: false,
        plainContent: null,
        unifiedDiff,
        baseImageDataUrl: null,
        workingImageDataUrl: null,
      };
      logCompareLabel.value = `r${fromRev}:r${toRev}`;
    } catch (e) {
      if (seq === logRangeRequestSeq) handleError(e, repoKey ?? target);
    } finally {
      await refreshTranscript();
    }
  }

  function clearLogRangeDiff() {
    logRangeRequestSeq++;
    logRangeDiff.value = null;
    logCompareLabel.value = null;
  }

  async function reverseMergeRevision(revision: number, pathFilter?: string | null) {
    const wc = activeWc.value;
    if (!wc) return;
    try {
      await api.svnReverseMerge(wc.path, revision, pathFilter ?? null, wc.repoRoot, wc.username);
      notify("success", t("reverseMergeDone", { rev: revision }));
      await refreshStatus();
      activeTab.value = "changes";
    } catch (e) {
      handleError(e, wc.repoRoot);
    } finally {
      await refreshTranscript();
    }
  }

  async function deleteRemoteEntry(url: string) {
    const auth = scopedRepoAuth(url);
    const repoKey = auth.repoKey ?? url;
    const username = auth.username;
    const name = url.split("/").filter(Boolean).pop() || "item";
    try {
      await api.svnDeleteRemote(url, t("remoteDeleteMsg", { name }), repoKey, username);
      notify("success", t("remoteDeleted"));
      await browseRepo(repoBrowseUrl.value);
    } catch (e) {
      handleError(e, repoKey);
    } finally {
      await refreshTranscript();
    }
  }

  async function moveRemoteEntry(srcUrl: string, newName: string) {
    const clean = newName.trim().replace(/^\/+|\/+$/g, "");
    if (!clean) return;
    const parent = srcUrl.replace(/\/+$/, "").split("/").slice(0, -1).join("/");
    const dstUrl = `${parent}/${clean}`;
    if (dstUrl === srcUrl) return;
    const auth = scopedRepoAuth(srcUrl);
    const repoKey = auth.repoKey ?? parent;
    const username = auth.username;
    try {
      await api.svnMoveRemote(srcUrl, dstUrl, t("remoteRenameMsg", { name: clean }), repoKey, username);
      notify("success", t("remoteRenamed"));
      await browseRepo(repoBrowseUrl.value);
    } catch (e) {
      handleError(e, repoKey);
    } finally {
      await refreshTranscript();
    }
  }

  async function importRemoteFile(localPath: string, dstUrl: string) {
    const auth = scopedRepoAuth(dstUrl);
    const repoKey = auth.repoKey ?? dstUrl;
    const username = auth.username;
    try {
      const baseName = localPath.split(/[\\/]/).filter(Boolean).pop() || "file";
      await api.svnImportRemote(localPath, dstUrl, t("remoteImportMsg", { name: baseName }), repoKey, username);
      notify("success", t("remoteImported"));
      await browseRepo(repoBrowseUrl.value);
    } catch (e) {
      handleError(e, repoKey);
    } finally {
      await refreshTranscript();
    }
  }

  async function exportRemote(target: string, dest: string) {
    const auth = scopedRepoAuth(target);
    const repoKey = auth.repoKey ?? target;
    const username = auth.username;
    try {
      await api.svnExport(target, dest, null, repoKey, username);
      notify("success", t("exportDone"));
    } catch (e) {
      handleError(e, repoKey);
    } finally {
      await refreshTranscript();
    }
  }

  async function relocateWorkingCopy(path: string, fromUrl: string, toUrl: string) {
    const wc = svnCopies.value.find(w => w.path === path);
    if (!wc) return;
    try {
      await api.svnRelocate(wc.path, fromUrl, toUrl);
      config.value = await api.loadWorkspace();
      notify("success", t("relocateDone"));
      await refreshStatus();
    } catch (e) {
      handleError(e, wc.repoRoot);
    } finally {
      await refreshTranscript();
    }
  }

  async function openWcInTerminal() {
    const wc = activeWc.value;
    if (!wc) return;
    try {
      await api.openInTerminal(wc.path);
    } catch (e) {
      handleError(e, wc.repoRoot);
    }
  }

  async function openExternalMerge(relPath: string) {
    const wc = activeWc.value;
    if (!wc) return;
    try {
      await api.openExternalMerge(wc.path, relPath);
    } catch (e) {
      handleError(e, wc.repoRoot);
    }
  }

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

  async function loadShelves() {
    const wc = activeWc.value;
    if (!wc) return;
    try {
      shelves.value = await api.listShelves(wc.path);
    } catch (e) {
      handleError(e, wc.repoRoot);
    }
  }

  async function openShelves() {
    showShelvesModal.value = true;
    await loadShelves();
  }

  async function saveShelf(paths: string[], name: string) {
    const wc = activeWc.value;
    if (!wc || paths.length === 0) return;
    try {
      shelves.value = await api.saveShelf(wc.path, paths, name, wc.repoRoot, wc.username);
      notify("success", t("shelfSaved"));
      checkedPaths.value = new Set();
      await refreshStatus();
    } catch (e) {
      handleError(e, wc.repoRoot);
    } finally {
      await refreshTranscript();
    }
  }

  async function restoreShelf(shelfId: string) {
    const wc = activeWc.value;
    if (!wc) return;
    try {
      await api.restoreShelf(wc.path, shelfId);
      shelves.value = await api.listShelves(wc.path);
      notify("success", t("shelfRestored"));
      await refreshStatus();
    } catch (e) {
      handleError(e, wc.repoRoot);
    } finally {
      await refreshTranscript();
    }
  }

  async function deleteShelf(shelfId: string) {
    const wc = activeWc.value;
    if (!wc) return;
    try {
      await api.deleteShelf(shelfId);
      shelves.value = await api.listShelves(wc.path);
    } catch (e) {
      handleError(e, wc.repoRoot);
    }
  }

  function askConfirm(opts: ConfirmDialogState) {
    confirmDialog.value = opts;
  }

  async function selectLogRevision(rev: number, pathFilter?: string | null) {
    logRangeRequestSeq++;
    logRangeDiff.value = null;
    logCompareLabel.value = null;
    selectedLogRev.value = rev;
    const { target, repoKey, username } = currentLogContext();
    if (!target) return;
    const seq = ++logDiffRequestSeq;
    try {
      const result = await api.svnDiffRevision(target, rev, pathFilter ?? null, repoKey, username);
      if (seq !== logDiffRequestSeq) return;
      logDiff.value = result;
    } catch (e) {
      if (seq !== logDiffRequestSeq) return;
      handleError(e, repoKey ?? target, () => selectLogRevision(rev, pathFilter));
    } finally {
      await refreshTranscript();
    }
  }

  async function openBlame(relPath: string) {
    blamePath.value = relPath;
    blameRevision.value = null;
    blameIgnoreWhitespace.value = false;
    blameInfo.value = null;
    activeTab.value = "blame";
    await reloadBlame();
  }

  async function reloadBlame() {
    const wc = activeWc.value;
    const relPath = blamePath.value;
    if (!wc || !relPath) return;
    const seq = ++blameRequestSeq;
    blameInfo.value = null;
    blameLoading.value = true;
    try {
      const lines = await api.svnBlameOpts(
        wc.path,
        relPath,
        blameRevision.value,
        blameIgnoreWhitespace.value,
        wc.repoRoot,
        wc.username
      );
      if (seq !== blameRequestSeq || wc.id !== activeWcId.value) return;
      blameLines.value = lines;
    } catch (e) {
      if (seq === blameRequestSeq) handleError(e, wc.repoRoot, () => reloadBlame());
    } finally {
      if (seq === blameRequestSeq) blameLoading.value = false;
      await refreshTranscript();
    }
  }

  async function loadRevisionInfo(rev: number) {
    const target = activeWc.value?.path ?? logRemoteUrl.value ?? activeRepo.value?.url;
    if (!target) return;
    const auth = scopedRepoAuth(target);
    const repoKey = auth.repoKey;
    const username = auth.username;
    const seq = ++blameInfoRequestSeq;
    try {
      const info = await api.svnRevisionInfo(target, rev, repoKey, username);
      if (seq !== blameInfoRequestSeq) return;
      blameInfo.value = info;
    } catch {
      // ignore
    }
  }

  async function browseRepo(url: string) {
    const seq = ++repoRequestSeq;
    repoBrowseUrl.value = url;
    repoLoading.value = true;
    // Only reuse stored credentials when the URL is inside a known repo scope.
    const auth = scopedRepoAuth(url);
    const repoKey = auth.repoKey ?? url;
    const username = auth.username;
    try {
      const entries = await api.svnList(url, repoKey, username);
      if (seq !== repoRequestSeq) return;
      repoEntries.value = entries;
    } catch (e) {
      if (seq === repoRequestSeq) handleError(e, repoKey, () => browseRepo(url));
    } finally {
      if (seq === repoRequestSeq) repoLoading.value = false;
      await refreshTranscript();
    }
  }

  async function addWorkingCopy(path: string, username?: string, group?: string, cloneUrl?: string): Promise<boolean> {
    const isClone = Boolean(cloneUrl);
    gitCloning.value = isClone;
    if (isClone) {
      gitCloneProgress.value = { active: true, percent: null, lines: [] };
      gitCloneCancelling.value = false;
      activeCloneTaskId = `git-clone-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
    try {
      const [cfg, id] = await api.addWorkingCopy(
        path,
        username,
        group,
        cloneUrl,
        isClone ? activeCloneTaskId : null
      );
      config.value = cfg;
      await selectWorkingCopy(id);
      showAddModal.value = false;
      notify("success", t("wcAdded"));
      return true;
    } catch (e) {
      handleError(e, undefined, (u) => addWorkingCopy(path, u ?? username, group, cloneUrl));
      return false;
    } finally {
      if (isClone) {
        activeCloneTaskId = null;
        gitCloneProgress.value = { ...gitCloneProgress.value, active: false };
        gitCloneCancelling.value = false;
      }
      gitCloning.value = false;
    }
  }

  async function removeWorkingCopy(id: string) {
    try {
      config.value = await api.removeWorkingCopy(id);
      clearCommitDraft(id);
      if (activeWcId.value === id) {
        activeWcId.value = config.value.workingCopies[0]?.id ?? null;
        if (activeWcId.value) await selectWorkingCopy(activeWcId.value);
        else {
          statusEntries.value = [];
          currentDiff.value = null;
        }
      }
    } catch (e) {
      handleError(e);
    }
  }

  async function addRepository(name: string, url: string, username?: string, group?: string): Promise<boolean> {
    try {
      config.value = await api.addRepository(name, url, username || null, group || null);
      const added = config.value.repositories.find((r) => r.url === url);
      if (added) {
        await selectRepository(added.id);
      }
      showAddModal.value = false;
      notify("success", t("repoAdded"));
      return true;
    } catch (e) {
      handleError(e, undefined, (u) => addRepository(name, url, u ?? username, group));
      return false;
    }
  }

  async function removeRepository(id: string) {
    try {
      config.value = await api.removeRepository(id);
      if (activeRepoId.value === id) {
        activeRepoId.value = null;
        repoEntries.value = [];
      }
    } catch (e) {
      handleError(e);
    }
  }

  async function checkoutRepo(url: string, dest: string, username?: string, group?: string): Promise<boolean> {
    if (busyAction.value) return false;
    busyAction.value = t("taskCheckout");
    const taskId = newTaskId();
    const auth = scopedRepoAuth(url);
    const repoKey = auth.repoKey ?? url;
    const effectiveUsername = username || auth.username;
    try {
      config.value = await api.svnCheckoutTask(
        taskId,
        url,
        dest,
        repoKey,
        effectiveUsername || null,
        group || null
      );
      const added = config.value.workingCopies.find((w) => w.path === dest);
      if (added) await selectWorkingCopy(added.id);
      showAddModal.value = false;
      notify("success", t("checkoutCompleted"));
      return true;
    } catch (e) {
      handleError(e, repoKey, (u) => checkoutRepo(url, dest, u ?? effectiveUsername, group));
      return false;
    } finally {
      busyAction.value = null;
      await refreshTranscript();
    }
  }

  function openAddModal(preset?: { mode?: "local" | "checkout" | "repo"; group?: string }) {
    addModalPreset.value = preset ?? {};
    showAddModal.value = true;
  }

  async function addGroup(kind: "wc" | "repo", name: string) {
    if (!name.trim()) return;
    try {
      config.value = await api.addGroup(kind, name.trim());
    } catch (e) {
      handleError(e);
    }
  }

  async function renameGroup(kind: "wc" | "repo", oldName: string, newName: string) {
    if (!newName.trim() || oldName === newName.trim()) return;
    try {
      config.value = await api.renameGroup(kind, oldName, newName.trim());
    } catch (e) {
      handleError(e);
    }
  }

  async function deleteGroup(kind: "wc" | "repo", name: string) {
    try {
      config.value = await api.deleteGroup(kind, name);
    } catch (e) {
      handleError(e);
    }
  }

  async function setWorkingCopyGroup(id: string, group: string | null) {
    try {
      config.value = await api.setWorkingCopyGroup(id, group);
    } catch (e) {
      handleError(e);
    }
  }

  async function setRepositoryGroup(id: string, group: string | null) {
    try {
      config.value = await api.setRepositoryGroup(id, group);
    } catch (e) {
      handleError(e);
    }
  }

  async function reorderWorkingCopy(
    id: string,
    group: string | null,
    beforeId: string | null
  ) {
    try {
      config.value = await api.reorderWorkingCopy(id, group, beforeId);
    } catch (e) {
      handleError(e);
    }
  }

  async function reorderRepository(id: string, group: string | null, beforeId: string | null) {
    try {
      config.value = await api.reorderRepository(id, group, beforeId);
    } catch (e) {
      handleError(e);
    }
  }

  async function reorderGroup(kind: "wc" | "repo", name: string, beforeName: string | null) {
    try {
      config.value = await api.reorderGroup(kind, name, beforeName);
    } catch (e) {
      handleError(e);
    }
  }

  async function completeAuth(
    username: string,
    retry?: (username?: string) => Promise<unknown> | unknown
  ) {
    authPrompt.value = null;
    notify("success", t("credsSaved"));
    if (retry) {
      try {
        await retry(username);
      } catch (e) {
        handleError(e, undefined, retry);
      }
      return;
    }
    if (activeTab.value === "repo" && repoBrowseUrl.value) {
      await browseRepo(repoBrowseUrl.value);
    } else if (activeWc.value) {
      await refreshStatus();
    }
  }

  async function saveAuth(username: string, password: string) {
    const prompt = authPrompt.value;
    if (!prompt) return;
    try {
      if (prompt.vcs === "git") {
        await git.saveCredentials(prompt.repoKey, username, password);
      } else {
        config.value = await api.saveCredentials({
          repoKey: prompt.repoKey,
          username,
          password,
          workingCopyId: prompt.workingCopyId ?? null,
          repoId: prompt.repoId ?? null,
        });
      }
      await completeAuth(username, prompt.retry);
    } catch (e) {
      handleError(e);
    }
  }

  async function finishGitAuth(username: string) {
    const prompt = authPrompt.value;
    if (!prompt || prompt.vcs !== "git") return;
    await completeAuth(username, prompt.retry);
  }

  async function deleteAuth(params: {
    repoKey: string;
    username: string;
    workingCopyId?: string | null;
    repoId?: string | null;
  }) {
    try {
      config.value = await api.deleteCredentials(params);
      notify("success", t("credsDeleted"));
    } catch (e) {
      handleError(e);
    }
  }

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
