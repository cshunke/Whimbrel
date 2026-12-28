export interface RefPill {
  kind: "head" | "local" | "remote" | "tag";
  label: string;
  synced?: boolean;
  title: string;
}

/**
 * Parse `git log --decorate=short` (%D) into compact, deduplicated ref pills.
 * Merges matching `origin/<branch>` into the local/HEAD branch pill so long
 * branch names don't eat the commit subject column.
 */
export function parseCommitRefs(raw: string, remoteNames: readonly string[] = []): RefPill[] {
  if (!raw.trim()) return [];
  const tokens = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const pills: RefPill[] = [];
  const remotes: string[] = [];

  for (const token of tokens) {
    const isRemote =
      token.includes("/") &&
      (remoteNames.length > 0
        ? remoteNames.some((remote) => token.startsWith(`${remote}/`))
        : /^(origin|upstream)\//.test(token) || token.split("/").length > 2);
    if (token.startsWith("HEAD -> ")) {
      const name = token.slice("HEAD -> ".length).trim();
      if (name) pills.push({ kind: "head", label: name, title: token });
    } else if (token === "HEAD") {
      pills.push({ kind: "head", label: "HEAD", title: "HEAD" });
    } else if (token.startsWith("tag: ")) {
      const name = token.slice("tag: ".length).trim();
      if (name) pills.push({ kind: "tag", label: name, title: token });
    } else if (isRemote) {
      remotes.push(token);
    } else {
      pills.push({ kind: "local", label: token, title: token });
    }
  }

  for (const remote of remotes) {
    // Skip symbolic remote HEAD pointer like `origin/HEAD` when other refs exist.
    if (remote.endsWith("/HEAD") && (pills.length > 0 || remotes.length > 1)) continue;
    const slash = remote.indexOf("/");
    const shortName = slash >= 0 ? remote.slice(slash + 1) : remote;
    const existing = pills.find(
      (p) => (p.kind === "head" || p.kind === "local") && p.label === shortName
    );
    if (existing) {
      existing.synced = true;
      existing.title = `${existing.title}, ${remote}`;
    } else {
      pills.push({ kind: "remote", label: remote, title: remote });
    }
  }

  return pills;
}

export function splitFilePath(filePath: string): { name: string; dir: string } {
  const clean = filePath.replace(/\/+$/, "");
  const idx = clean.lastIndexOf("/");
  if (idx < 0) return { name: filePath, dir: "" };
  return {
    name: clean.slice(idx + 1),
    dir: clean.slice(0, idx),
  };
}

export interface RemoteBranchGroup {
  remote: string;
  branches: { full: string; short: string }[];
}

export function groupRemoteBranches(remotes: readonly string[]): RemoteBranchGroup[] {
  const map = new Map<string, { full: string; short: string }[]>();
  for (const full of remotes) {
    const slash = full.indexOf("/");
    const remote = slash > 0 ? full.slice(0, slash) : "origin";
    const short = slash > 0 ? full.slice(slash + 1) : full;
    let list = map.get(remote);
    if (!list) {
      list = [];
      map.set(remote, list);
    }
    list.push({ full, short });
  }
  return Array.from(map.entries()).map(([remote, branches]) => ({ remote, branches }));
}
