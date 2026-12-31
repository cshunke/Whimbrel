import type { ComputedRef, Ref, ShallowRef } from "vue";
import { api } from "@/lib/tauri";
import { t } from "@/lib/i18n";
import { appendCloneProgress, type CloneProgressState } from "@/lib/gitCloneProgress";
import type { DiffResult, RepoListEntry, StatusEntry, WorkingCopy, WorkspaceConfig } from "@/types/svn";

export interface WorkspaceActionDeps {
  activeWcId: Ref<string | null>;
  activeRepoId: Ref<string | null>;
  config: Ref<WorkspaceConfig>;
  statusEntries: ShallowRef<StatusEntry[]>;
  currentDiff: ShallowRef<DiffResult | null>;
  repoBrowseUrl: Ref<string>;
  repoEntries: ShallowRef<RepoListEntry[]>;
  repoLoading: Ref<boolean>;
  showAddModal: Ref<boolean>;
  gitCloning: Ref<boolean>;
  gitCloneProgress: Ref<CloneProgressState>;
  gitCloneCancelling: Ref<boolean>;
  busyAction: Ref<string | null>;
  scopedRepoAuth: (target: string) => { repoKey?: string; username?: string };
  selectWorkingCopy: (id: string) => Promise<void>;
  selectRepository: (id: string) => Promise<void>;
  clearCommitDraft: (workspaceId?: string) => void;
  newTaskId: () => string;
  notify: (kind: "info" | "success" | "error", message: string) => void;
  handleError: (
    err: unknown,
    contextRepoKey?: string,
    retry?: (username?: string) => Promise<unknown> | unknown
  ) => void;
  refreshTranscript: () => Promise<void>;
}

export function createWorkspaceActions(deps: WorkspaceActionDeps) {
  const {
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
    selectWorkingCopy,
    selectRepository,
    clearCommitDraft,
    newTaskId,
    notify,
    handleError,
    refreshTranscript,
  } = deps;

  let activeCloneTaskId: string | null = null;
  let repoRequestSeq = 0;

  function invalidateRepoRequest() {
    repoRequestSeq += 1;
  }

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

  return {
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
  };
}
