import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/tauri";
import { memoryStorage } from "@/lib/testStorage";
import { useAssistantStore } from "@/stores/assistant";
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
  ws.config.settings.ai.endpoint = "http://127.0.0.1:3425/v1";
  ws.config.settings.ai.model = "test-model";
  ws.activeWcId = "wc-1";
  const assistant = useAssistantStore(pinia);
  return { ws, assistant };
}

describe("assistant conversations", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.spyOn(api, "svnStatus").mockResolvedValue([]);
    vi.spyOn(api, "svnInfo").mockRejectedValue(new Error("unused"));
    vi.spyOn(api, "getTranscript").mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("persists conversations, starts new chats, and reloads history", async () => {
    const stream = vi
      .spyOn(api, "aiChatWithToolsStream")
      .mockResolvedValueOnce({ content: "First answer.", toolCalls: [] })
      .mockResolvedValueOnce({ content: "Second answer.", toolCalls: [] });
    const { assistant } = setup();

    expect(assistant.panelWidth).toBe(360);
    assistant.togglePanelWidth();
    expect(assistant.panelExpanded).toBe(true);
    expect(assistant.panelWidth).toBe(480);
    assistant.togglePanelWidth();
    expect(assistant.panelWidth).toBe(360);

    expect(assistant.send("first question")).toBe(true);
    expect(assistant.conversationTitle).toBe("first question");
    await vi.waitFor(() => expect(assistant.busy).toBe(false));
    expect(stream).toHaveBeenCalled();
    expect(assistant.conversations).toHaveLength(1);
    const firstId = assistant.conversations[0].id;
    expect(assistant.conversations[0].title).toBe("first question");
    expect(assistant.conversations[0].messages.map((m) => m.content)).toEqual([
      "first question",
      "First answer.",
    ]);

    assistant.newChat();
    expect(assistant.messages).toEqual([]);
    expect(assistant.conversationTitle).toBe("");
    expect(assistant.conversations).toHaveLength(1);

    expect(assistant.send("second question")).toBe(true);
    await vi.waitFor(() => expect(assistant.busy).toBe(false));
    expect(assistant.conversations).toHaveLength(2);
    expect(assistant.conversations[0].title).toBe("second question");

    // A fresh store restores persisted history from localStorage.
    const pinia2 = createPinia();
    setActivePinia(pinia2);
    useWorkspaceStore(pinia2);
    const reloaded = useAssistantStore(pinia2);
    expect(reloaded.conversations.map((c) => c.title)).toEqual([
      "second question",
      "first question",
    ]);

    reloaded.loadConversation(firstId);
    expect(reloaded.messages.map((m) => m.content)).toEqual([
      "first question",
      "First answer.",
    ]);
    expect(reloaded.activeConversationId).toBe(firstId);

    reloaded.deleteConversation(firstId);
    expect(reloaded.messages).toEqual([]);
    expect(reloaded.conversations.map((c) => c.title)).toEqual(["second question"]);
  });

  it("ignores malformed stored history without crashing", () => {
    localStorage.setItem("whimbrel.aiConversations", "{not json");
    const pinia = createPinia();
    setActivePinia(pinia);
    const assistant = useAssistantStore(pinia);
    expect(assistant.conversations).toEqual([]);
  });
});
