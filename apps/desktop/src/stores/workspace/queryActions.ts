import type { ComputedRef, Ref, ShallowRef } from "vue";
import { api } from "@/lib/tauri";
import { t } from "@/lib/i18n";
import type {
  BlameLine,
  DiffResult,
  LogEntry,
  RepoBookmark,
  StatusEntry,
  SvnProperty,
  WorkingCopy,
  WorkspaceConfig,
} from "@/types/svn";
import type { MainTab } from "./types";

export interface QueryActionDeps {
  activeWc: ComputedRef<WorkingCopy | null>;
  activeWcId: Ref<string | null>;
  activeRepoId: Ref<string | null>;
  activeRepo: ComputedRef<RepoBookmark | null>;
  activeTab: Ref<MainTab>;
  config: Ref<WorkspaceConfig>;
  logEntries: ShallowRef<LogEntry[]>;
  logLoading: Ref<boolean>;
  logSearch: Ref<string>;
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
  propsModal: Ref<{ path: string; props: SvnProperty[] } | null>;
  scopedRepoAuth: (target: string) => { repoKey?: string; username?: string };
  browseRepo: (url: string) => Promise<void>;
  notify: (kind: "info" | "success" | "error", message: string) => void;
  handleError: (err: unknown, contextRepoKey?: string, retry?: (username?: string) => Promise<unknown> | unknown) => void;
  refreshStatus: () => Promise<void>;
  refreshTranscript: () => Promise<void>;
  runWcAction: (
    label: string,
    fn: (usernameOverride?: string) => Promise<string | void>,
    successMessage?: string
  ) => Promise<boolean>;
}

export function createQueryActions(deps: QueryActionDeps) {
  const {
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
  } = deps;

  let logDiffRequestSeq = 0;
  let logRequestSeq = 0;
  let blameRequestSeq = 0;
  let logRangeRequestSeq = 0;
  let propsRequestSeq = 0;
  let blameInfoRequestSeq = 0;

  function invalidateQueryRequests() {
    logDiffRequestSeq += 1;
    logRequestSeq += 1;
    blameRequestSeq += 1;
    logRangeRequestSeq += 1;
    propsRequestSeq += 1;
    blameInfoRequestSeq += 1;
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

  return {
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
  };
}
