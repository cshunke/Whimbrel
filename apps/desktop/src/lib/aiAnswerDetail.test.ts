import { describe, expect, it } from "vitest";
import { splitAiAnswer } from "./aiAnswerDetail";

describe("splitAiAnswer", () => {
  it("keeps a concise answer intact with no detail", () => {
    const content = "No obvious issues found.";
    expect(splitAiAnswer(content)).toEqual({ summary: content, detail: "" });
  });

  it("does not fold when the answer stays within 5 bullets and 150 characters", () => {
    const content = "Findings:\n- a\n- b\n- c\n- d\n- e";
    expect(splitAiAnswer(content)).toEqual({ summary: content, detail: "" });
  });

  it("folds bullets beyond the fifth into detail", () => {
    const content = "Findings:\n- a\n- b\n- c\n- d\n- e\n- f";
    expect(splitAiAnswer(content)).toEqual({
      summary: "Findings:\n- a\n- b\n- c\n- d\n- e",
      detail: "- f",
    });
  });

  it("folds lines that would push the summary past 150 characters", () => {
    const content = "Short conclusion.\n" + "x".repeat(200);
    expect(splitAiAnswer(content)).toEqual({
      summary: "Short conclusion.",
      detail: "x".repeat(200),
    });
  });

  it("keeps a long first conclusion line and folds only what follows", () => {
    const lead = "A".repeat(200);
    const content = `${lead}\n- supporting detail`;
    expect(splitAiAnswer(content)).toEqual({
      summary: lead,
      detail: "- supporting detail",
    });
  });

  it("counts numbered lines as bullets and trims blank lines at the fold", () => {
    const content = "Summary:\n\n1) one\n2) two\n3) three\n4) four\n5) five\n6) six";
    expect(splitAiAnswer(content)).toEqual({
      summary: "Summary:\n\n1) one\n2) two\n3) three\n4) four\n5) five",
      detail: "6) six",
    });
  });

  it("trims blank lines at the fold boundary", () => {
    const content = "Summary:\n\n- a\n- b\n- c\n- d\n- e\n\n- f";
    expect(splitAiAnswer(content)).toEqual({
      summary: "Summary:\n\n- a\n- b\n- c\n- d\n- e",
      detail: "- f",
    });
  });

  it("folds a whole fenced code block instead of splitting it", () => {
    const fence = "```ts\n" + "const x = 1;\n".repeat(15) + "```";
    const content = `Review:\n${fence}\n- tail`;
    expect(splitAiAnswer(content)).toEqual({
      summary: "Review:",
      detail: `${fence}\n- tail`,
    });
  });

  it("does not count bullet-looking lines inside a fence as bullets", () => {
    const content = "Review:\n```\n- a\n- b\n- c\n- d\n- e\n- f\n```";
    expect(splitAiAnswer(content)).toEqual({ summary: content, detail: "" });
  });

  it("handles empty input", () => {
    expect(splitAiAnswer("")).toEqual({ summary: "", detail: "" });
  });
});
