import { describe, expect, it } from "vitest";
import {
  applyConflictBlockChoice,
  hasUnresolvedConflictMarkers,
  manualDraftIssue,
  parseConflictBlocks,
} from "./svnConflictBlocks";

describe("parseConflictBlocks", () => {
  it("parses a single conflict block with line ranges and sides", () => {
    const text = "line 1\n<<<<<<< .mine\nMINE\n=======\nTHEIRS\n>>>>>>> .r2\nline 3\n";
    expect(parseConflictBlocks(text)).toEqual([
      {
        index: 0,
        startLine: 2,
        endLine: 6,
        mine: "MINE",
        base: null,
        theirs: "THEIRS",
      },
    ]);
  });

  it("parses multiple blocks and optional base sections", () => {
    const text = [
      "a",
      "<<<<<<< .mine",
      "M1",
      "||||||| .r1",
      "B1",
      "=======",
      "T1",
      ">>>>>>> .r2",
      "mid",
      "<<<<<<< .mine",
      "M2",
      "=======",
      "T2",
      ">>>>>>> .r2",
      "end",
      "",
    ].join("\n");
    expect(parseConflictBlocks(text)).toEqual([
      { index: 0, startLine: 2, endLine: 8, mine: "M1", base: "B1", theirs: "T1" },
      { index: 1, startLine: 10, endLine: 14, mine: "M2", base: null, theirs: "T2" },
    ]);
  });

  it("ignores malformed or unterminated blocks without crashing", () => {
    expect(parseConflictBlocks("a\n<<<<<<< .mine\nM\n=======\nT\n")).toEqual([]);
    expect(parseConflictBlocks("a\n<<<<<<< .mine\nM\n>>>>>>> .r2\n")).toEqual([]);
    expect(parseConflictBlocks("no conflicts here\n")).toEqual([]);
  });
});

describe("applyConflictBlockChoice", () => {
  const twoBlocks = [
    "before",
    "<<<<<<< .mine",
    "M1",
    "||||||| .r1",
    "B1",
    "=======",
    "T1",
    ">>>>>>> .r2",
    "mid",
    "<<<<<<< .mine",
    "M2",
    "=======",
    "T2",
    ">>>>>>> .r2",
    "after",
    "",
  ].join("\n");

  it("replaces the chosen block and preserves surrounding text and remaining markers", () => {
    expect(applyConflictBlockChoice(twoBlocks, 0, "theirs")).toBe(
      [
        "before",
        "T1",
        "mid",
        "<<<<<<< .mine",
        "M2",
        "=======",
        "T2",
        ">>>>>>> .r2",
        "after",
        "",
      ].join("\n")
    );
    expect(applyConflictBlockChoice(twoBlocks, 0, "base")).toContain("before\nB1\nmid");
    expect(applyConflictBlockChoice(twoBlocks, 1, "mine")).toBe(
      [
        "before",
        "<<<<<<< .mine",
        "M1",
        "||||||| .r1",
        "B1",
        "=======",
        "T1",
        ">>>>>>> .r2",
        "mid",
        "M2",
        "after",
        "",
      ].join("\n")
    );
  });

  it("leaves the draft unchanged for invalid choices, missing base, or bad index", () => {
    expect(applyConflictBlockChoice(twoBlocks, 1, "base")).toBe(twoBlocks);
    expect(applyConflictBlockChoice(twoBlocks, 5, "mine")).toBe(twoBlocks);
    expect(applyConflictBlockChoice("plain\n", 0, "theirs")).toBe("plain\n");
  });

  it("normalizes BOM/CRLF and resolves a block to no remaining markers", () => {
    const crlf =
      "\uFEFFbefore\r\n<<<<<<< .mine\r\nMINE\r\n=======\r\nTHEIRS\r\n>>>>>>> .r2\r\nafter\r\n";
    const resolved = applyConflictBlockChoice(crlf, 0, "mine");
    expect(resolved).toBe("before\nMINE\nafter\n");
    expect(hasUnresolvedConflictMarkers(resolved)).toBe(false);
  });
});

describe("unresolved marker and draft validation", () => {
  it("detects conflict marker lines", () => {
    expect(hasUnresolvedConflictMarkers("a\n<<<<<<< .mine\nx\n=======\ny\n>>>>>>> .r2\n")).toBe(true);
    expect(hasUnresolvedConflictMarkers("a\n||||||| .r1\n")).toBe(true);
    expect(hasUnresolvedConflictMarkers("a\n=======\n")).toBe(true);
    expect(hasUnresolvedConflictMarkers("a\nconst sep = \"=======\";\n")).toBe(false);
  });

  it("reports empty drafts, remaining markers, or a clean draft", () => {
    expect(manualDraftIssue("   \n")).toBe("empty");
    expect(manualDraftIssue("a\n<<<<<<< .mine\nM\n=======\nT\n>>>>>>> .r2\n")).toBe("markers");
    expect(manualDraftIssue("resolved content\n")).toBeNull();
  });
});
