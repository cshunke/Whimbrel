import type { ComputedRef, Ref } from "vue";
import { api } from "@/lib/tauri";
import { t } from "@/lib/i18n";
import type { WorkingCopy, WorkspaceConfig } from "@/types/svn";

export interface RemoteActionDeps {
  activeWc: ComputedRef<WorkingCopy | null>;
  svnCopies: ComputedRef<WorkingCopy[]>;
  config: Ref<WorkspaceConfig>;
  repoBrowseUrl: Ref<string>;
  scopedRepoAuth: (target: string) => { repoKey?: string; username?: string };
  browseRepo: (url: string) => Promise<void>;
  refreshStatus: () => Promise<void>;
  notify: (kind: "info" | "success" | "error", message: string) => void;
  handleError: (err: unknown, contextRepoKey?: string) => void;
  refreshTranscript: () => Promise<void>;
}

export function createRemoteActions(deps: RemoteActionDeps) {
  const {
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
  } = deps;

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

  return {
    deleteRemoteEntry,
    moveRemoteEntry,
    importRemoteFile,
    exportRemote,
    relocateWorkingCopy,
    openWcInTerminal,
    openExternalMerge,
  };
}
