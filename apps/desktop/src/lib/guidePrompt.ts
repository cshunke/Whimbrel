import { AI_OUTPUT_CONTRACT } from "./assistantPrompt";
import { formatGuideEntries, type GuideSelectionContext } from "./guideIndex";
import type { GuideEntry } from "./guideTypes";

export interface GuidePromptContext extends GuideSelectionContext {
  errorMessage?: string | null;
  command?: string | null;
  controlLabel?: string | null;
}

export interface GuideSystemPromptOptions {
  locale: "en-US" | "zh-CN";
  context: GuidePromptContext;
  allowedActionIds: string[];
}

export interface GuideAnswer {
  answer: string;
  actionId: string | null;
}

export function stripGuideCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("```")) return trimmed;
  const firstNewline = trimmed.indexOf("\n");
  const withoutOpening = firstNewline === -1 ? trimmed.slice(3) : trimmed.slice(firstNewline + 1);
  const closing = withoutOpening.lastIndexOf("```");
  if (closing === -1) return withoutOpening.trim();
  return withoutOpening.slice(0, closing).trim();
}

export function buildGuideSystemPrompt(
  entries: GuideEntry[],
  options: GuideSystemPromptOptions
): string {
  const language =
    options.locale === "zh-CN" ? "Simplified Chinese (简体中文)" : "English";
  const actions = options.allowedActionIds.length
    ? options.allowedActionIds.join(", ")
    : "(none)";
  const contextBits: string[] = [];
  if (options.context.vcs) contextBits.push(`vcs=${options.context.vcs}`);
  if (options.context.view) contextBits.push(`view=${options.context.view}`);
  if (options.context.dialog) contextBits.push(`dialog=${options.context.dialog}`);
  if (options.context.control) contextBits.push(`selected=${options.context.control}`);
  if (options.context.controlLabel) contextBits.push(`clicked=${options.context.controlLabel}`);
  if (options.context.surface) contextBits.push(`surface=${options.context.surface}`);
  if (options.context.command) contextBits.push(`command=${options.context.command}`);
  if (options.context.errorMessage) {
    contextBits.push(`error=${options.context.errorMessage}`);
  }

  return [
    "You are Guide inside Kestrel, a desktop Git and Subversion client.",
    `Reply in ${language}.`,
    "Answer ONLY from the curated Kestrel feature index entries provided below.",
    'If those entries do not cover the question, reply with an explicit "I don\'t know." and nothing invented.',
    "Never invent features, menus, controls, Operations, or behavior that are not in the provided entries.",
    "A clicked label names the control the user picked; explain that control from the matching provided entry. If no provided entry clearly matches the clicked label, explain the surrounding view or context instead of inventing a control.",
    "Sound like a helpful teammate chatting, not a manual: plain everyday words, direct and practical.",
    "Explain what the thing is for and what the user can do with it, ideally with one concrete example using visible UI labels; skip spec-style details like exact placement or internal mechanics unless needed to avoid a mistake.",
    "Rewrite the entry facts in your own natural words. Never copy the entry wording or field labels, and never mention internal ids (such as control-svn-filters, op-update, or view-svn-changes), brackets, the feature index, or implementation details.",
    "In Simplified Chinese, write natural conversational Chinese like a native-speaking colleague; avoid translationese and instruction-manual phrasing.",
    'Example of the right tone: "Commit saves the changes you checked to the repository; Kestrel asks for a message first." Avoid: "This is the Commit control (op-commit), located in the titlebar, which triggers the commit Operation."',
    'In Simplified Chinese: "提交就是把勾选的改动传到仓库，提交前会让你写说明。" rather than "这是提交按钮（op-commit），位于标题栏……".',
    "Answers must be 1-3 short, natural sentences.",
    "If earlier conversation is provided, treat the new question as a follow-up: clarify or correct the previous answer in fresh words, with a concrete example if it helps, instead of repeating it.",
    "CLI commands may appear only as explanations of what Kestrel ran or which Operation a command maps to; never instruct the user to run commands in a terminal.",
    AI_OUTPUT_CONTRACT,
    `Return ONLY a JSON object: {"answer":"...","actionId":"<optional allowed id>"}. actionId must be one of: ${actions}. Omit actionId when no button should be offered.`,
    contextBits.length ? `Current interface context: ${contextBits.join(" | ")}` : "Current interface context: (none)",
    "Curated feature index:",
    formatGuideEntries(entries),
  ].join("\n");
}

export interface GuideHistoryTurn {
  question: string;
  answer: string;
}

export function buildGuideUserPrompt(
  question: string,
  context?: GuidePromptContext,
  history: GuideHistoryTurn[] = []
): string {
  const lines: string[] = [];
  const answered = history.filter((turn) => turn.answer.trim().length > 0);
  if (answered.length > 0) {
    lines.push("Earlier in this conversation:");
    for (const turn of answered) {
      lines.push(`User: ${turn.question.trim()}`);
      lines.push(`Guide: ${turn.answer.trim()}`);
    }
    lines.push("");
  }
  lines.push(`Question: ${question.trim()}`);
  if (context?.controlLabel) lines.push(`Clicked control: ${context.controlLabel}`);
  if (context?.errorMessage) lines.push(`Visible error: ${context.errorMessage}`);
  if (context?.command) lines.push(`Transcript command: ${context.command}`);
  return lines.join("\n");
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Safety net: never surface internal feature-index ids even if the model echoes one. */
export function stripInternalGuideIds(text: string): string {

  return text
    .replace(
      /\s*[（(]\s*(?:control|view|op|operation|error|empty|concept|command)-[a-z0-9-]+\s*[)）]/gi,
      ""
    )
    .replace(/\s+([，。．.!?！？；;：:])/g, "$1")
    .trim();
}

export function parseGuideResponse(
  raw: string,
  isAllowedAction: (id: string) => boolean
): GuideAnswer {
  const cleaned = stripGuideCodeFences(raw);
  const candidates = [cleaned];
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) candidates.push(cleaned.slice(start, end + 1));

  for (const candidate of candidates) {
    const parsed = tryParseJson(candidate);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) continue;
    const record = parsed as Record<string, unknown>;
    if (typeof record.answer !== "string") continue;
    const rawAction =
      typeof record.actionId === "string"
        ? record.actionId
        : typeof record.action === "string"
          ? record.action
          : null;
    const actionId =
      rawAction && isAllowedAction(rawAction) ? rawAction : null;
    return { answer: stripInternalGuideIds(record.answer), actionId };
  }
  return { answer: stripInternalGuideIds(cleaned), actionId: null };
}
