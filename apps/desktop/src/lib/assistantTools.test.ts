import { expect, it } from "vitest";
import { ASSISTANT_TOOLS, CONFIRM_TOOLS, getAssistantTools } from "./assistantTools";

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

it("scopes tools accurately for Git vs SVN while sharing code-context tools", () => {
  const gitNames = new Set(getAssistantTools(true).map((t) => t.function.name));
  const svnNames = new Set(getAssistantTools(false).map((t) => t.function.name));

  // Shared read-only code context tools
  for (const shared of ["read_repo_file", "search_in_repo", "get_working_copy_status", "get_file_diff"]) {
    expect(gitNames.has(shared), `git:${shared}`).toBe(true);
    expect(svnNames.has(shared), `svn:${shared}`).toBe(true);
  }

  // Git-only tools are hidden in SVN, SVN-only tools are hidden in Git
  for (const gitOnly of ["git_list_refs", "git_stage_files", "git_unstage_files"]) {
    expect(gitNames.has(gitOnly), gitOnly).toBe(true);
    expect(svnNames.has(gitOnly), gitOnly).toBe(false);
  }
  for (const svnOnly of ["get_properties", "get_wc_health", "cleanup_working_copy"]) {
    expect(svnNames.has(svnOnly), svnOnly).toBe(true);
    expect(gitNames.has(svnOnly), svnOnly).toBe(false);
  }
});
