import type { ComputedRef, Ref } from "vue";
import { api } from "@/lib/tauri";
import { effectiveLocale, t } from "@/lib/i18n";
import type { WorkingCopy } from "@/types/svn";
import type { ConfirmDialogState } from "./types";

type Perspective = "general" | "review" | "release" | "testing" | "risk" | "report";

export interface AiActionDeps {
  activeWc: ComputedRef<WorkingCopy | null>;
  hasAiKey: Ref<boolean>;
  aiResultModal: Ref<{
    title: string;
    loading: boolean;
    content: string;
    error: string | null;
  } | null>;
  aiMergePreview: Ref<{
    path: string;
    loading: boolean;
    merged: string;
    currentText: string;
    error: string | null;
  } | null>;
  summaryPerspective: Ref<Perspective>;
  ensureAiConfigured: () => boolean;
  currentLogContext: () => { target?: string; repoKey?: string; username?: string };
  askConfirm: (opts: ConfirmDialogState) => void;
  runWcAction: (
    label: string,
    fn: (usernameOverride?: string) => Promise<string | void>,
    successMessage?: string
  ) => Promise<boolean>;
  notify: (kind: "info" | "success" | "error", message: string) => void;
  handleError: (
    err: unknown,
    contextRepoKey?: string,
    retry?: (username?: string) => Promise<unknown> | unknown
  ) => void;
}

export function createAiActions(deps: AiActionDeps) {
  const {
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
  } = deps;

  let aiResultSeq = 0;
  let aiMergeSeq = 0;

  function invalidateAiResult() {
    aiResultSeq += 1;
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

  return {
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
  };
}
