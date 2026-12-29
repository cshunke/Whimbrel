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
