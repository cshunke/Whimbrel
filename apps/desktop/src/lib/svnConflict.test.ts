import { describe, expect, it } from "vitest";
import { buildPreviewDiff, isSvnConflicted, isSvnTextConflict } from "./svnConflict";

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
