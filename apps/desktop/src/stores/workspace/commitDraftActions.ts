import type { Ref } from "vue";
import {
  clearCommitDraft as clearStoredCommitDraft,
  readCommitDraft,
  writeCommitDraft,
  type CommitDraft,
  type CommitDraftInput,
} from "@/lib/commitDraft";

export interface CommitDraftActionDeps {
  activeWcId: Ref<string | null>;
  isGit: Ref<boolean>;
  gitCommitDraftMessage: Ref<string | null>;
  commitDraftMessage: Ref<string | null>;
  commitDraftUnversioned: Ref<string[] | null>;
  gitCommitSucceededSeq: Ref<number>;
  showGitCommitModal: Ref<boolean>;
}

export function createCommitDraftActions(deps: CommitDraftActionDeps) {
  const {
    activeWcId,
    isGit,
    gitCommitDraftMessage,
    commitDraftMessage,
    commitDraftUnversioned,
    gitCommitSucceededSeq,
    showGitCommitModal,
  } = deps;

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

  return {
    flushCommitDraftSave,
    loadCommitDraft,
    consumeCommitDraft,
    saveCommitDraft,
    clearCommitDraft,
    markGitCommitSucceeded,
  };
}
