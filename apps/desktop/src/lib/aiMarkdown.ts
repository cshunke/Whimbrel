/** Render the assistant's lightweight markdown safely, without string-replacement pitfalls. */

export function escapeAssistantHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function renderInline(escaped: string): string {
  return escaped
    .replace(/`([^`\n]+)`/g, (_match, code: string) => `<code class="ai-inline">${code}</code>`)
    .replace(/\*\*([^*\n]+)\*\*/g, (_match, strong: string) => `<strong>${strong}</strong>`)
    .replace(/\n/g, "<br/>");
}

export function renderAssistantMarkdown(text: string): string {
  const parts = escapeAssistantHtml(text).split(/(```[a-zA-Z0-9_-]*\n?[\s\S]*?```)/g);
  return parts
    .map((part) => {
      if (part.startsWith("```")) {
        const code = part
          .replace(/^```[a-zA-Z0-9_-]*\n?/, "")
          .replace(/```$/, "");
        return `<pre class="ai-code">${code}</pre>`;
      }
      return renderInline(part);
    })
    .join("");
}

/**
 * Turns inline code tokens matching a repository file path (e.g. `src/app.ts` or
 * `src/app.ts:42`) into clickable buttons carrying `data-jump-file="<path>"`.
 */
export function linkifyRepoPaths(html: string, knownPaths: readonly string[]): string {
  if (!knownPaths.length) return html;
  const exact = new Set(knownPaths);
  const byBase = new Map<string, string | null>();
  for (const p of knownPaths) {
    const base = p.includes("/") ? p.slice(p.lastIndexOf("/") + 1) : p;
    byBase.set(base, byBase.has(base) ? null : p);
  }
  return html.replace(/<code class="ai-inline">([^<]+)<\/code>/g, (full, raw: string) => {
    const trimmed = raw.trim();
    const withoutLine = trimmed.replace(/:\d+(?:-\d+)?$/, "");
    const target = exact.has(withoutLine)
      ? withoutLine
      : byBase.get(withoutLine) ?? null;
    if (!target) return full;
    return `<button type="button" class="ai-file-jump" data-jump-file="${escapeAssistantHtml(target)}">${raw}</button>`;
  });
}
