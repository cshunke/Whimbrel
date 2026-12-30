import { describe, expect, it } from "vitest";
import { buildSplitRows, computeDiffStats, computeInlineDiff, highlightCodeLine, parseUnifiedDiff, resolveSplitRowInlineDiff, findSearchMatches, highlightSearchHtml } from "./diff";

describe("diff parser", () => {
  it("parses unified diff and aligns side-by-side rows with inline word diff", () => {
    const sample = [
      "Index: hello.txt",
      "===================================================================",
      "--- hello.txt\t(revision 1)",
      "+++ hello.txt\t(working copy)",
      "@@ -1,3 +1,3 @@",
      " line 1",
      "-line 2 old",
      "+line 2 new",
      " line 3",
    ].join("\n");

    const unified = parseUnifiedDiff(sample);
    const split = buildSplitRows(unified);

    expect(split[0].kind).toBe("hunk");
    expect(split[1]).toMatchObject({ leftNum: 1, rightNum: 1, leftText: "line 1" });
    expect(split[2]).toMatchObject({
      kind: "change",
      leftNum: 2,
      leftText: "line 2 old",
      leftKind: "del",
      rightNum: 2,
      rightText: "line 2 new",
      rightKind: "add",
    });
    expect(split[2].leftSegments).toEqual([
      { text: "line 2 ", changed: false },
      { text: "old", changed: true },
    ]);
    expect(split[2].rightSegments).toEqual([
      { text: "line 2 ", changed: false },
      { text: "new", changed: true },
    ]);
    expect(split[3]).toMatchObject({ leftNum: 3, rightNum: 3, leftText: "line 3" });
  });

  it("keeps hunk lines starting with -- / ++ and property diffs intact", () => {
    const lines = parseUnifiedDiff(
      "Index: a.txt\n" +
        "@@ -1,2 +1,1 @@\n" +
        "--- comment\n" +
        "+++ added\n" +
        " context\n" +
        "Property changes on: a.txt\n" +
        "___\n" +
        "Added: svn:executable\n" +
        "## -0,0 +1 ##\n" +
        "+*\n"
    );
    expect(lines.find((l) => l.kind === "del")).toMatchObject({
      kind: "del",
      oldNum: 1,
      text: "-- comment",
    });
    expect(lines.find((l) => l.kind === "add")).toMatchObject({
      kind: "add",
      newNum: 1,
      text: "++ added",
    });
    expect(lines.filter((l) => l.kind === "context")).toMatchObject([
      { oldNum: 2, newNum: 2, text: "context" },
    ]);
    expect(lines.filter((l) => l.kind === "meta").map((l) => l.text)).toEqual(
      expect.arrayContaining(["Property changes on: a.txt", "___", "Added: svn:executable", "## -0,0 +1 ##", "+*"])
    );
    expect(lines.filter((l) => l.kind === "context")).toHaveLength(1);
  });

  it("keeps hunk indices aligned in both diff modes", () => {
    const lines = parseUnifiedDiff("--- a/x\r\n+++ b/x\r\n@@ -1 +1 @@\r\n-a\r\n+b\r\n@@ -12,0 +13 @@ end\r\n+c");
    expect(lines.filter(l => l.kind === "hunk").map(l => l.hunkIndex)).toEqual([0, 1]);
    expect(buildSplitRows(lines).filter(r => r.kind === "hunk").map(r => r.hunkIndex)).toEqual([0, 1]);
  });

  it("highlights syntax tokens safely", () => {
    const html = highlightCodeLine('const x = "hi <world>"; // note');
    expect(html).toContain('tok-keyword">const</span>');
    expect(html).toContain("&lt;world&gt;");
    expect(html).toContain('tok-comment">// note</span>');
  });

  it("computes inline diff segments and keeps leading indentation unhighlighted", () => {
    const res = computeInlineDiff("    foo(a, b)", "  foo(a, c)");
    expect(res.left[0]).toEqual({ text: "    foo(a, ", changed: false });
    expect(res.right[0]).toEqual({ text: "  foo(a, ", changed: false });
    expect(res.left.some((s) => s.changed && s.text === "b")).toBe(true);
    expect(res.right.some((s) => s.changed && s.text === "c")).toBe(true);
  });

  it("omits noisy inline highlights when paired lines are unrelated", () => {
    const unified = parseUnifiedDiff(
      [
        "@@ -1,2 +1,2 @@",
        "-    // some unrelated comment about loginName",
        "-    const loginName = typeof data.loginName === 'string' ? data.loginName.trim() : '';",
        "+    {",
        "+      const count = preCount;",
      ].join("\n")
    );
    const split = buildSplitRows(unified);
    expect(split[1].leftSegments).toBeUndefined();
    expect(split[1].rightSegments).toBeUndefined();
    expect(split[2].leftSegments).toBeUndefined();
    expect(split[2].rightSegments).toBeUndefined();
  });

  it("defers inline diff in lazyInline mode and resolves on demand with stats", () => {
    const unified = parseUnifiedDiff(
      ["@@ -1,2 +1,3 @@", "-const count = 1;", "+const count = 2;", "+const extra = true;"].join("\n")
    );
    expect(computeDiffStats(unified)).toEqual({ additions: 2, deletions: 1 });

    const lazy = buildSplitRows(unified, { lazyInline: true });
    expect(lazy[1].leftSegments).toBeUndefined();
    expect(lazy[1].rightSegments).toBeUndefined();

    const resolved = resolveSplitRowInlineDiff(lazy[1]);
    expect(resolved.leftSegments).toEqual([
      { text: "const count = ", changed: false },
      { text: "1", changed: true },
      { text: ";", changed: false },
    ]);
    expect(resolved.rightSegments).toEqual([
      { text: "const count = ", changed: false },
      { text: "2", changed: true },
      { text: ";", changed: false },
    ]);
    // Second call returns cached object identity
    expect(resolveSplitRowInlineDiff(lazy[1])).toBe(resolved);
  });
});

describe("diff search helpers", () => {
  it("finds matching rows case-insensitively and ignores blank queries", () => {
    expect(findSearchMatches(["Foo bar", "baz", "foo"], "FOO")).toEqual([0, 2]);
    expect(findSearchMatches(["a"], "  ")).toEqual([]);
  });

  it("escapes HTML and wraps literal matches", () => {
    expect(highlightSearchHtml("<Foo> & foo", "foo")).toBe(
      '&lt;<mark class="diff-search-hit">Foo</mark>&gt; &amp; <mark class="diff-search-hit">foo</mark>'
    );
    expect(highlightSearchHtml("<x>", "")).toBe("&lt;x&gt;");
  });
});
