import { describe, expect, it } from "vitest";
import { groupRemoteBranches, parseCommitRefs, splitFilePath } from "./gitRefs";

describe("parseCommitRefs", () => {
  it("merges matching origin remote into HEAD branch pill and drops origin/HEAD", () => {
    const pills = parseCommitRefs("HEAD -> private-beijingsmk, origin/private-beijingsmk, origin/HEAD", ["origin"]);
    expect(pills).toEqual([
      {
        kind: "head",
        label: "private-beijingsmk",
        synced: true,
        title: "HEAD -> private-beijingsmk, origin/private-beijingsmk",
      },
    ]);
  });

  it("classifies local branches containing / as local, not remote", () => {
    const pills = parseCommitRefs("HEAD -> feature/pay, main", ["origin", "upstream"]);
    expect(pills.map((p) => [p.kind, p.label])).toEqual([
      ["head", "feature/pay"],
      ["local", "main"],
    ]);
  });

  it("keeps distinct tags, local branches, and unmerged remotes separate", () => {
    const pills = parseCommitRefs("HEAD -> main, tag: v1.2.0, origin/feature/pay, dev", ["origin"]);
    expect(pills.map((p) => [p.kind, p.label])).toEqual([
      ["head", "main"],
      ["tag", "v1.2.0"],
      ["local", "dev"],
      ["remote", "origin/feature/pay"],
    ]);
  });

  it("treats slash branches as local when no remote names are known", () => {
    const pills = parseCommitRefs("HEAD -> main, feature/team/login, origin/other");
    expect(pills.map((p) => [p.kind, p.label])).toEqual([
      ["head", "main"],
      ["local", "feature/team/login"],
      ["local", "origin/other"],
    ]);
  });

  it("handles detached HEAD and empty input", () => {
    expect(parseCommitRefs("")).toEqual([]);
    expect(parseCommitRefs("HEAD, tag: v1")).toEqual([
      { kind: "head", label: "HEAD", title: "HEAD" },
      { kind: "tag", label: "v1", title: "tag: v1" },
    ]);
  });
});

describe("splitFilePath", () => {
  it("extracts filename and parent directory", () => {
    expect(splitFilePath("app/controller/config/imDocking/imDockingConfig.ts")).toEqual({
      name: "imDockingConfig.ts",
      dir: "app/controller/config/imDocking",
    });
    expect(splitFilePath("README.md")).toEqual({ name: "README.md", dir: "" });
  });
});

describe("groupRemoteBranches", () => {
  it("groups remote branches by remote name and strips the redundant remote prefix", () => {
    expect(
      groupRemoteBranches([
        "origin/main",
        "origin/feature/login",
        "upstream/release",
      ])
    ).toEqual([
      {
        remote: "origin",
        branches: [
          { full: "origin/main", short: "main" },
          { full: "origin/feature/login", short: "feature/login" },
        ],
      },
      {
        remote: "upstream",
        branches: [{ full: "upstream/release", short: "release" }],
      },
    ]);
  });
});
