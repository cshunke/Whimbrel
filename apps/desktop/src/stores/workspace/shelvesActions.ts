import type { ComputedRef, Ref } from "vue";
import { api } from "@/lib/tauri";
import { t } from "@/lib/i18n";
import type { Shelf, WorkingCopy } from "@/types/svn";

export interface ShelvesActionDeps {
  activeWc: ComputedRef<WorkingCopy | null>;
  shelves: Ref<Shelf[]>;
  showShelvesModal: Ref<boolean>;
  checkedPaths: Ref<Set<string>>;
  notify: (kind: "info" | "success" | "error", message: string) => void;
  handleError: (err: unknown, contextRepoKey?: string) => void;
  refreshStatus: () => Promise<void>;
  refreshTranscript: () => Promise<void>;
}

export function createShelvesActions(deps: ShelvesActionDeps) {
  const {
    activeWc,
    shelves,
    showShelvesModal,
    checkedPaths,
    notify,
    handleError,
    refreshStatus,
    refreshTranscript,
  } = deps;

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

  return {
    loadShelves,
    openShelves,
    saveShelf,
    restoreShelf,
    deleteShelf,
  };
}
