export interface StatusTreeInput {
  path: string;
  isDir: boolean;
  itemStatus: string;
  propsStatus?: string;
  treeConflicted?: boolean;
}

export interface StatusTreeRow<T extends StatusTreeInput = StatusTreeInput> {
  path: string;
  name: string;
  depth: number;
  isDir: boolean;
  entry: T | null;
  hasChangedDescendant: boolean;
}

interface TreeNode<T extends StatusTreeInput> {
  path: string;
  name: string;
  isDir: boolean;
  entry: T | null;
  children: Map<string, TreeNode<T>>;
  hasChangedDescendant: boolean;
}

/** Builds the flat visible rows for the status tree, respecting expansion/search. */
export function buildStatusTreeRows<T extends StatusTreeInput>(
  entries: T[],
  expandedDirs: Set<string>,
  searching: boolean
): StatusTreeRow<T>[] {
  const root = new Map<string, TreeNode<T>>();

  const ensureNode = (fullPath: string, isDir: boolean, entry: T | null): void => {
    const parts = fullPath.split("/").filter(Boolean);
    let map = root;
    let acc = "";
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      acc = acc ? `${acc}/${part}` : part;
      const isLast = i === parts.length - 1;
      let node = map.get(part);
      if (!node) {
        node = {
          path: acc,
          name: part,
          isDir: isLast ? isDir : true,
          entry: isLast ? entry : null,
          children: new Map(),
          hasChangedDescendant: false,
        };
        map.set(part, node);
      } else if (isLast && entry) {
        node.entry = entry;
        node.isDir = isDir;
      }
      map = node.children;
    }
  };

  for (const entry of entries) {
    ensureNode(entry.path, entry.isDir, entry);
  }

  const markChanged = (node: TreeNode<T>): boolean => {
    let changed =
      node.entry !== null &&
      node.entry.itemStatus !== "normal" &&
      node.entry.itemStatus !== "ignored";
    for (const child of node.children.values()) {
      if (markChanged(child)) changed = true;
    }
    node.hasChangedDescendant = changed;
    return changed;
  };
  for (const node of root.values()) markChanged(node);

  const rows: StatusTreeRow<T>[] = [];
  const walk = (map: Map<string, TreeNode<T>>, depth: number): void => {
    const sorted = Array.from(map.values()).sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const node of sorted) {
      rows.push({
        path: node.path,
        name: node.name,
        depth,
        isDir: node.isDir,
        entry: node.entry,
        hasChangedDescendant: node.hasChangedDescendant,
      });
      if (node.isDir && (searching || expandedDirs.has(node.path))) {
        walk(node.children, depth + 1);
      }
    }
  };

  walk(root, 0);
  return rows;
}

export interface StatusBadge {
  label: string;
  cls: string;
}

export function statusBadge(
  entry: Pick<StatusTreeInput, "itemStatus" | "propsStatus" | "treeConflicted">
): StatusBadge {
  if (
    entry.treeConflicted ||
    entry.itemStatus === "conflicted" ||
    entry.propsStatus === "conflicted"
  ) {
    return { label: "C", cls: "bg-danger/20 text-danger" };
  }
  switch (entry.itemStatus) {
    case "modified":
      return { label: "M", cls: "bg-warning/20 text-warning" };
    case "added":
      return { label: "A", cls: "bg-success/20 text-success" };
    case "deleted":
      return { label: "D", cls: "bg-danger/20 text-danger" };
    case "unversioned":
      return { label: "?", cls: "bg-muted/20 text-muted" };
    case "missing":
      return { label: "!", cls: "bg-warning/20 text-warning" };
    case "replaced":
      return { label: "R", cls: "bg-info/20 text-info" };
    default:
      return { label: "·", cls: "bg-transparent text-muted" };
  }
}
