import { createPinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/tauri";
import { useAssistantStore } from "@/stores/assistant";
import { useWorkspaceStore } from "@/stores/workspace";

function setup() {
  const pinia = createPinia();
  const ws = useWorkspaceStore(pinia);
  ws.config.settings.ai.endpoint = "http://127.0.0.1:3425/v1";
  ws.config.settings.ai.model = "test-model";
  const assistant = useAssistantStore(pinia);
  return { ws, assistant };
}

describe("assistant system prompt output contract", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("includes the shared concise natural-language output contract", async () => {
    const stream = vi
      .spyOn(api, "aiChatWithToolsStream")
      .mockResolvedValue({ content: "ok", toolCalls: [] });
    const { assistant } = setup();

    expect(assistant.send("hello")).toBe(true);
    await vi.waitFor(() => expect(stream).toHaveBeenCalledTimes(1));

    const messages = stream.mock.calls[0][1] as Array<{ role: string; content: string }>;
    const system = messages.find((m) => m.role === "system")?.content ?? "";
    for (const required of [
      "conclusion first",
      "plain everyday language",
      "not official documentation",
      "5 bullets",
      "150 characters",
      "one sentence per item",
      "file:line",
      "no greetings",
      "no filler",
    ]) {
      expect(system.toLowerCase()).toContain(required);
    }
  });
});
