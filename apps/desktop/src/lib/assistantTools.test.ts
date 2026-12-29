import { expect, it } from "vitest";
import { ASSISTANT_TOOLS, CONFIRM_TOOLS } from "./assistantTools";

it("requires confirmation for every side-effecting assistant tool", () => {
  for (const name of [
    "update_working_copy",
    "cleanup_working_copy",
    "add_files",
    "delete_files",
    "add_ignore",
    "revert_files",
    "resolve_conflict",
    "commit_changes",
  ]) {
    expect(CONFIRM_TOOLS.has(name), name).toBe(true);
  }
  for (const name of ["get_working_copy_status", "get_log", "switch_tab", "draft_commit"]) {
    expect(CONFIRM_TOOLS.has(name), name).toBe(false);
  }
  expect(ASSISTANT_TOOLS.some((tool) => tool.function.name === "update_working_copy")).toBe(true);
});
