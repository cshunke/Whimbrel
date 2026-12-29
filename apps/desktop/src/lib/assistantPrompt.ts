/** Shared natural-language output contract for every prose AI answer. */
export const AI_SUMMARY_MAX_BULLETS = 5;
export const AI_SUMMARY_MAX_CHARS = 150;
export const AI_OUTPUT_CONTRACT =
  `Output contract: conclusion first; default to at most ${AI_SUMMARY_MAX_BULLETS} bullets or ${AI_SUMMARY_MAX_CHARS} characters; one sentence per item; cite file:line (or revision/commit) where relevant; no greetings, apologies, or restating the question; no filler.`;

/** Quote repository-controlled values before embedding them in assistant prompts. */

export function quoteUntrusted(value: unknown): string {
  return JSON.stringify(String(value ?? ""));
}
