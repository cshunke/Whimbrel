import type { GuideEntry } from "./guideTypes";

interface CommandEntryInput {
  id: string;
  commands: string[];
  what: string;
  operationName: string;
  operation?: string;
  effect?: string;
}

function commandEntry(input: CommandEntryInput): GuideEntry {
  const names = input.commands.join(" / ");
  return {
    id: `command-${input.id}`,
    kind: "command",
    name: names,
    what: input.what,
    where: "Command Transcript drawer (top terminal icon in the titlebar).",
    effect:
      input.effect ??
      `Whimbrel runs this internally and maps it to the ${input.operationName} Operation.`,
    cli: input.commands,
    operation: input.operation,
    contexts: ["transcript-command"],
    keywords: input.commands.flatMap((command) => [command, command.split(" ")[1] ?? command]),
  };
}

/**
 * CLI command → Whimbrel Operation mappings. Commands are recorded by Whimbrel in the
 * transcript; they are explanations/mappings only, never instructions to run in a terminal.
 */
export const GUIDE_COMMAND_ENTRIES: GuideEntry[] = [
  // SVN
  commandEntry({
    id: "svn-version",
    commands: ["svn --version"],
    what: "Reports the installed Subversion version.",
    operationName: "Diagnostics / Refresh",
    effect: "Whimbrel checks the installed Subversion version at startup; no working copy is changed.",
  }),
  commandEntry({
    id: "svnversion",
    commands: ["svnversion"],
    what: "Reports the working copy revision range for the Health Check.",
    operationName: "Health Check",
    operation: "op-health",
  }),
  commandEntry({
    id: "svn-info",
    commands: ["svn info"],
    what: "Reads the working copy URL, repository root, and revision.",
    operationName: "Workspace Refresh",
    operation: "view-svn-changes",
  }),
  commandEntry({
    id: "svn-status",
    commands: ["svn status"],
    what: "Lists local changes in the working copy (modified, conflicted, unversioned, locked, changelists).",
    operationName: "Working Copy view / Refresh",
    operation: "view-svn-changes",
  }),
  commandEntry({
    id: "svn-diff",
    commands: ["svn diff"],
    what: "Computes the textual differences shown in the diff pane, patch export, or AI review.",
    operationName: "Diff Preview",
    operation: "view-svn-changes",
  }),
  commandEntry({
    id: "svn-update",
    commands: ["svn update"],
    what: "Syncs the working copy with the repository and may create conflicts.",
    operationName: "Update",
    operation: "op-update",
  }),
  commandEntry({
    id: "svn-update-revision",
    commands: ["svn update -r"],
    what: "Updates the working copy to the specified revision instead of HEAD and may create conflicts.",
    operationName: "Update to Revision",
    operation: "op-update-to-revision",
    effect: "Whimbrel runs this internally for Update to Revision and maps it to the Update to Revision Operation.",
  }),
  commandEntry({
    id: "svn-commit",
    commands: ["svn commit"],
    what: "Uploads selected local changes to the repository with a commit message.",
    operationName: "Commit",
    operation: "op-commit",
  }),
  commandEntry({
    id: "svn-revert",
    commands: ["svn revert"],
    what: "Discards local changes in selected files and restores them from BASE.",
    operationName: "Revert",
    operation: "op-revert",
  }),
  commandEntry({
    id: "svn-add",
    commands: ["svn add"],
    what: "Puts an unversioned file or directory under version control.",
    operationName: "Add to SVN",
    operation: "op-add",
  }),
  commandEntry({
    id: "svn-delete",
    commands: ["svn delete"],
    what: "Removes a versioned file or directory from the working copy and schedules the deletion.",
    operationName: "SVN Delete",
    operation: "op-delete",
  }),
  commandEntry({
    id: "svn-cleanup",
    commands: ["svn cleanup"],
    what: "Clears stale locks after an interrupted working-copy operation.",
    operationName: "Cleanup",
    operation: "op-cleanup",
  }),
  commandEntry({
    id: "svn-resolve",
    commands: ["svn resolve"],
    what: "Marks a conflicted path resolved using the chosen accept mode (base, working, mine-conflict, theirs-conflict, mine-full, or theirs-full).",
    operationName: "Resolve conflict",
    operation: "operation-resolve",
  }),
  commandEntry({
    id: "svn-lock",
    commands: ["svn lock", "svn unlock"],
    what: "Acquires or releases an SVN lock on a versioned file.",
    operationName: "Lock / Unlock",
    operation: "op-lock",
  }),
  commandEntry({
    id: "svn-changelist",
    commands: ["svn changelist"],
    what: "Assigns or removes files from an SVN changelist such as ignore-on-commit.",
    operationName: "Assign Changelist",
    operation: "op-changelist",
  }),
  commandEntry({
    id: "svn-log",
    commands: ["svn log"],
    what: "Reads revision history for the Log view or an AI summary.",
    operationName: "Log view",
    operation: "view-svn-log",
  }),
  commandEntry({
    id: "svn-blame",
    commands: ["svn blame"],
    what: "Computes line-by-line revision attribution for the Blame view.",
    operationName: "Blame view",
    operation: "view-svn-blame",
  }),
  commandEntry({
    id: "svn-list",
    commands: ["svn list"],
    what: "Lists the entries of a remote repository URL for browsing.",
    operationName: "Repository view",
    operation: "view-svn-repo",
  }),
  commandEntry({
    id: "svn-checkout",
    commands: ["svn checkout", "svn co"],
    what: "Creates a local SVN working copy from a repository URL.",
    operationName: "Checkout",
    operation: "view-svn-repo",
  }),
  commandEntry({
    id: "svn-switch",
    commands: ["svn switch"],
    what: "Relocates a working copy to another repository URL or branch.",
    operationName: "Switch / Merge / Branch",
    operation: "op-branch-merge",
  }),
  commandEntry({
    id: "svn-merge",
    commands: ["svn merge"],
    what: "Applies or reverses remote changes into the working copy.",
    operationName: "Switch / Merge / Branch",
    operation: "op-branch-merge",
  }),
  commandEntry({
    id: "svn-copy",
    commands: ["svn copy", "svn cp"],
    what: "Creates a branch or tag by copying a repository URL.",
    operationName: "Switch / Merge / Branch",
    operation: "op-branch-merge",
  }),
  commandEntry({
    id: "svn-mkdir",
    commands: ["svn mkdir"],
    what: "Creates a directory directly in the remote repository.",
    operationName: "Repository view",
    operation: "view-svn-repo",
  }),
  commandEntry({
    id: "svn-import",
    commands: ["svn import"],
    what: "Imports local files into the remote repository.",
    operationName: "Repository view",
    operation: "view-svn-repo",
  }),
  commandEntry({
    id: "svn-export",
    commands: ["svn export"],
    what: "Exports a clean copy of a repository URL without working-copy metadata.",
    operationName: "Repository view",
    operation: "view-svn-repo",
  }),
  commandEntry({
    id: "svn-relocate",
    commands: ["svn relocate"],
    what: "Rewrites the repository URL recorded in a working copy.",
    operationName: "Switch / Merge / Branch",
    operation: "op-branch-merge",
  }),
  commandEntry({
    id: "svn-cat",
    commands: ["svn cat"],
    what: "Reads a repository version of a file for image or base previews.",
    operationName: "Diff Preview",
    operation: "view-svn-changes",
  }),
  commandEntry({
    id: "svn-props",
    commands: ["svn proplist", "svn propget", "svn propset", "svn propdel"],
    what: "Reads or updates SVN properties such as svn:ignore or svn:eol-style.",
    operationName: "Properties",
    operation: "op-properties",
  }),
  commandEntry({
    id: "svn-patch",
    commands: ["svn patch"],
    what: "Applies a patch file to the working copy.",
    operationName: "Create / Apply Patch",
    operation: "op-patch",
  }),

  // Git
  commandEntry({
    id: "git-status",
    commands: ["git status"],
    what: "Reads the Git repository status and changed-file list.",
    operationName: "Git Changes view / Refresh",
    operation: "view-git-changes",
  }),
  commandEntry({
    id: "git-diff",
    commands: ["git diff"],
    what: "Computes staged or working differences shown in the Git Changes view and diff pane.",
    operationName: "Git Diff Preview",
    operation: "view-git-changes",
  }),
  commandEntry({
    id: "git-log",
    commands: ["git log"],
    what: "Reads commit history for the Git History view.",
    operationName: "Git History view",
    operation: "view-git-history",
  }),
  commandEntry({
    id: "git-show",
    commands: ["git show"],
    what: "Reads a single commit's metadata and changes.",
    operationName: "Git History view",
    operation: "view-git-history",
  }),
  commandEntry({
    id: "git-blame",
    commands: ["git blame"],
    what: "Computes line-by-line commit attribution for the Git Blame view.",
    operationName: "Git Blame view",
    operation: "view-git-blame",
  }),
  commandEntry({
    id: "git-add",
    commands: ["git add"],
    what: "Stages file changes or hunks into the Git index.",
    operationName: "Stage / Unstage",
    operation: "control-git-stage",
  }),
  commandEntry({
    id: "git-reset",
    commands: ["git reset"],
    what: "Unstages files or resets the index without committing.",
    operationName: "Stage / Unstage",
    operation: "control-git-stage",
  }),
  commandEntry({
    id: "git-restore",
    commands: ["git restore"],
    what: "Discards unstaged changes or restores a file from the index.",
    operationName: "Discard",
    operation: "control-git-discard",
  }),
  commandEntry({
    id: "git-rm",
    commands: ["git rm"],
    what: "Removes a tracked file and stages its deletion.",
    operationName: "Git Discard / Stage",
    operation: "control-git-stage",
  }),
  commandEntry({
    id: "git-commit",
    commands: ["git commit"],
    what: "Creates a Git commit from staged changes with a message.",
    operationName: "Git Commit dialog",
    operation: "control-git-commit",
  }),
  commandEntry({
    id: "git-fetch",
    commands: ["git fetch"],
    what: "Downloads remote objects and updates remote-tracking refs without changing local files.",
    operationName: "Fetch",
    operation: "op-git-fetch",
  }),
  commandEntry({
    id: "git-pull",
    commands: ["git pull"],
    what: "Fetches and integrates remote changes using the configured Git pull mode.",
    operationName: "Pull",
    operation: "op-git-pull",
  }),
  commandEntry({
    id: "git-push",
    commands: ["git push"],
    what: "Uploads local commits to a remote branch.",
    operationName: "Push",
    operation: "op-git-push",
  }),
  commandEntry({
    id: "git-branch",
    commands: ["git branch"],
    what: "Lists, creates, switches, merges, or deletes branches in the Git refs panel.",
    operationName: "Git branches, tags, stashes, and worktrees",
    operation: "op-git-branch",
  }),
  commandEntry({
    id: "git-tag",
    commands: ["git tag"],
    what: "Lists, creates, or deletes Git tags.",
    operationName: "Git branches, tags, stashes, and worktrees",
    operation: "op-git-branch",
  }),
  commandEntry({
    id: "git-switch",
    commands: ["git switch"],
    what: "Switches the active branch in the repository.",
    operationName: "Git branches, tags, stashes, and worktrees",
    operation: "op-git-branch",
  }),
  commandEntry({
    id: "git-merge",
    commands: ["git merge"],
    what: "Integrates another branch into the current branch and may open conflicts in the Git conflict editor.",
    operationName: "Git Merge / Rebase",
    operation: "op-git-merge-rebase",
  }),
  commandEntry({
    id: "git-rebase",
    commands: ["git rebase"],
    what: "Replays commits on a new base and may open conflicts in the Git conflict editor.",
    operationName: "Git Merge / Rebase",
    operation: "op-git-merge-rebase",
  }),
  commandEntry({
    id: "git-stash",
    commands: ["git stash"],
    what: "Saves or restores local changes in a Git stash.",
    operationName: "Git branches, tags, stashes, and worktrees",
    operation: "op-git-branch",
  }),
  commandEntry({
    id: "git-worktree",
    commands: ["git worktree"],
    what: "Creates, lists, or removes linked Git worktrees.",
    operationName: "Git branches, tags, stashes, and worktrees",
    operation: "op-git-branch",
  }),
  commandEntry({
    id: "git-remote",
    commands: ["git remote"],
    what: "Reads or edits the configured Git remotes.",
    operationName: "Git branches, tags, stashes, and worktrees",
    operation: "op-git-branch",
  }),
  commandEntry({
    id: "git-rev-parse",
    commands: ["git rev-parse"],
    what: "Reads repository state such as HEAD, upstream, branch tips, or in-progress operations.",
    operationName: "Git Workspace Refresh",
    operation: "view-git-changes",
  }),
  commandEntry({
    id: "git-config",
    commands: ["git config"],
    what: "Reads or writes Git configuration settings used by Whimbrel.",
    operationName: "Git Settings",
    effect: "Whimbrel runs this internally to read or update Git configuration; nothing is committed or pushed.",
  }),
  commandEntry({
    id: "git-ls-files",
    commands: ["git ls-files"],
    what: "Lists tracked or unmerged files used for status and conflict resolution.",
    operationName: "Git Changes view / Conflict resolution",
    operation: "control-git-conflict",
  }),
  commandEntry({
    id: "git-apply",
    commands: ["git apply"],
    what: "Applies a patch or hunk to the index or working tree.",
    operationName: "Stage / Unstage / Discard",
    operation: "control-git-stage",
  }),
  commandEntry({
    id: "git-clone",
    commands: ["git clone"],
    what: "Creates a local Git repository from a remote URL.",
    operationName: "Git Clone",
    operation: "view-git-changes",
  }),
  commandEntry({
    id: "git-cat-file",
    commands: ["git cat-file"],
    what: "Reads a Git blob for conflict resolution content.",
    operationName: "Git conflict editor",
    operation: "control-git-conflict",
  }),
  commandEntry({
    id: "git-update-index",
    commands: ["git update-index"],
    what: "Updates the Git index directly when staging a conflict resolution.",
    operationName: "Git conflict editor / Stage",
    operation: "control-git-conflict",
  }),
  commandEntry({
    id: "git-check",
    commands: ["git check-ignore", "git check-attr"],
    what: "Checks Git ignore rules or attributes for a path.",
    operationName: "Git Changes view",
    operation: "view-git-changes",
  }),
  commandEntry({
    id: "git-show-ref",
    commands: ["git show-ref"],
    what: "Lists local refs for the Git refs panel.",
    operationName: "Git branches, tags, stashes, and worktrees",
    operation: "op-git-branch",
  }),
  commandEntry({
    id: "git-for-each-ref",
    commands: ["git for-each-ref"],
    what: "Lists branches, tags, and other refs with their commit metadata.",
    operationName: "Git branches, tags, stashes, and worktrees",
    operation: "op-git-branch",
  }),
  commandEntry({
    id: "git-rev-list",
    commands: ["git rev-list"],
    what: "Reads commit ancestry and parent history for branch operations.",
    operationName: "Git branches, tags, stashes, and worktrees",
    operation: "op-git-branch",
  }),
  commandEntry({
    id: "git-symbolic-ref",
    commands: ["git symbolic-ref"],
    what: "Reads or updates the symbolic ref such as HEAD.",
    operationName: "Git branches, tags, stashes, and worktrees",
    operation: "op-git-branch",
  }),
];

export interface ParsedGuideCommand {
  binary: "svn" | "git" | "svnversion";
  key: string;
}

/** Parse a recorded transcript line into a normalized `<binary> <subcommand>` key. */
export function parseGuideCommandLine(commandLine: string): ParsedGuideCommand | null {
  const tokens = commandLine.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const base = tokens[0]
    .replace(/\\/g, "/")
    .split("/")
    .pop()
    ?.toLowerCase()
    .replace(/\.exe$/, "");
  const binary: "svn" | "git" | "svnversion" | null =
    base === "svn"
      ? "svn"
      : base === "git"
        ? "git"
        : base === "svnversion"
          ? "svnversion"
          : null;
  if (!binary) return null;
  if (binary === "svnversion") return { binary, key: "svnversion" };
  let sub = "";
  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === "--version") {
      sub = "--version";
      break;
    }
    if (token.startsWith("-")) {
      // Options before the subcommand may take a value (e.g. git -c key=value).
      if (token === "-c" || token === "-C" || token === "--git-dir" || token === "--work-tree") {
        i++;
      }
      continue;
    }
    sub = token;
    break;
  }
  if (!sub) return null;
  return { binary, key: `${binary} ${sub}` };
}

/** Find the curated command-mapping entry for a recorded transcript command line. */
export function findGuideCommandEntry(
  commandLine: string,
  entries: GuideEntry[] = GUIDE_COMMAND_ENTRIES
): GuideEntry | undefined {
  const parsed = parseGuideCommandLine(commandLine);
  if (!parsed) return undefined;
  const key = parsed.key.toLowerCase();
  const candidates = [key];
  // `svn update -r N` shares the `svn update` subcommand key but maps to its own Operation.
  if (
    parsed.binary === "svn" &&
    key === "svn update" &&
    /(?:^|\s)(?:-r|--revision)(?:\s|=|$)/.test(commandLine)
  ) {
    candidates.unshift("svn update -r");
  }
  for (const candidate of candidates) {
    const found = entries.find((entry) =>
      entry.cli?.some((command) => command.toLowerCase() === candidate)
    );
    if (found) return found;
  }
  return undefined;
}
