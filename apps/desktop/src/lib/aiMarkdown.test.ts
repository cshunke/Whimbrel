import { describe, expect, it } from "vitest";
import { renderAssistantMarkdown } from "./aiMarkdown";

describe("renderAssistantMarkdown", () => {
  it("keeps dollar replacements and sentinel-looking text literal", () => {
    const html = renderAssistantMarkdown("cost $&, **bold $'**, `code $&`, @@BLOCK0@@");
    expect(html).toContain("cost $&amp;");
    expect(html).toContain("<strong>bold $&#039;</strong>");
    expect(html).toContain('<code class="ai-inline">code $&amp;</code>');
    expect(html).toContain("@@BLOCK0@@");
  });

  it("escapes code fences and does not interpret their content as markdown", () => {
    const html = renderAssistantMarkdown("```ts\nconst x = '<tag>' + $&;\n```");
    expect(html).toBe('<pre class="ai-code">const x = &#039;&lt;tag&gt;&#039; + $&amp;;\n</pre>');
  });
});
