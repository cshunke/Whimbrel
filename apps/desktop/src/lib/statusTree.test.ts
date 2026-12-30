import { describe, expect, it } from "vitest";
import { buildStatusTreeRows, statusBadge } from "./statusTree";

const entries = [
  { path: "src/lib/a.ts", isDir: false, itemStatus: "modified" },
  { path: "src/main.ts", isDir: false, itemStatus: "normal" },
  { path: "README.md", isDir: false, itemStatus: "added" },
];

describe("buildStatusTreeRows", () => {
  it("sorts directories first and collapses unexpanded folders", () => {
    const rows = buildStatusTreeRows(entries, new Set(), false);
    expect(rows.map((r) => [r.path, r.depth])).toEqual([
      ["src", 0],
      ["README.md", 0],
    ]);
    expect(rows[0].hasChangedDescendant).toBe(true);
  });

  it("shows children when searching or expanded", () => {
    const rows = buildStatusTreeRows(entries, new Set(), true);
    expect(rows.map((r) => r.path)).toEqual([
      "src",
      "src/lib",
      "src/lib/a.ts",
      "src/main.ts",
      "README.md",
    ]);
    const expanded = buildStatusTreeRows(entries, new Set(["src"]), false);
    expect(expanded.map((r) => r.path)).toEqual([
      "src",
      "src/lib",
      "src/main.ts",
      "README.md",
    ]);
  });
});

describe("statusBadge", () => {
  it("maps conflict and statuses", () => {
    expect(statusBadge({ itemStatus: "modified" }).label).toBe("M");
    expect(statusBadge({ itemStatus: "normal", treeConflicted: true }).label).toBe("C");
    expect(statusBadge({ itemStatus: "normal", propsStatus: "conflicted" }).label).toBe("C");
    expect(statusBadge({ itemStatus: "unversioned" }).label).toBe("?");
  });
});
