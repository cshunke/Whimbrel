export type UpdateRevisionChoice = "head" | "revision";

export type ParsedUpdateRevision =
  | { valid: true; revision: number | null }
  | { valid: false };

/**
 * Parse the Update to Revision dialog input. `head` updates to HEAD (no revision);
 * `revision` requires a positive safe integer.
 */
export function parseUpdateRevision(
  choice: UpdateRevisionChoice,
  input: string
): ParsedUpdateRevision {
  if (choice === "head") return { valid: true, revision: null };
  const trimmed = input.trim();
  if (!/^[1-9]\d*$/.test(trimmed)) return { valid: false };
  const revision = Number(trimmed);
  if (!Number.isSafeInteger(revision)) return { valid: false };
  return { valid: true, revision };
}
