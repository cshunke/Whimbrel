import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/tauri";
import { useGuideStore } from "@/stores/guide";
import { useWorkspaceStore } from "@/stores/workspace";

function setup() {
  const pinia = createPinia();
  setActivePinia(pinia);
  const ws = useWorkspaceStore(pinia);
  ws.config.workingCopies = [
    {
      kind: "svn",
      id: "wc-1",
      name: "demo",
      path: "/tmp/demo",
      url: "file:///tmp/repo",
      repoRoot: "file:///tmp/repo",
      revision: 2,
    },
  ];
  ws.config.settings.ai.model = "test-model";
  ws.activeWcId = "wc-1";
  ws.activeTab = "changes";
  const guide = useGuideStore(pinia);
  return { ws, guide };
}

describe("Guide store contract", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null });
    vi.spyOn(api, "getTranscript").mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("sends the trimmed feature index and output contract, then parses a whitelisted action", async () => {
    let resolveReply!: (value: string) => void;
    const reply = new Promise<string>((resolve) => {
      resolveReply = resolve;
    });
    const ask = vi.spyOn(api, "guideAsk").mockReturnValue(reply);
    const { guide } = setup();

    const pending = guide.askGuide("Update 是什么？");
    expect(guide.panel).toMatchObject({
      loading: true,
      question: "Update 是什么？",
      answer: "",
      actionId: null,
      error: null,
    });

    resolveReply(
      '```json\n{"answer":"Update 会把工作副本同步到仓库最新版本。","actionId":"update-workspace"}\n```'
    );
    await pending;

    expect(ask).toHaveBeenCalledTimes(1);
    const [systemPrompt, userPrompt] = ask.mock.calls[0];
    for (const required of [
      "conclusion first",
      "5 bullets",
      "150 characters",
      "file:line",
      "no greetings",
      "no filler",
      "I don't know",
      "Answer ONLY from the curated Kestrel feature index",
    ]) {
      expect(systemPrompt.toLowerCase()).toContain(required.toLowerCase());
    }
    expect(systemPrompt).toContain("- Working Copy view (view)");
    expect(systemPrompt).toContain("- Status filters (control)");
    expect(systemPrompt).not.toContain("- Log view (view)");
    expect(systemPrompt).toContain("update-workspace");
    expect(userPrompt).toContain("Update 是什么？");
    expect(guide.panel).toMatchObject({
      loading: false,
      answer: "Update 会把工作副本同步到仓库最新版本。",
      actionId: "update-workspace",
      error: null,
    });
  });

  it("toggles pick mode, closes an open panel, and explains the picked target", async () => {
    const ask = vi
      .spyOn(api, "guideAsk")
      .mockResolvedValue('{"answer":"Update syncs the working copy."}');
    const { guide } = setup();

    guide.togglePicking();
    expect(guide.picking).toBe(true);
    guide.togglePicking();
    expect(guide.picking).toBe(false);

    guide.panel = {
      loading: false,
      question: "old question",
      answer: "old answer",
      actionId: null,
      error: null,
      turns: [],
    };
    guide.togglePicking();
    expect(guide.panel).toBeNull();
    expect(guide.picking).toBe(true);

    await guide.askPicked({ view: "svn-changes", control: "op-update" });
    expect(guide.picking).toBe(false);
    expect(ask).toHaveBeenCalledTimes(1);
    const [systemPrompt, userPrompt] = ask.mock.calls[0];
    expect(systemPrompt).toContain("selected=op-update");
    expect(systemPrompt).toContain("- Update (operation)");
    expect(userPrompt).toContain("Question:");
    expect(guide.panel?.question).toBeTruthy();
  });

  it("stops pick mode on Escape and keeps the panel closed", () => {
    const { guide } = setup();
    guide.togglePicking();
    guide.stopPicking();
    expect(guide.picking).toBe(false);
    expect(guide.panel).toBeNull();
  });

  it("ignores non-whitelisted action ids and reports request errors", async () => {
    const ask = vi
      .spyOn(api, "guideAsk")
      .mockResolvedValueOnce('{"answer":"Do something.","actionId":"delete-everything"}')
      .mockRejectedValueOnce(new Error("AI request failed"));
    const { guide } = setup();

    await guide.askGuide("这是什么？");
    expect(guide.panel?.answer).toBe("Do something.");
    expect(guide.panel?.actionId).toBeNull();

    await guide.askGuide("怎么做？");
    expect(ask).toHaveBeenCalledTimes(2);
    expect(guide.panel).toMatchObject({
      loading: false,
      answer: "",
      actionId: null,
      error: "AI request failed",
    });

    guide.close();
    expect(guide.panel).toBeNull();
  });

  it("uses the active Git view id for context trimming", async () => {
    const ask = vi
      .spyOn(api, "guideAsk")
      .mockResolvedValue('{"answer":"History shows commits."}');
    const { ws, guide } = setup();
    ws.config.workingCopies[0].kind = "git";
    ws.gitTab = "history";

    await guide.askGuide("What is this view?");

    const [systemPrompt] = ask.mock.calls[0];
    expect(systemPrompt).toContain("- History view (view)");
    expect(systemPrompt).not.toContain("- Working Copy view (view)");
  });

  it("sends only Git-applicable Operations and action ids in a Git Workspace", async () => {
    const ask = vi.spyOn(api, "guideAsk").mockResolvedValue(
      '{"answer":"Fetch downloads remote refs.","actionId":"update-workspace"}'
    );
    const { ws, guide } = setup();
    ws.config.workingCopies[0].kind = "git";

    await guide.askGuide("What is in the toolbar?", { view: "toolbar" });

    const [systemPrompt] = ask.mock.calls[0];
    expect(systemPrompt).toContain("- Fetch (operation)");
    expect(systemPrompt).toContain("vcs=git");
    expect(systemPrompt).not.toContain("- Update (operation)");
    expect(systemPrompt).not.toContain("- Cleanup (operation)");
    expect(systemPrompt).not.toContain("update-workspace");
    expect(systemPrompt).toContain("open-commit-dialog");
    // SVN-only action ids are rejected even if the model returns one in a Git Workspace.
    expect(guide.panel?.actionId).toBeNull();
  });

  it("offers no action button for an informational control like status filters", async () => {
    const ask = vi.spyOn(api, "guideAsk").mockResolvedValue(
      '{"answer":"Status filters only narrow the list.","actionId":"update-workspace"}'
    );
    const { guide } = setup();

    await guide.askPicked({ view: "svn-changes", control: "control-svn-filters" });

    const [systemPrompt] = ask.mock.calls[0];
    expect(systemPrompt).toContain("actionId must be one of: (none)");
    expect(guide.panel?.actionId).toBeNull();
  });

  it("allows the mapped action for a picked Operation", async () => {
    const ask = vi.spyOn(api, "guideAsk").mockResolvedValue(
      '{"answer":"Update syncs the working copy.","actionId":"update-workspace"}'
    );
    const { guide } = setup();

    await guide.askPicked({ view: "svn-changes", control: "op-update" });

    const [systemPrompt] = ask.mock.calls[0];
    expect(systemPrompt).toContain("actionId must be one of: update-workspace.");
    expect(guide.panel?.actionId).toBe("update-workspace");
  });

  it("does not call the AI when no model is configured", async () => {
    const ask = vi.spyOn(api, "guideAsk").mockResolvedValue('{"answer":"ok"}');
    const { ws, guide } = setup();
    ws.config.settings.ai.model = "";

    await guide.askGuide("这是什么？");

    expect(ask).not.toHaveBeenCalled();
    expect(guide.panel).toBeNull();
    expect(ws.showSettingsModal).toBe(true);
  });

  it("runs a whitelisted action from the panel and ignores unknown/absent ids", async () => {
    vi.spyOn(api, "guideAsk").mockResolvedValue(
      '{"answer":"Open AI settings.","actionId":"open-ai-settings"}'
    );
    const { ws, guide } = setup();

    await guide.askGuide("AI 没配置怎么办？");
    expect(guide.panel?.actionId).toBe("open-ai-settings");

    const ran = await guide.runAction();
    expect(ran).toBe(true);
    expect(guide.panel).toBeNull();
    expect(ws.showSettingsModal).toBe(true);
    expect(ws.settingsTab).toBe("ai");

    // Absent or non-whitelisted action ids cannot trigger anything.
    expect(await guide.runAction()).toBe(false);
    guide.panel = {
      loading: false,
      question: "q",
      answer: "a",
      actionId: "not-allowed",
      error: null,
      turns: [],
    };
    expect(await guide.runAction()).toBe(false);
    expect(guide.panel?.actionId).toBe("not-allowed");
  });

  it("keeps the conversation context for follow-up questions", async () => {
    const ask = vi
      .spyOn(api, "guideAsk")
      .mockResolvedValueOnce('{"answer":"点了会把仓库最新改动同步下来。"}')
      .mockResolvedValueOnce('{"answer":"本地有未提交修改且和远端冲突时，会先提示冲突。"}');
    const { guide } = setup();

    await guide.askGuide("这是什么？", { view: "svn-changes", control: "op-update" });
    expect(guide.panel?.turns).toEqual([]);

    await guide.askFollowUp("那点了会怎样？");

    expect(ask).toHaveBeenCalledTimes(2);
    const [systemPrompt, userPrompt] = ask.mock.calls[1];
    expect(systemPrompt).toContain("selected=op-update");
    expect(systemPrompt).toContain("follow-up");
    expect(userPrompt).toContain("Earlier in this conversation:");
    expect(userPrompt).toContain("User: 这是什么？");
    expect(userPrompt).toContain("Guide: 点了会把仓库最新改动同步下来。");
    expect(userPrompt).toContain("Question: 那点了会怎样？");
    expect(guide.panel?.turns).toHaveLength(1);
    expect(guide.panel?.turns[0].question).toBe("这是什么？");
    expect(guide.panel?.question).toBe("那点了会怎样？");
    expect(guide.panel?.answer).toContain("先提示冲突");
  });

  it("ignores blank follow-ups and starts a fresh thread for a new pick", async () => {
    const ask = vi
      .spyOn(api, "guideAsk")
      .mockResolvedValue('{"answer":"fresh answer"}');
    const { guide } = setup();

    await guide.askGuide("first question");
    await guide.askFollowUp("   ");
    expect(ask).toHaveBeenCalledTimes(1);

    await guide.askPicked({ view: "svn-changes", control: "op-update" });
    expect(ask).toHaveBeenCalledTimes(2);
    expect(guide.panel?.turns).toEqual([]);
  });

  it("trims command context to the matching transcript command and its Operation", async () => {
    const ask = vi
      .spyOn(api, "guideAsk")
      .mockResolvedValue(
        '{"answer":"Update runs svn update to sync the working copy.","actionId":"update-workspace"}'
      );
    const { guide } = setup();

    await guide.askGuide("这是什么命令？", {
      view: "transcript",
      command: "svn update --accept postpone -- /tmp/demo",
    });

    const [systemPrompt, userPrompt] = ask.mock.calls[0];
    expect(systemPrompt).toContain("- svn update (command)");
    expect(systemPrompt).toContain("- Update (operation)");
    expect(systemPrompt).toContain("- Command Transcript (view)");
    expect(systemPrompt).not.toContain("- git status (command)");
    expect(systemPrompt).not.toContain("- Working Copy view (view)");
    expect(userPrompt).toContain("Transcript command: svn update --accept postpone -- /tmp/demo");
    expect(guide.panel?.answer).toContain("svn update");
  });

  it("keeps unknown transcript commands unanswered by the index (explicit I don't know rule)", async () => {
    const ask = vi
      .spyOn(api, "guideAsk")
      .mockResolvedValue('{"answer":"I don\'t know."}');
    const { guide } = setup();

    await guide.askGuide("这是什么命令？", {
      view: "transcript",
      command: "svn frobnicate",
    });

    const [systemPrompt] = ask.mock.calls[0];
    expect(systemPrompt).toContain("I don't know");
    expect(systemPrompt).not.toContain("- svn status (command)");
    expect(guide.panel?.actionId).toBeNull();
  });

  it("still maps a recorded command from another VCS in the transcript", async () => {
    const ask = vi
      .spyOn(api, "guideAsk")
      .mockResolvedValue('{"answer":"svn update maps to Update."}');
    const { ws, guide } = setup();
    ws.config.workingCopies[0].kind = "git";

    await guide.askGuide("这是什么命令？", {
      view: "transcript",
      command: "svn update",
    });

    const [systemPrompt] = ask.mock.calls[0];
    expect(systemPrompt).toContain("- svn update (command)");
    expect(systemPrompt).toContain("- Update (operation)");
    expect(guide.panel?.answer).toContain("svn update");
  });
});
