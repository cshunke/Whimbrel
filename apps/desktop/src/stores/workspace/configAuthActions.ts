import type { ComputedRef, Ref } from "vue";
import { api } from "@/lib/tauri";
import { git } from "@/lib/git";
import { t } from "@/lib/i18n";
import type { WorkingCopy, WorkspaceConfig } from "@/types/svn";
import type { MainTab } from "./types";

export interface ConfigAuthActionDeps {
  config: Ref<WorkspaceConfig>;
  showAddModal: Ref<boolean>;
  addModalPreset: Ref<{ mode?: "local" | "checkout" | "repo"; group?: string }>;
  authPrompt: Ref<{
    vcs: "svn" | "git";
    repoKey: string;
    workingCopyId?: string | null;
    repoId?: string | null;
    message?: string;
    retry?: (username?: string) => Promise<unknown> | unknown;
  } | null>;
  activeWc: ComputedRef<WorkingCopy | null>;
  activeTab: Ref<MainTab>;
  repoBrowseUrl: Ref<string>;
  browseRepo: (url: string) => Promise<void>;
  refreshStatus: () => Promise<void>;
  notify: (kind: "info" | "success" | "error", message: string) => void;
  handleError: (
    err: unknown,
    contextRepoKey?: string,
    retry?: (username?: string) => Promise<unknown> | unknown
  ) => void;
}

export function createConfigAuthActions(deps: ConfigAuthActionDeps) {
  const {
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
  } = deps;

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
  };
}
