import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { api } from "@/lib/tauri";
import { effectiveLocale, t } from "@/lib/i18n";
import { activeGuideView, findGuideCommandEntry, selectGuideEntries } from "@/lib/guideIndex";
import {
  buildGuideSystemPrompt,
  buildGuideUserPrompt,
  parseGuideResponse,
  type GuidePromptContext,
} from "@/lib/guidePrompt";
import {
  canRunGuideAction,
  executeGuideAction,
  guideActionIdsForVcs,
} from "@/lib/guideActions";
import { useWorkspaceStore } from "@/stores/workspace";

export interface GuidePanelState {
  loading: boolean;
  question: string;
  answer: string;
  actionId: string | null;
  error: string | null;
}

export const useGuideStore = defineStore("guide", () => {
  const panel = ref<GuidePanelState | null>(null);
  let requestSeq = 0;

  const isOpen = computed(() => panel.value !== null);

  function close() {
    requestSeq += 1;
    panel.value = null;
  }

  async function askGuide(
    question: string,
    context: Partial<GuidePromptContext> = {}
  ): Promise<void> {
    const ws = useWorkspaceStore();
    if (!ws.ensureAiConfigured()) return;
    const trimmed = question.trim();
    if (!trimmed) return;

    const view =
      context.view ??
      (context.command
        ? "transcript"
        : activeGuideView(ws.isGit, ws.isGit ? ws.gitTab : ws.activeTab));
    const vcs = ws.isGit ? "git" : "svn";
    const fullContext: GuidePromptContext = { ...context, view, vcs };
    const commandEntry = fullContext.command
      ? findGuideCommandEntry(fullContext.command)
      : undefined;
    const entries = selectGuideEntries({
      view: fullContext.view,
      dialog: fullContext.dialog,
      control: fullContext.control,
      surface: fullContext.surface,
      commandEntryId: commandEntry?.id ?? fullContext.commandEntryId,
      vcs: fullContext.vcs,
    });
    const allowedActionIds = guideActionIdsForVcs(ws.isGit);
    const systemPrompt = buildGuideSystemPrompt(entries, {
      locale: effectiveLocale.value,
      context: fullContext,
      allowedActionIds,
    });
    const userPrompt = buildGuideUserPrompt(trimmed, fullContext);

    const seq = ++requestSeq;
    panel.value = {
      loading: true,
      question: trimmed,
      answer: "",
      actionId: null,
      error: null,
    };
    try {
      const raw = await api.guideAsk(systemPrompt, userPrompt);
      if (seq !== requestSeq) return;
      const allowed = new Set(allowedActionIds);
      const parsed = parseGuideResponse(raw, (id) => allowed.has(id));
      panel.value = {
        loading: false,
        question: trimmed,
        answer: parsed.answer || t("guideUnknown"),
        actionId: parsed.actionId,
        error: null,
      };
    } catch (e: unknown) {
      if (seq !== requestSeq) return;
      const msg =
        typeof e === "object" && e && "message" in e
          ? String((e as { message: unknown }).message)
          : String(e);
      panel.value = {
        loading: false,
        question: trimmed,
        answer: "",
        actionId: null,
        error: msg,
      };
    }
  }

  /** Run the panel's whitelisted "去做" action through existing Operations/Tools. */
  async function runAction(): Promise<boolean> {
    const id = panel.value?.actionId;
    const ws = useWorkspaceStore();
    if (!id || !canRunGuideAction(ws, id)) return false;
    close();
    return await executeGuideAction(ws, id);
  }

  return {
    panel,
    isOpen,
    askGuide,
    runAction,
    close,
  };
});
