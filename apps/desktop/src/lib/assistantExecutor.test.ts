import { createPinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { git } from "@/lib/git";
import { api } from "@/lib/tauri";
import { useWorkspaceStore } from "@/stores/workspace";
import { clip, executeAssistantTool, safeParseArgs } from "./assistantExecutor";

function createStore(kind: "git" | "svn") {
  const ws = useWorkspaceStore(createPinia());
  ws.config.workingCopies = [
    {
      kind,
      id: "wc-1",
      name: "demo",
      path: "/tmp/demo",
      url: kind === "svn" ? "file:///tmp/repo" : "",
      repoRoot: kind === "svn" ? "file:///tmp/repo" : "",
      revision: kind === "svn" ? 5 : 0,
    },
  ];
  ws.activeWcId = "wc-1";
  return ws;
}

describe("assistantExecutor", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("handles shared read_repo_file and search_in_repo across both Git and SVN", async () => {
    const readSpy = vi.spyOn(api, "readRepoFile").mockResolvedValue("1: hello\n");
    const searchSpy = vi.spyOn(api, "searchInRepo").mockResolvedValue("src/a.ts:2: hello");

    const ws = createStore("git");
    const r1 = await executeAssistantTool(ws, "read_repo_file", {
      path: "src/a.ts",
      startLine: 1,
      endLine: 20,
    });
    expect(readSpy).toHaveBeenCalledWith("/tmp/demo", "src/a.ts", 1, 20);
    expect(r1.content).toContain("1: hello");

    const r2 = await executeAssistantTool(ws, "search_in_repo", { query: "hello" });
    expect(searchSpy).toHaveBeenCalledWith("/tmp/demo", "hello", 40);
    expect(r2.content).toContain("src/a.ts:2");
  });

  it("dispatches Git adapter tools and rejects SVN-only tools in Git workspaces", async () => {
    vi.spyOn(git, "refs").mockResolvedValue({
      local: ["main", "feat/x"],
      remote: ["origin/main"],
      tags: ["v0.1.0"],
      stashes: [],
      operation: null,
    });
    const actionSpy = vi.spyOn(git, "action").mockResolvedValue("ok");

    const ws = createStore("git");
    const refsRes = await executeAssistantTool(ws, "git_list_refs", {});
    expect(refsRes.content).toContain("feat/x");

    const prevKey = ws.gitRefreshKey;
    await executeAssistantTool(ws, "git_stage_files", { paths: ["a.ts"] });
    expect(actionSpy).toHaveBeenCalledWith("/tmp/demo", { action: "stage", files: ["a.ts"] });
    expect(ws.gitRefreshKey).toBe(prevKey + 1);

    await expect(executeAssistantTool(ws, "get_properties", { path: "a.ts" })).rejects.toThrow(
      /SVN-only/
    );
  });

  it("dispatches SVN adapter tools in SVN workspaces", async () => {
    vi.spyOn(api, "svnStatus").mockResolvedValue([
      {
        path: "file.txt",
        itemStatus: "modified",
        propsStatus: "none",
        revision: 5,
        copied: false,
        treeConflicted: false,
        isDir: false,
      },
    ]);

    const ws = createStore("svn");
    const res = await executeAssistantTool(ws, "get_working_copy_status", {});
    expect(res.content).toContain("file.txt");
    expect(res.content).toContain("modified");
  });

  it("parses malformed tool args safely and clips long output", () => {
    expect(safeParseArgs("not json")).toEqual({});
    expect(safeParseArgs('{"a":1}')).toEqual({ a: 1 });
    expect(clip("abcdef", 4)).toContain("truncated 2 chars");
  });
});
