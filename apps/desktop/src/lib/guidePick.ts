import type { GuidePromptContext } from "./guidePrompt";

/** Elements annotated with any guide context attribute can be picked by Guide inspect mode. */
export const GUIDE_TARGET_SELECTOR =
  "[data-guide-view],[data-guide-dialog],[data-guide-control],[data-guide-surface],[data-guide-command]";

export interface GuidePickElement {
  getAttribute(name: string): string | null;
  closest(selector: string): GuidePickElement | null;
  parentElement?: GuidePickElement | null;
}

const ATTR_KEYS: Array<[attribute: string, key: keyof GuidePromptContext]> = [
  ["data-guide-view", "view"],
  ["data-guide-dialog", "dialog"],
  ["data-guide-control", "control"],
  ["data-guide-surface", "surface"],
  ["data-guide-command", "command"],
  ["data-guide-error", "errorMessage"],
];

/**
 * Resolve the Guide context for a clicked element. Walks annotated ancestors
 * from nearest to outermost so inner attributes win while the surrounding
 * view/surface still fills in the shared context.
 */
export function guideContextFromElement(
  target: GuidePickElement | null
): Partial<GuidePromptContext> | null {
  let host = target?.closest(GUIDE_TARGET_SELECTOR) ?? null;
  if (!host) return null;
  const context: Partial<GuidePromptContext> = {};
  let matched = false;
  while (host) {
    for (const [attribute, key] of ATTR_KEYS) {
      const value = host.getAttribute(attribute);
      if (!value || context[key] !== undefined) continue;
      if (key === "view" || key === "dialog" || key === "control" || key === "surface" || key === "command" || key === "errorMessage") {
        context[key] = value;
        matched = true;
      }
    }
    host = host.parentElement?.closest(GUIDE_TARGET_SELECTOR) ?? null;
  }
  return matched ? context : null;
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
  if (context.control) return "guideQuestionControl";
  return "guideQuestionView";
}
