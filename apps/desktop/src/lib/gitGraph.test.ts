import { expect, it } from "vitest";
import { layoutHistory } from "./gitGraph";

it("splits a merge into lanes and joins them at the shared ancestor", () => {
  const [merge, side, main, root] = layoutHistory([
    { id: "merge", parents: ["main", "side"] },
    { id: "side", parents: ["root"] },
    { id: "main", parents: ["root"] },
    { id: "root", parents: [] },
  ]);
  expect(merge.edges.map(edge => edge.to)).toEqual([0, 1]);
  expect(side.column).toBe(1);
  expect(side.edges).toContainEqual({ from: 0, to: 0, color: merge.color });
  expect(main.edges.map(edge => edge.to)).toEqual([0, 0]);
  expect(root.incoming).toBe(true);
  expect(root.color).toBe(merge.color);
  expect(root.edges).toHaveLength(0);
});

it("keeps disconnected tips separate and continues beyond the history limit", () => {
  const [, tip] = layoutHistory([
    { id: "a", parents: ["b"] },
    { id: "c", parents: ["d"] },
  ]);
  expect(tip.incoming).toBe(false);
  expect(tip.column).toBe(1);
  expect(tip.edges).toHaveLength(2);
});
