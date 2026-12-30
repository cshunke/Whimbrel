import { describe, expect, it } from "vitest";
import {
  buildConflictDiffPreview,
  buildConflictWorkingLines,
  buildPreviewDiff,
  conflictComparisonLabelKey,
  conflictComparisonSides,
  conflictKind,
  conflictSideMessageKey,
  hasExtraPropertyConflict,
  isConflictMarkerLine,
  isSvnConflicted,
  isSvnTextConflict,
  nextConflictPath,
  normalizeConflictText,
  resolutionModesForKind,
} from "./svnConflict";

const base = {
  path: "src/app.ts",
  itemStatus: "conflicted",
  propsStatus: "none",
  treeConflicted: false,
  isDir: false,
};

describe("isSvnConflicted", () => {
  it("covers content, property, and tree conflicts", () => {
    expect(isSvnConflicted(base)).toBe(true);
    expect(isSvnConflicted({ ...base, itemStatus: "normal", propsStatus: "conflicted" })).toBe(true);
    expect(isSvnConflicted({ ...base, itemStatus: "normal", treeConflicted: true })).toBe(true);
  });

  it("excludes non-conflicted entries", () => {
    expect(isSvnConflicted({ ...base, itemStatus: "modified", propsStatus: "modified" })).toBe(false);
    expect(isSvnConflicted({ ...base, itemStatus: "unversioned", propsStatus: "none" })).toBe(false);
    expect(isSvnConflicted({ ...base, itemStatus: "ignored", propsStatus: "none" })).toBe(false);
    expect(isSvnConflicted({ ...base, itemStatus: "normal", propsStatus: "none" })).toBe(false);
  });
});

describe("isSvnTextConflict", () => {
  it("accepts only conflicted regular text files", () => {
    expect(isSvnTextConflict(base)).toBe(true);
    expect(isSvnTextConflict({ ...base, itemStatus: "modified" })).toBe(false);
    expect(isSvnTextConflict({ ...base, treeConflicted: true })).toBe(false);
    expect(isSvnTextConflict({ ...base, isDir: true })).toBe(false);
  });

  it("excludes property and obviously binary conflicts", () => {
    expect(isSvnTextConflict({ ...base, propsStatus: "conflicted" })).toBe(false);
    expect(isSvnTextConflict({ ...base, path: "assets/logo.png" })).toBe(false);
    expect(isSvnTextConflict({ ...base, path: "archive.tar.gz" })).toBe(false);
    expect(isSvnTextConflict({ ...base, path: "src/png.painter.ts" })).toBe(true);
  });
});

describe("buildPreviewDiff", () => {
  it("produces a unified diff between the conflicted file and the merge", () => {
    const current = "line 1\n<<<<<<< .mine\nMINE\n=======\nTHEIRS\n>>>>>>> .r2\nline 3\n";
    const merged = "line 1\nMERGED\nline 3\n";
    const diff = buildPreviewDiff(current, merged);
    expect(diff).toContain("--- current");
    expect(diff).toContain("+++ merged");
    expect(diff).toContain("-<<<<<<< .mine");
    expect(diff).toContain("+MERGED");
    expect(diff).toContain(" line 1");
    expect(diff).toContain(" line 3");
  });

  it("handles identical and empty inputs", () => {
    expect(buildPreviewDiff("same\n", "same\n")).toContain("@@ -1,2 +1,2 @@");
    expect(buildPreviewDiff("", "new\n")).toContain("+new");
  });
});

describe("conflict classification", () => {
  const flags = {
    isTextConflict: false,
    isPropertyConflict: false,
    isTreeConflict: false,
    isBinaryConflict: false,
  };

  it("classifies content, property, tree, and binary conflicts", () => {
    expect(conflictKind({ ...flags, isTextConflict: true })).toBe("text");
    expect(conflictKind({ ...flags, isBinaryConflict: true })).toBe("binary");
    expect(conflictKind({ ...flags, isPropertyConflict: true })).toBe("property");
    expect(conflictKind({ ...flags, isTreeConflict: true })).toBe("tree");
  });

  it("presents a path with text and property conflicts as text with a property notice", () => {
    const detail = { ...flags, isTextConflict: true, isPropertyConflict: true };
    expect(conflictKind(detail)).toBe("text");
    expect(hasExtraPropertyConflict(detail)).toBe(true);
    expect(hasExtraPropertyConflict({ ...flags, isPropertyConflict: true })).toBe(false);
  });
});

describe("conflict comparison helpers", () => {
  it("selects sides for each comparison mode", () => {
    expect(conflictComparisonSides("mine-vs-theirs")).toEqual({
      left: "mine",
      right: "theirs",
    });
    expect(conflictComparisonSides("base-vs-mine")).toEqual({ left: "base", right: "mine" });
    expect(conflictComparisonSides("working")).toEqual({ left: "working", right: null });
    expect(conflictComparisonSides("manual")).toEqual({ left: "working", right: null });
  });

  it("maps unavailable side reasons to localized message keys", () => {
    expect(conflictSideMessageKey({ reasonCode: "missing" })).toBe("conflictSideMissing");
    expect(conflictSideMessageKey({ reasonCode: "binary" })).toBe("conflictSideBinary");
    expect(conflictSideMessageKey({ reasonCode: "tooLarge" })).toBe("conflictSideTooLarge");
    expect(conflictSideMessageKey({ reasonCode: "readError" })).toBe("conflictSideReadError");
    expect(conflictSideMessageKey({ reasonCode: null })).toBe("conflictSideReadError");
  });

  it("recognizes conflict marker lines and normalizes BOM/CRLF for display", () => {
    expect(isConflictMarkerLine("<<<<<<< .mine")).toBe(true);
    expect(isConflictMarkerLine("||||||| .r1")).toBe(true);
    expect(isConflictMarkerLine("=======")).toBe(true);
    expect(isConflictMarkerLine(">>>>>>> .r2")).toBe(true);
    expect(isConflictMarkerLine("line =======")).toBe(false);
    expect(isConflictMarkerLine("const x = 1;")).toBe(false);

    expect(normalizeConflictText("\uFEFFa\r\nb\rc\n")).toBe("a\nb\nc\n");
  });
});

describe("buildConflictDiffPreview", () => {
  it("pairs changed lines side by side with line numbers and stats", () => {
    const preview = buildConflictDiffPreview("a\nb\nc\n", "a\nB\nc\nd\n");
    expect(preview.additions).toBe(2);
    expect(preview.deletions).toBe(1);
    expect(preview.truncated).toBe(false);
    expect(preview.totalRows).toBe(4);
    expect(preview.rows).toEqual([
      {
        kind: "context",
        leftNum: 1,
        leftText: "a",
        leftKind: "context",
        rightNum: 1,
        rightText: "a",
        rightKind: "context",
      },
      {
        kind: "change",
        leftNum: 2,
        leftText: "b",
        leftKind: "del",
        rightNum: 2,
        rightText: "B",
        rightKind: "add",
      },
      {
        kind: "context",
        leftNum: 3,
        leftText: "c",
        leftKind: "context",
        rightNum: 3,
        rightText: "c",
        rightKind: "context",
      },
      {
        kind: "change",
        leftNum: null,
        leftText: "",
        leftKind: "empty",
        rightNum: 4,
        rightText: "d",
        rightKind: "add",
      },
    ]);
  });

  it("normalizes BOM/CRLF and handles identical and empty inputs", () => {
    const preview = buildConflictDiffPreview("\uFEFFa\r\nb\r\n", "a\nb\n");
    expect(preview.additions).toBe(0);
    expect(preview.deletions).toBe(0);
    expect(preview.rows).toHaveLength(2);
    expect(preview.rows[0].leftKind).toBe("context");
    expect(buildConflictDiffPreview("", "").rows).toEqual([]);
  });

  it("truncates previews at 2000 rows and reports truncation", () => {
    const right = Array.from({ length: 2005 }, (_, i) => `line ${i + 1}`).join("\n") + "\n";
    const preview = buildConflictDiffPreview("", right);
    expect(preview.rows).toHaveLength(2000);
    expect(preview.truncated).toBe(true);
    expect(preview.totalRows).toBe(2005);
    expect(preview.additions).toBe(2005);
    expect(preview.deletions).toBe(0);
  });
});

describe("resolutionModesForKind", () => {
  it("offers all six modes for text conflicts and whole-path modes for non-text conflicts", () => {
    expect(resolutionModesForKind("text")).toEqual([
      "mine-full",
      "theirs-full",
      "base",
      "mine-conflict",
      "theirs-conflict",
      "working",
    ]);
    for (const kind of ["binary", "property", "tree"] as const) {
      expect(resolutionModesForKind(kind)).toEqual(["mine-full", "theirs-full", "working"]);
    }
  });
});

describe("comparison labels, working lines, and next conflict selection", () => {
  it("maps comparison modes to labels", () => {
    expect(conflictComparisonLabelKey("mine-vs-theirs")).toBe("conflictComparisonMineTheirs");
    expect(conflictComparisonLabelKey("base-vs-mine")).toBe("conflictComparisonBaseMine");
    expect(conflictComparisonLabelKey("working")).toBe("conflictComparisonWorking");
    expect(conflictComparisonLabelKey("manual")).toBe("conflictComparisonManual");
  });

  it("builds numbered working-file lines with marker flags", () => {
    expect(buildConflictWorkingLines("a\n<<<<<<< .mine\n=======\n>>>>>>> .r2\nb\n")).toEqual([
      { num: 1, text: "a", marker: false },
      { num: 2, text: "<<<<<<< .mine", marker: true },
      { num: 3, text: "=======", marker: true },
      { num: 4, text: ">>>>>>> .r2", marker: true },
      { num: 5, text: "b", marker: false },
    ]);
  });

  it("selects the next unresolved conflict path", () => {
    expect(nextConflictPath(["b.txt"], 0)).toBe("b.txt");
    expect(nextConflictPath(["a.txt", "c.txt"], 1)).toBe("c.txt");
    expect(nextConflictPath(["a.txt", "b.txt"], 2)).toBe("a.txt");
    expect(nextConflictPath([], 0)).toBeNull();
  });
});
