import { describe, expect, it } from "vitest";
import {
  GUIDE_COMMAND_ENTRIES,
  findGuideCommandEntry,
  parseGuideCommandLine,
} from "./guideCommands";

describe("transcript command lookup and CLI-to-Operation mapping", () => {
  it("normalizes recorded svn/git command lines to binary + subcommand keys", () => {
    expect(parseGuideCommandLine("svn status --xml -v -- /tmp/wc")).toEqual({
      binary: "svn",
      key: "svn status",
    });
    expect(parseGuideCommandLine("svn --version --quiet")).toEqual({
      binary: "svn",
      key: "svn --version",
    });
    expect(parseGuideCommandLine("git --literal-pathspecs status --porcelain=v2 -z")).toEqual({
      binary: "git",
      key: "git status",
    });
    expect(parseGuideCommandLine("git --no-replace-objects cat-file blob abc123")).toEqual({
      binary: "git",
      key: "git cat-file",
    });
    expect(parseGuideCommandLine("git -c core.quotepath=false diff -- file.txt")).toEqual({
      binary: "git",
      key: "git diff",
    });
    expect(parseGuideCommandLine("/usr/local/bin/svn update")).toEqual({
      binary: "svn",
      key: "svn update",
    });
    expect(parseGuideCommandLine("/usr/local/bin/svnversion /tmp/wc")).toEqual({
      binary: "svnversion",
      key: "svnversion",
    });
    expect(parseGuideCommandLine("echo svn status")).toBeNull();
    expect(parseGuideCommandLine("")).toBeNull();
  });

  it("maps commands Whimbrel records to their Operation entries", () => {
    const expectations: Array<[string, string, string?]> = [
      ["svn update", "command-svn-update", "op-update"],
      ["svn update -r 12", "command-svn-update-revision", "op-update-to-revision"],
      ["svn update --revision=12 -- .", "command-svn-update-revision", "op-update-to-revision"],
      ["svn commit -m fix", "command-svn-commit", "op-commit"],
      ["svn resolve --accept working -- merge.txt", "command-svn-resolve", "operation-resolve"],
      ["svn resolve --accept base -- merge.txt", "command-svn-resolve", "operation-resolve"],
      ["svn resolve --accept mine-conflict -- merge.txt", "command-svn-resolve", "operation-resolve"],
      ["svn resolve --accept theirs-conflict -- merge.txt", "command-svn-resolve", "operation-resolve"],
      ["svn resolve --accept mine-full -- merge.txt", "command-svn-resolve", "operation-resolve"],
      ["svn resolve --accept theirs-full -- merge.txt", "command-svn-resolve", "operation-resolve"],
      ["svn revert -- a.txt", "command-svn-revert", "op-revert"],
      ["svn checkout file:///repo wc", "command-svn-checkout", "view-svn-repo"],
      ["svn proplist -v --xml -- .", "command-svn-props", "op-properties"],
      ["svnversion /tmp/wc", "command-svnversion", "op-health"],
      ["svn blame a.txt", "command-svn-blame", "view-svn-blame"],
      ["git status --porcelain=v2", "command-git-status", "view-git-changes"],
      ["git commit -m test", "command-git-commit", "control-git-commit"],
      ["git cat-file blob abc", "command-git-cat-file", "control-git-conflict"],
      ["git push --set-upstream origin main", "command-git-push", "op-git-push"],
      ["git rebase origin/main", "command-git-rebase", "op-git-merge-rebase"],
      ["git check-ignore -z -- file", "command-git-check", "view-git-changes"],
      ["git for-each-ref refs/heads/", "command-git-for-each-ref", "op-git-branch"],
      ["git rev-list -1 --parents abc", "command-git-rev-list", "op-git-branch"],
      ["git symbolic-ref --quiet HEAD", "command-git-symbolic-ref", "op-git-branch"],
    ];
    for (const [command, expectedId, operation] of expectations) {
      const entry = findGuideCommandEntry(command);
      expect(entry?.id, command).toBe(expectedId);
      if (operation) expect(entry?.operation, command).toBe(operation);
      expect(entry?.kind).toBe("command");
      expect(entry?.contexts).toContain("transcript-command");
      expect(entry?.cli?.length).toBeGreaterThan(0);
    }
    expect(findGuideCommandEntry("svn frobnicate")).toBeUndefined();
    expect(findGuideCommandEntry("rm -rf /")).toBeUndefined();
  });

  it("covers the commands Whimbrel records across SVN and Git", () => {
    const keys = new Set(GUIDE_COMMAND_ENTRIES.flatMap((entry) => entry.cli ?? []));
    for (const command of [
      "svn --version",
      "svnversion",
      "svn info",
      "svn status",
      "svn diff",
      "svn update",
      "svn update -r",
      "svn commit",
      "svn revert",
      "svn add",
      "svn delete",
      "svn cleanup",
      "svn resolve",
      "svn lock",
      "svn unlock",
      "svn changelist",
      "svn log",
      "svn blame",
      "svn list",
      "svn checkout",
      "svn switch",
      "svn merge",
      "svn copy",
      "svn mkdir",
      "svn import",
      "svn export",
      "svn relocate",
      "svn cat",
      "svn proplist",
      "svn propget",
      "svn propset",
      "svn propdel",
      "svn patch",
      "git status",
      "git diff",
      "git log",
      "git show",
      "git blame",
      "git add",
      "git reset",
      "git restore",
      "git commit",
      "git fetch",
      "git pull",
      "git push",
      "git branch",
      "git tag",
      "git switch",
      "git merge",
      "git rebase",
      "git stash",
      "git worktree",
      "git remote",
      "git rev-parse",
      "git config",
      "git ls-files",
      "git apply",
      "git clone",
      "git rm",
      "git cat-file",
      "git update-index",
      "git check-ignore",
      "git check-attr",
      "git show-ref",
      "git for-each-ref",
      "git rev-list",
      "git symbolic-ref",
    ]) {
      expect(keys.has(command), command).toBe(true);
    }
  });

  it("never frames CLI commands as terminal instructions", () => {
    for (const entry of GUIDE_COMMAND_ENTRIES) {
      const text = `${entry.what} ${entry.where} ${entry.effect}`.toLowerCase();
      expect(text, entry.id).not.toMatch(/\b(run|type|execute)\b[^.]*\bterminal\b/);
      expect(text, entry.id).not.toContain("终端");
      expect(entry.effect, entry.id).not.toMatch(/^\s*(run|execute)\s+(svn|git)\b/i);
    }
  });
});
