import { GUIDE_INDEX } from "./guideIndex";
import type { GuidePromptContext } from "./guidePrompt";
import type { GuideEntry } from "./guideTypes";

/** Elements annotated with any guide context attribute can be picked by Guide inspect mode. */
export const GUIDE_TARGET_SELECTOR =
  "[data-guide-view],[data-guide-dialog],[data-guide-control],[data-guide-surface],[data-guide-command]";

/** Clickable controls are explained by their own label even without a data-guide annotation. */
export const GUIDE_INTERACTIVE_SELECTOR =
  "button,a,input,select,textarea,summary,[role='button'],[role='menuitem'],[role='tab'],[role='checkbox'],[role='switch']";

export interface GuidePickElement {
  getAttribute(name: string): string | null;
  closest(selector: string): GuidePickElement | null;
  parentElement?: GuidePickElement | null;
  textContent?: string | null;
}

type GuideContextAttrKey =
  | "view"
  | "dialog"
  | "control"
  | "surface"
  | "command"
  | "errorMessage";

const ATTR_KEYS: Array<[attribute: string, key: GuideContextAttrKey]> = [
  ["data-guide-view", "view"],
  ["data-guide-dialog", "dialog"],
  ["data-guide-control", "control"],
  ["data-guide-surface", "surface"],
  ["data-guide-command", "command"],
  ["data-guide-error", "errorMessage"],
];

function normalizeLabel(label: string | null | undefined): string {
  return (label ?? "")
    .toLowerCase()
    .replace(/…|\.\.\./g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function labelScore(entry: GuideEntry, wanted: string): number {
  const name = normalizeLabel(entry.name);
  if (name === wanted) return 100;
  let score = 0;
  for (const keyword of entry.keywords ?? []) {
    const key = normalizeLabel(keyword);
    if (!key || key.length < 2) continue;
    if (key === wanted) {
      score = Math.max(score, 90);
    } else if (wanted.includes(key) && key.length / wanted.length >= 0.5) {
      score = Math.max(score, 60 + Math.round((key.length / wanted.length) * 30));
    } else if (key.includes(wanted) && wanted.length / key.length >= 0.5) {
      score = Math.max(score, 55 + Math.round((wanted.length / key.length) * 25));
    }
  }
  return score;
}

/** Match a clicked control's accessible label against curated feature-index entries. */
export function findGuideEntryByLabel(
  label: string | null | undefined,
  context: Partial<GuidePromptContext> = {}
): GuideEntry | undefined {
  const wanted = normalizeLabel(label);
  if (!wanted) return undefined;
  const vcs = context.view?.startsWith("git-")
    ? "git"
    : context.view?.startsWith("svn-")
      ? "svn"
      : undefined;
  const candidates = GUIDE_INDEX.filter(
    (entry) =>
      (entry.kind === "control" || entry.kind === "operation" || entry.kind === "view") &&
      (!vcs || !entry.vcs || entry.vcs === vcs)
  );
  const relevant = context.view
    ? candidates.filter((entry) => entry.contexts.includes(context.view!))
    : [];
  const pickBest = (pool: GuideEntry[]): GuideEntry | undefined => {
    let best: GuideEntry | undefined;
    let bestScore = 0;
    for (const entry of pool) {
      const score = labelScore(entry, wanted);
      if (score > bestScore) {
        best = entry;
        bestScore = score;
      }
    }
    return best;
  };
  return pickBest(relevant) ?? pickBest(candidates);
}

function accessibleLabel(el: GuidePickElement): string | null {
  for (const attribute of ["title", "aria-label"]) {
    const value = el.getAttribute(attribute)?.trim();
    if (value) return value;
  }
  const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  return text.length > 80 ? text.slice(0, 80) : text;
}

/**
 * Resolve the Guide context for a clicked element. Walks annotated ancestors
 * from nearest to outermost so inner attributes win while the surrounding
 * view/surface still fills in the shared context. When the click lands on an
 * interactive control, its own label overrides an inherited container/view
 * explanation so "this button" explains the button, not the whole view.
 */
export function guideContextFromElement(
  target: GuidePickElement | null
): Partial<GuidePromptContext> | null {
  if (!target) return null;
  const context: Partial<GuidePromptContext> = {};
  let host = target.closest(GUIDE_TARGET_SELECTOR) ?? null;
  while (host) {
    for (const [attribute, key] of ATTR_KEYS) {
      const value = host.getAttribute(attribute);
      if (!value || context[key] !== undefined) continue;
      context[key] = value;
    }
    host = host.parentElement?.closest(GUIDE_TARGET_SELECTOR) ?? null;
  }

  const interactive = target.closest(GUIDE_INTERACTIVE_SELECTOR);
  if (interactive && !interactive.getAttribute("data-guide-control")) {
    const label = accessibleLabel(interactive);
    if (label) {
      const inferred = findGuideEntryByLabel(label, context);
      if (inferred) {
        context.control = inferred.id;
      } else {
        context.controlLabel = label;
      }
    }
  }

  return Object.keys(context).length > 0 ? context : null;
}

export type GuidePickQuestionKey =
  | "guideQuestionView"
  | "guideQuestionControl"
  | "guideQuestionEmpty"
  | "guideQuestionError"
  | "guideQuestionCommand";

/** Pick the localized question template that matches the clicked target. */
export function guidePickQuestionKey(
  context: Partial<GuidePromptContext>
): GuidePickQuestionKey {
  if (context.command) return "guideQuestionCommand";
  if (context.surface === "error") return "guideQuestionError";
  if (context.surface === "empty-state") return "guideQuestionEmpty";
  if (context.control || context.controlLabel) return "guideQuestionControl";
  return "guideQuestionView";
}
