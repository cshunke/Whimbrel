import { describe, expect, it } from "vitest";
import { isRelativeSvnTarget, pickScopedCredential, urlWithinScope } from "./repoAuth";

describe("urlWithinScope", () => {
  it("requires an exact root or a descendant path", () => {
    expect(urlWithinScope("https://svn.example/repo", "https://svn.example/repo/")).toBe(true);
    expect(urlWithinScope("https://svn.example/repo/trunk", "https://svn.example/repo")).toBe(true);
    expect(urlWithinScope("https://svn.example/repo2", "https://svn.example/repo")).toBe(false);
    expect(urlWithinScope("https://evil.example/repo", "https://svn.example/repo")).toBe(false);
    expect(urlWithinScope("HTTPS://SVN.EXAMPLE/repo/trunk/", "https://svn.example/repo")).toBe(true);
  });
});

describe("pickScopedCredential", () => {
  const repo = {
    repoKey: "https://svn.example/repo",
    username: "alice",
    roots: ["https://svn.example/repo"],
  };

  it("reuses stored credentials inside the same repository", () => {
    expect(pickScopedCredential("https://svn.example/repo/trunk/src", [repo])).toEqual({
      repoKey: "https://svn.example/repo",
      username: "alice",
    });
  });

  it("does not send active credentials to an unrelated URL", () => {
    expect(pickScopedCredential("https://attacker.example/repo", [repo])).toEqual({});
    expect(pickScopedCredential("https://svn.example/repo2/trunk", [repo])).toEqual({});
  });

  it("matches working-copy local paths", () => {
    expect(
      pickScopedCredential("/work/wc/src", [
        {
          repoKey: "https://svn.example/repo",
          username: "bob",
          roots: ["https://svn.example/repo", "/work/wc"],
        },
      ])
    ).toEqual({ repoKey: "https://svn.example/repo", username: "bob" });
  });
});

describe("isRelativeSvnTarget", () => {
  it("treats SVN relative target forms as inside the current repository", () => {
    for (const target of ["^/trunk", "../branches/x", "/trunk", "branches/x"]) {
      expect(isRelativeSvnTarget(target), target).toBe(true);
    }
    expect(isRelativeSvnTarget("https://other.example/repo/trunk")).toBe(false);
    expect(isRelativeSvnTarget("")).toBe(false);
  });
});
