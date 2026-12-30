import { describe, expect, it } from "vitest";
import {
  buildRebaseTodo,
  createRebasePlan,
  moveRebaseRow,
  rebasePlanIssue,
  setRebaseRowAction,
  type RebaseSourceCommit,
} from "./gitRebase";

const commits: RebaseSourceCommit[] = [
  { id: "aaa", parents: ["root"], subject: "one", originalMessage: "one\n" },
  { id: "bbb", parents: ["aaa"], subject: "two", originalMessage: "two\n\nbody\n" },
  { id: "ccc", parents: ["bbb"], subject: "three", originalMessage: "three\n" },
];

describe("createRebasePlan", () => {
  it("creates pick rows preserving commit messages", () => {
    const plan = createRebasePlan(commits);
    expect(plan.map((r) => [r.id, r.action, r.message])).toEqual([
      ["aaa", "pick", "one\n"],
      ["bbb", "pick", "two\n\nbody\n"],
      ["ccc", "pick", "three\n"],
    ]);
  });
});

describe("setRebaseRowAction", () => {
  it("supports reword, squash, fixup, and drop with message defaults", () => {
    let plan = createRebasePlan(commits);
    plan = setRebaseRowAction(plan, 1, "reword");
    expect(plan[1].action).toBe("reword");
    expect(plan[1].message).toBe("two\n\nbody\n");

    plan = setRebaseRowAction(plan, 2, "squash");
    expect(plan[2].action).toBe("squash");
    expect(plan[2].message).toBe("two\n\nbody\n\nthree\n");

    plan = setRebaseRowAction(plan, 2, "fixup");
    expect(plan[2].action).toBe("fixup");

    plan = setRebaseRowAction(plan, 0, "drop");
    expect(plan[0].action).toBe("drop");
  });
});

describe("moveRebaseRow", () => {
  it("reorders rows and leaves out-of-range moves unchanged", () => {
    const plan = createRebasePlan(commits);
    expect(moveRebaseRow(plan, 2, -1).map((r) => r.id)).toEqual(["aaa", "ccc", "bbb"]);
    expect(moveRebaseRow(plan, 0, 1).map((r) => r.id)).toEqual(["bbb", "aaa", "ccc"]);
    expect(moveRebaseRow(plan, 0, -1).map((r) => r.id)).toEqual(["aaa", "bbb", "ccc"]);
    expect(moveRebaseRow(plan, 2, 1).map((r) => r.id)).toEqual(["aaa", "bbb", "ccc"]);
  });
});

describe("rebasePlanIssue", () => {
  it("validates empty and all-drop plans", () => {
    expect(rebasePlanIssue([])).toBe("empty");
    let plan = createRebasePlan(commits);
    plan = setRebaseRowAction(plan, 0, "drop");
    plan = setRebaseRowAction(plan, 1, "drop");
    plan = setRebaseRowAction(plan, 2, "drop");
    expect(rebasePlanIssue(plan)).toBe("noKeptCommits");
  });

  it("rejects merge commits, leading squash/fixup, and empty reword/squash messages", () => {
    const merge = createRebasePlan([
      { id: "m", parents: ["a", "b"], subject: "merge", originalMessage: "merge\n" },
    ]);
    expect(rebasePlanIssue(merge)).toBe("mergeCommit");

    let plan = createRebasePlan(commits);
    plan = setRebaseRowAction(plan, 0, "squash");
    expect(rebasePlanIssue(plan)).toBe("squashWithoutPrevious");
    plan = setRebaseRowAction(plan, 0, "pick");
    plan = setRebaseRowAction(plan, 1, "fixup");
    expect(rebasePlanIssue(plan)).toBeNull();

    plan = setRebaseRowAction(plan, 2, "squash");
    plan[2].message = "   \n";
    expect(rebasePlanIssue(plan)).toBe("emptyMessage");
  });
});

describe("buildRebaseTodo", () => {
  it("serializes oldest-first todo lines and ordered editor messages", () => {
    let plan = createRebasePlan(commits);
    plan = setRebaseRowAction(plan, 1, "reword");
    plan[1].message = "TWO edited";
    plan = setRebaseRowAction(plan, 2, "squash");
    plan[2].message = "COMBINED message";
    expect(buildRebaseTodo(plan)).toEqual({
      todo: "pick aaa\nreword bbb\nsquash ccc\n",
      messages: ["TWO edited\n", "COMBINED message\n"],
    });
  });

  it("ignores messages for pick, fixup, and drop", () => {
    let plan = createRebasePlan(commits);
    plan = setRebaseRowAction(plan, 0, "drop");
    plan = setRebaseRowAction(plan, 2, "fixup");
    expect(buildRebaseTodo(plan)).toEqual({
      todo: "drop aaa\npick bbb\nfixup ccc\n",
      messages: [],
    });
  });
});
