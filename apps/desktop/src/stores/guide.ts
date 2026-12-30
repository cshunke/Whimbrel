import { acceptHMRUpdate, defineStore } from "pinia";
import { computed, ref } from "vue";
import { api } from "@/lib/tauri";
import { effectiveLocale, t } from "@/lib/i18n";
import {
  activeGuideView,
  findGuideCommandEntry,
  findGuideEntry,
  selectGuideEntries,
} from "@/lib/guideIndex";
import {
  buildGuideSystemPrompt,
  buildGuideUserPrompt,
  parseGuideResponse,
  type GuidePromptContext,
} from "@/lib/guidePrompt";
import { guidePickQuestionKey } from "@/lib/guidePick";
import {
  canRunGuideAction,
  executeGuideAction,
  guideActionIdsForVcs,
} from "@/lib/guideActions";
import { useAssistantStore } from "@/stores/assistant";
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
  const picking = ref(false);
  let requestSeq = 0;

  const isOpen = computed(() => panel.value !== null);

  function close() {
    requestSeq += 1;
    panel.value = null;
  }

  function togglePicking() {
    if (picking.value) {
      picking.value = false;
      return;
    }
    if (panel.value) close();
    picking.value = true;
  }

  function stopPicking() {
    picking.value = false;
  }

  /** Explain the clicked UI target from Guide inspect mode. */
  async function askPicked(context: Partial<GuidePromptContext>): Promise<void> {
    picking.value = false;
    await askGuide(t(guidePickQuestionKey(context)), context);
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
    const vcsActions = guideActionIdsForVcs(ws.isGit);
    const vcsAllowedActions = new Set(vcsActions);
    const focusEntry =
      (fullContext.control ? findGuideEntry(fullContext.control) : undefined) ?? commandEntry;
    const focusEntries = focusEntry
      ? entries.filter(
          (entry) =>
            entry.id === focusEntry.id ||
            (focusEntry.operation !== undefined && entry.id === focusEntry.operation)
        )
      : [];
    const allowedActionIds = focusEntry
      ? Array.from(
          new Set(
            focusEntries
              .map((entry) => entry.action)
              .filter((id): id is string => Boolean(id) && vcsAllowedActions.has(id as string))
          )
        )
      : vcsActions;
    const systemPrompt = buildGuideSystemPrompt(entries, {
      locale: effectiveLocale.value,
      context: fullContext,
      allowedActionIds,
    });
    const allowed = new Set(allowedActionIds);

    picking.value = false;
    const seq = ++requestSeq;
    panel.value = {
      loading: true,
      question: trimmed,
      answer: "",
      actionId: null,
      error: null,
    };
    try {
      const raw = await api.guideAsk(systemPrompt, buildGuideUserPrompt(trimmed, fullContext));
      if (seq !== requestSeq) return;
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

  /**
   * Hand a Guide follow-up question to the right-side AI chat panel, seeding it
   * with the Guide exchange so the answer has the same context.
   */
  function continueInAssistant(question: string): boolean {
    const current = panel.value;
    const trimmed = question.trim();
    if (!current || !trimmed || current.loading) return false;
    const history = current.answer.trim()
      ? [{ question: current.question, answer: current.answer }]
      : [];
    const started = useAssistantStore().startFromGuide(history, trimmed);
    if (started) close();
    return started;
  }

  /** Run the panel's whitelisted action through existing Operations/Tools. */
  async function runAction(): Promise<boolean> {
    const id = panel.value?.actionId;
    const ws = useWorkspaceStore();
    if (!id || !canRunGuideAction(ws, id)) return false;
    close();
    return await executeGuideAction(ws, id);
  }

  return {
    panel,
    picking,
    isOpen,
    togglePicking,
    stopPicking,
    askPicked,
    askGuide,
    continueInAssistant,
    runAction,
    close,
  };
});

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useGuideStore, import.meta.hot));
}
