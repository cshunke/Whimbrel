import type { ComputedRef, Ref, ShallowRef } from "vue";
import { api } from "@/lib/tauri";
import { t } from "@/lib/i18n";
import type { StatusEntry, WorkingCopy, WorkspaceConfig } from "@/types/svn";
import type { MainTab } from "./types";

export interface FileActionDeps {
  activeWc: ComputedRef<WorkingCopy | null>;
  isGit: ComputedRef<boolean>;
  statusEntries: ShallowRef<StatusEntry[]>;
  commitConflictPaths: Ref<string[]>;
  svnCommitInProgress: Ref<boolean>;
  busyAction: Ref<string | null>;
  showCommitModal: Ref<boolean>;
  activeTab: Ref<MainTab>;
  config: Ref<WorkspaceConfig>;
  checkedPaths: Ref<Set<string>>;
  conflictedAmongCommitPaths: (paths: string[]) => string[];
  newTaskId: () => string;
  clearCommitDraft: (workspaceId?: string) => void;
  notify: (kind: "info" | "success" | "error", message: string) => void;
  handleError: (
    err: unknown,
    contextRepoKey?: string,
    retry?: (username?: string) => Promise<unknown> | unknown
  ) => void;
  refreshStatus: () => Promise<void>;
  refreshTranscript: () => Promise<void>;
  runWcAction: (
    label: string,
    fn: (usernameOverride?: string) => Promise<string | void>,
    successMessage?: string
  ) => Promise<boolean>;
}

export function createFileActions(deps: FileActionDeps) {
  const {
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
  } = deps;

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

  return {
    commitFiles,
    revertFiles,
    addFiles,
    deleteFiles,
    resolveFiles,
    lockFiles,
    unlockFiles,
    assignChangelist,
    removeChangelist,
  };
}
