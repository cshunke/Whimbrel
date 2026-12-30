import { describe, expect, it } from "vitest";
import {
  planGroupDrop,
  planSidebarDrop,
  simulateGroupMove,
  simulateSidebarMove,
  type SidebarOrderItem,
} from "./sidebarOrder";

const items: SidebarOrderItem[] = [
  { id: "a", group: "G1" },
  { id: "b", group: "G1" },
  { id: "c", group: "G1" },
  { id: "d", group: "G2" },
  { id: "e", group: null },
];

describe("planSidebarDrop", () => {
  it("inserts before another item in the same group", () => {
    expect(
      planSidebarDrop(items, "c", { kind: "wc", id: "a", group: "G1", position: "before" })
    ).toEqual({ group: "G1", beforeId: "a" });
  });

  it("inserts after an item by targeting the next sibling", () => {
    expect(
      planSidebarDrop(items, "c", { kind: "wc", id: "a", group: "G1", position: "after" })
    ).toEqual({ group: "G1", beforeId: "b" });
  });

  it("skips the dragged item when it is the next sibling", () => {
    expect(
      planSidebarDrop(items, "b", { kind: "wc", id: "a", group: "G1", position: "after" })
    ).toBeNull();
  });

  it("appends when dropping after the last item in a group", () => {
    expect(
      planSidebarDrop(items, "a", { kind: "wc", id: "c", group: "G1", position: "after" })
    ).toEqual({ group: "G1", beforeId: null });
  });

  it("moves an item into another group before the target", () => {
    expect(
      planSidebarDrop(items, "a", { kind: "wc", id: "d", group: "G2", position: "before" })
    ).toEqual({ group: "G2", beforeId: "d" });
  });

  it("moves an item into the ungrouped list", () => {
    expect(
      planSidebarDrop(items, "a", { kind: "wc", id: "e", group: null, position: "after" })
    ).toEqual({ group: null, beforeId: null });
  });

  it("ignores a drop onto itself or an unknown item", () => {
    expect(
      planSidebarDrop(items, "a", { kind: "wc", id: "a", group: "G1", position: "before" })
    ).toBeNull();
    expect(
      planSidebarDrop(items, "a", { kind: "wc", id: "nope", group: "G1", position: "before" })
    ).toBeNull();
  });

  it("treats dropping right before the next item as a no-op", () => {
    expect(
      planSidebarDrop(items, "a", { kind: "wc", id: "b", group: "G1", position: "before" })
    ).toBeNull();
    expect(
      planSidebarDrop(items, "b", { kind: "wc", id: "a", group: "G1", position: "after" })
    ).toBeNull();
  });
});

describe("simulateSidebarMove", () => {
  it("moves the dragged id before the target or appends when null", () => {
    expect(simulateSidebarMove(items, "c", "a")).toEqual(["c", "a", "b", "d", "e"]);
    expect(simulateSidebarMove(items, "a", null)).toEqual(["b", "c", "d", "e", "a"]);
  });
});

describe("planGroupDrop", () => {
  const groups = ["G1", "G2", "G3"];

  it("moves a group before another group", () => {
    expect(planGroupDrop(groups, "G3", "G1", "before")).toEqual({ beforeName: "G1" });
  });

  it("moves a group after another by targeting the next group", () => {
    expect(planGroupDrop(groups, "G1", "G2", "after")).toEqual({ beforeName: "G3" });
  });

  it("appends when dropping after the last group", () => {
    expect(planGroupDrop(groups, "G1", "G3", "after")).toEqual({ beforeName: null });
  });

  it("returns null for invalid or no-op drops", () => {
    expect(planGroupDrop(groups, "G1", "G1", "before")).toBeNull();
    expect(planGroupDrop(groups, "G1", "G2", "before")).toBeNull();
    expect(planGroupDrop(groups, "G2", "G1", "after")).toBeNull();
    expect(planGroupDrop(groups, "G1", "missing", "before")).toBeNull();
  });

  it("simulates moves before a target or to the end", () => {
    expect(simulateGroupMove(groups, "G3", "G1")).toEqual(["G3", "G1", "G2"]);
    expect(simulateGroupMove(groups, "G1", null)).toEqual(["G2", "G3", "G1"]);
  });
});
