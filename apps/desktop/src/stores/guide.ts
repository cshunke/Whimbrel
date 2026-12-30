import { defineStore } from "pinia";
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
import { useWorkspaceStore } from "@/stores/workspace";

export interface GuideTurn {
  question: string;
  answer: string;
  actionId: string | null;
  error: string | null;
}

export interface GuidePanelState {
  loading: boolean;
  question: string;
  answer: string;
  actionId: string | null;
  error: string | null;
  /** Completed earlier turns of this Guide conversation. */
  turns: GuideTurn[];
}

export const useGuideStore = defineStore("guide", () => {
  const panel = ref<GuidePanelState | null>(null);
  const picking = ref(false);
  let requestSeq = 0;
  let activeContext: GuidePromptContext | null = null;
  let activeSystemPrompt = "";
  let activeAllowedActions = new Set<string>();

  const isOpen = computed(() => panel.value !== null);

  function close() {
    requestSeq += 1;
    panel.value = null;
    activeContext = null;
    activeSystemPrompt = "";
    activeAllowedActions = new Set();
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

  async function requestAnswer(
    question: string,
    buildUserPrompt: (question: string) => string,
    turns: GuideTurn[]
  ): Promise<void> {
    const seq = ++requestSeq;
    panel.value = {
      loading: true,
      question,
      answer: "",
      actionId: null,
      error: null,
      turns,
    };
    try {
      const raw = await api.guideAsk(activeSystemPrompt, buildUserPrompt(question));
      if (seq !== requestSeq) return;
      const parsed = parseGuideResponse(raw, (id) => activeAllowedActions.has(id));
      panel.value = {
        loading: false,
        question,
        answer: parsed.answer || t("guideUnknown"),
        actionId: parsed.actionId,
        error: null,
        turns,
      };
    } catch (e: unknown) {
      if (seq !== requestSeq) return;
      const msg =
        typeof e === "object" && e && "message" in e
          ? String((e as { message: unknown }).message)
          : String(e);
      panel.value = {
        loading: false,
        question,
        answer: "",
        actionId: null,
        error: msg,
        turns,
      };
    }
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

    picking.value = false;
    activeContext = fullContext;
    activeAllowedActions = new Set(allowedActionIds);
    activeSystemPrompt = buildGuideSystemPrompt(entries, {
      locale: effectiveLocale.value,
      context: fullContext,
      allowedActionIds,
    });
    await requestAnswer(trimmed, (q) => buildGuideUserPrompt(q, fullContext), []);
  }

  /** Continue the current Guide conversation when the first answer was unclear. */
  async function askFollowUp(question: string): Promise<void> {
    const current = panel.value;
    const context = activeContext;
    const trimmed = question.trim();
    if (!trimmed || !current || !context || current.loading) return;
    const turns: GuideTurn[] = [
      ...current.turns,
      {
        question: current.question,
        answer: current.answer,
        actionId: current.actionId,
        error: current.error,
      },
    ];
    const history = turns
      .filter((turn) => turn.answer.trim().length > 0)
      .map((turn) => ({ question: turn.question, answer: turn.answer }));
    await requestAnswer(
      trimmed,
      (q) => buildGuideUserPrompt(q, context, history),
      turns
    );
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
    picking,
    isOpen,
    togglePicking,
    stopPicking,
    askPicked,
    askGuide,
    askFollowUp,
    runAction,
    close,
  };
});
