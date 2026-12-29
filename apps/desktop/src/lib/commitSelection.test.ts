import { describe, expect, it } from "vitest";
import {
  isGitChangedCode,
  isGitStagedChange,
  isSvnCommittableStatus,
} from "./commitSelection";

describe("SVN committable statuses", () => {
  it("accepts tracked changes including missing files", () => {
    for (const status of ["modified", "added", "replaced", "deleted", "missing"]) {
      expect(isSvnCommittableStatus(status), status).toBe(true);
    }
    for (const status of ["normal", "unversioned", "ignored", "conflicted", "external"]) {
      expect(isSvnCommittableStatus(status), status).toBe(false);
    }
  });
});

describe("Git staged predicates", () => {
  it("treats untracked markers as not changed and excludes conflicted files", () => {
    expect(isGitChangedCode("?")).toBe(false);
    expect(isGitChangedCode("M")).toBe(true);
    expect(isGitStagedChange({ index: "M", conflicted: false })).toBe(true);
    expect(isGitStagedChange({ index: "M", conflicted: true })).toBe(false);
    expect(isGitStagedChange({ index: "?", conflicted: false })).toBe(false);
    expect(isGitStagedChange({ index: "M", worktree: "?", conflicted: false })).toBe(false);
    expect(isGitStagedChange({ index: ".", conflicted: false })).toBe(false);
  });
});
