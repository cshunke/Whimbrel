export type RebaseAction = "pick" | "reword" | "squash" | "fixup" | "drop";

export type RebasePlanIssue =
  | "empty"
  | "mergeCommit"
  | "noKeptCommits"
  | "squashWithoutPrevious"
  | "emptyMessage"
  | null;

export interface RebaseSourceCommit {
  id: string;
  parents: string[];
  subject: string;
  originalMessage: string;
}

export interface RebasePlanRow {
  id: string;
  parents: string[];
  subject: string;
  originalMessage: string;
  action: RebaseAction;
  message: string;
}

export interface RebaseTodoPayload {
  todo: string;
  messages: string[];
}

export function createRebasePlan(commits: RebaseSourceCommit[]): RebasePlanRow[] {
  return commits.map((commit) => ({
    ...commit,
    parents: [...commit.parents],
    action: "pick",
    message: commit.originalMessage,
  }));
}

function effectiveMessage(row: RebasePlanRow): string {
  return row.action === "reword" || row.action === "squash"
    ? row.message
    : row.originalMessage;
}

function combineMessages(previous: string, next: string): string {
  const left = previous.replace(/\n+$/, "");
  const right = next.replace(/\n+$/, "");
  if (!left) return right ? `${right}\n` : "";
  if (!right) return `${left}\n`;
  return `${left}\n\n${right}\n`;
}

export function setRebaseRowAction(
  rows: RebasePlanRow[],
  index: number,
  action: RebaseAction
): RebasePlanRow[] {
  if (index < 0 || index >= rows.length) return rows;
  const next = rows.map((row) => ({ ...row }));
  const row = next[index];
  row.action = action;
  if (action === "reword") {
    row.message = row.originalMessage;
  } else if (action === "squash") {
    let previous: RebasePlanRow | null = null;
    for (let i = index - 1; i >= 0; i--) {
      if (next[i].action !== "drop") {
        previous = next[i];
        break;
      }
    }
    row.message = previous
      ? combineMessages(effectiveMessage(previous), row.originalMessage)
      : row.originalMessage;
  } else {
    row.message = row.originalMessage;
  }
  return next;
}

export function moveRebaseRow(
  rows: RebasePlanRow[],
  index: number,
  direction: -1 | 1
): RebasePlanRow[] {
  const target = index + direction;
  if (index < 0 || index >= rows.length || target < 0 || target >= rows.length) {
    return rows.map((row) => ({ ...row }));
  }
  const next = rows.map((row) => ({ ...row }));
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function rebasePlanIssue(rows: RebasePlanRow[]): RebasePlanIssue {
  if (rows.length === 0) return "empty";
  if (rows.some((row) => row.parents.length > 1)) return "mergeCommit";
  let kept = 0;
  let hasPreviousKept = false;
  for (const row of rows) {
    if (row.action === "drop") continue;
    if ((row.action === "squash" || row.action === "fixup") && !hasPreviousKept) {
      return "squashWithoutPrevious";
    }
    if ((row.action === "reword" || row.action === "squash") && !row.message.trim()) {
      return "emptyMessage";
    }
    kept++;
    hasPreviousKept = true;
  }
  if (kept === 0) return "noKeptCommits";
  return null;
}

export function buildRebaseTodo(rows: RebasePlanRow[]): RebaseTodoPayload {
  const todo = rows.map((row) => `${row.action} ${row.id}\n`).join("");
  const messages = rows
    .filter((row) => row.action === "reword" || row.action === "squash")
    .map((row) => (row.message.endsWith("\n") ? row.message : `${row.message}\n`));
  return { todo, messages };
}
