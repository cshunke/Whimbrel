import type { ComputedRef, Ref, ShallowRef } from "vue";
import { api } from "@/lib/tauri";
import { git } from "@/lib/git";
import { t } from "@/lib/i18n";
import { isSvnConflicted } from "@/lib/svnConflict";
import type {
  StatusEntry,
  TaskProgressEvent,
  WorkingCopy,
  WorkspaceConfig,
} from "@/types/svn";
import type { MainTab, WorkspaceSummary } from "./types";

export interface UpdateActionDeps {
  activeWc: ComputedRef<WorkingCopy | null>;
  activeWcId: Ref<string | null>;
  activeTab: Ref<MainTab>;
  config: Ref<WorkspaceConfig>;
  svnCopies: ComputedRef<WorkingCopy[]>;
  gitCopies: ComputedRef<WorkingCopy[]>;
  isGit: ComputedRef<boolean>;
  busyAction: Ref<string | null>;
  taskProgress: Ref<TaskProgressEvent | null>;
  activeTaskId: Ref<string | null>;
  showUpdateRevisionModal: Ref<boolean>;
  updateInProgress: Ref<boolean>;
  gitRefreshKey: Ref<number>;
  updateWorkspaceSummary: (id: string, summary: WorkspaceSummary) => void;
  selectWorkingCopy: (id: string) => Promise<void>;
  notify: (kind: "info" | "success" | "error", message: string) => void;
  handleError: (
    err: unknown,
    contextRepoKey?: string,
    retry?: (username?: string) => Promise<unknown> | unknown
  ) => void;
  refreshStatus: () => Promise<void>;
  refreshTranscript: () => Promise<void>;
  newTaskId: () => string;
  runWcAction: (
    label: string,
    fn: (usernameOverride?: string) => Promise<string | void>,
    successMessage?: string
  ) => Promise<boolean>;
}

export function createUpdateActions(deps: UpdateActionDeps) {
  const {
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
  } = deps;

  let batchCancelRequested = false;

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

  return {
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
  };
}
