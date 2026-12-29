/** Quote repository-controlled values before embedding them in assistant prompts. */

export function quoteUntrusted(value: unknown): string {
  return JSON.stringify(String(value ?? ""));
}
