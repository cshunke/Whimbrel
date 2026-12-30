import { createPinia } from "pinia";
import { createSSRApp, h } from "vue";
import { renderToString, type SSRContext } from "vue/server-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AiAssistantPanel from "@/components/AiAssistantPanel.vue";
import AiResultModal from "@/components/AiResultModal.vue";
import ConfirmModal from "@/components/ConfirmModal.vue";
import ContextMenu from "@/components/ContextMenu.vue";
import ContextMenuItem from "@/components/ContextMenuItem.vue";
import DiffViewer from "@/components/DiffViewer.vue";
import GitRefsPanel from "@/components/GitRefsPanel.vue";
import GuidePanel from "@/components/GuidePanel.vue";
import GuidePicker from "@/components/GuidePicker.vue";
import TranscriptDrawer from "@/components/TranscriptDrawer.vue";
import WorkingCopyView from "@/components/WorkingCopyView.vue";
import { useGuideStore } from "@/stores/guide";
import { getAppLocale, setAppLocale } from "@/lib/i18n";
import { useAssistantStore } from "@/stores/assistant";
import { useWorkspaceStore } from "@/stores/workspace";

describe("core view SSR mount smoke tests", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("mounts DiffViewer with a large diff without TDZ or runtime errors", async () => {
    const unifiedDiff = "@@ -0,0 +1,500 @@\n" + "+const x = 1;\n".repeat(500);
    const app = createSSRApp(DiffViewer, {
      diff: {
        path: "src/app.ts",
        unifiedDiff,
        isBinary: false,
        isImage: false,
        isUnchanged: false,
      },
      loading: false,
    });
    app.use(createPinia());
    const html = await renderToString(app);
    expect(html).toContain("src/app.ts");
    expect(html).toContain("whitespace-pre-wrap break-words");
  });

  it("applies wrap to unified diffs", async () => {
    const unifiedDiff = "@@ -1,1 +1,1 @@\n-old\n+" + "x".repeat(400);
    const app = createSSRApp(DiffViewer, {
      diff: {
        path: "src/app.ts",
        unifiedDiff,
        isBinary: false,
        isImage: false,
        isUnchanged: false,
      },
      loading: false,
    });
    const pinia = createPinia();
    app.use(pinia);
    useWorkspaceStore(pinia).config.settings.defaultDiffMode = "unified";
    const html = await renderToString(app);
    expect(html).toContain("src/app.ts");
    expect(html).toContain("whitespace-pre-wrap break-words");
  });

  it("applies wrap to the unchanged-file preview", async () => {
    const app = createSSRApp(DiffViewer, {
      diff: {
        path: "src/plain.ts",
        unifiedDiff: "",
        isBinary: false,
        isImage: false,
        isUnchanged: true,
        plainContent: "const longLine = " + "x".repeat(400),
      },
      loading: false,
    });
    app.use(createPinia());
    const html = await renderToString(app);
    expect(html).toContain("src/plain.ts");
    expect(html).toContain("whitespace-pre-wrap break-words");
  });

  it("renders the assistant panel and shows Jump to latest only while away from the bottom", async () => {
    const previousLocale = getAppLocale();
    setAppLocale("en-US");
    try {
      const pinia = createPinia();
      const assistant = useAssistantStore(pinia);
      assistant.showPanel = true;
      assistant.messages = [
        { id: "u1", role: "user", content: "Review my changes" },
        { id: "a1", role: "assistant", content: "Looking at the diff now." },
      ];
      assistant.nearBottom = false;

      const render = async () => {
        const app = createSSRApp(AiAssistantPanel);
        app.use(pinia);
        return renderToString(app);
      };

      const awayHtml = await render();
      expect(awayHtml).toContain("Review my changes");
      expect(awayHtml).toContain("Looking at the diff now.");
      expect(awayHtml).toContain("Jump to latest");

      assistant.nearBottom = true;
      const bottomHtml = await render();
      expect(bottomHtml).not.toContain("Jump to latest");
    } finally {
      setAppLocale(previousLocale);
    }
  });

  it("renders the Guide panel with concise answer, folded detail, and whitelisted action only", async () => {
    const previousLocale = getAppLocale();
    setAppLocale("en-US");
    try {
      const pinia = createPinia();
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
      const guide = useGuideStore(pinia);
      const render = async () => {
        const app = createSSRApp(GuidePanel);
        app.use(pinia);
        return renderToString(app);
      };

      guide.panel = {
        loading: false,
        question: "What does Update do?",
        answer: "Update syncs the working copy with the repository.",
        actionId: "update-workspace",
        error: null,
      };
      const html = await render();
      expect(html).toContain("Guide");
      expect(html).toContain("Update syncs the working copy with the repository.");
      expect(html).toContain("Update working copy");
      expect(html).not.toContain("Do it");
      expect(html).toContain("Still unclear? Continue in the AI chat…");

      guide.panel = {
        loading: false,
        question: "Unknown?",
        answer: "I don't know.",
        actionId: "not-a-whitelisted-action",
        error: null,
      };
      const unknownHtml = await render();
      expect(unknownHtml).toContain("I don&#039;t know.");
      expect(unknownHtml).not.toContain("Update working copy");

      guide.panel = {
        loading: false,
        question: "Error?",
        answer: "",
        actionId: null,
        error: "AI request failed",
      };
      const errorHtml = await render();
      expect(errorHtml).toContain("AI request failed");
    } finally {
      setAppLocale(previousLocale);
    }
  });

  it("renders the single Guide picker button", async () => {
    const previousLocale = getAppLocale();
    setAppLocale("en-US");
    try {
      const pinia = createPinia();
      const app = createSSRApp(GuidePicker);
      app.use(pinia);
      const html = await renderToString(app);
      expect(html).toContain("data-guide-pick-toggle");
      expect(html).toContain("Ask Guide: what is this? / how do I use it?");
      expect(html).not.toContain("guidePickHint");
      expect(html).not.toContain("shifted");

      const assistant = useAssistantStore(pinia);
      assistant.showPanel = true;
      const withPanel = await renderToString(createSSRApp(GuidePicker).use(pinia));
      expect(withPanel).toContain("shifted");
    } finally {
      setAppLocale(previousLocale);
    }
  });

  it("exposes a Guide tap target for each transcript command", async () => {
    const previousLocale = getAppLocale();
    setAppLocale("en-US");
    try {
      const pinia = createPinia();
      const ws = useWorkspaceStore(pinia);
      ws.showTranscript = true;
      ws.transcript = [
        {
          id: "t1",
          timestamp: "2026-01-01T00:00:00Z",
          command: "svn update --accept postpone -- /tmp/demo",
          cwd: "/tmp/demo",
          exitCode: 0,
          durationMs: 12,
          stdout: "",
          stderr: "",
          ok: true,
        },
      ];
      const app = createSSRApp(TranscriptDrawer);
      app.use(pinia);
      const html = await renderToString(app);
      expect(html).toContain("svn update");
      expect(html).toContain('data-guide-command="svn update --accept postpone -- /tmp/demo"');
      expect(html).not.toContain("Run in terminal");
    } finally {
      setAppLocale(previousLocale);
    }
  });

  it("mounts AiResultModal and ConfirmModal cleanly", async () => {
    for (const Component of [AiResultModal, ConfirmModal]) {
      const app = createSSRApp(Component);
      app.use(createPinia());
      const html = await renderToString(app);
      expect(typeof html).toBe("string");
    }
  });

  it("folds long AI answers behind a Show details toggle in the result modal and assistant panel", async () => {
    const previousLocale = getAppLocale();
    setAppLocale("en-US");
    try {
      const content = "Findings:\n- one\n- two\n- three\n- four\n- five\n- hidden-sixth";
      const pinia = createPinia();
      const ws = useWorkspaceStore(pinia);
      ws.aiResultModal = { title: "AI 变更总结", loading: false, content, error: null };

      const modalApp = createSSRApp(AiResultModal);
      modalApp.use(pinia);
      const modalHtml = await renderToString(modalApp);
      expect(modalHtml).toContain("Findings:");
      expect(modalHtml).toContain("five");
      expect(modalHtml).not.toContain("hidden-sixth");
      expect(modalHtml).toContain("Show details");

      const assistant = useAssistantStore(pinia);
      assistant.showPanel = true;
      assistant.messages = [{ id: "a1", role: "assistant", content }];
      const panelApp = createSSRApp(AiAssistantPanel);
      panelApp.use(pinia);
      const panelHtml = await renderToString(panelApp);
      expect(panelHtml).toContain("Findings:");
      expect(panelHtml).not.toContain("hidden-sixth");
      expect(panelHtml).toContain("Show details");
    } finally {
      setAppLocale(previousLocale);
    }
  });

  it("renders Git refs rows as focusable keyboard context-menu targets", async () => {
    const previousLocale = getAppLocale();
    setAppLocale("en-US");
    try {
      const app = createSSRApp(GitRefsPanel, {
        refs: {
          local: ["main"],
          remote: ["origin/main"],
          tags: ["v1.0.0"],
          stashes: [
            { id: "abc123", selector: "stash@{0}", subject: "WIP", date: "2026-01-01" },
          ],
          operation: null,
        },
        status: {
          branch: "main",
          head: "abc123",
          ahead: 0,
          behind: 0,
          upstream: null,
          files: [],
        },
        remotes: [{ name: "origin", fetchUrl: "https://example.com/repo.git", pushUrl: "" }],
        worktrees: [],
        currentPath: "/repo",
        disabled: false,
        selectedStash: null,
      });
      app.use(createPinia());
      const html = await renderToString(app);
      expect(html).toContain("Local Branches");
      expect(html).toContain("main");
      expect(html).toContain("stash@{0}");
      const menuTargets = Array.from(html.matchAll(/<div\b[^>]*>/g), (match) => match[0]).filter(
        (tag) => /\bref-row\b/.test(tag) || /\bstash-card\b/.test(tag)
      );
      expect(menuTargets.length).toBeGreaterThanOrEqual(2);
      for (const tag of menuTargets) {
        expect(tag).toContain('tabindex="0"');
      }
    } finally {
      setAppLocale(previousLocale);
    }
  });

  it("shows property-only conflicts with row conflict controls in Working Copy view", async () => {
    const previousLocale = getAppLocale();
    setAppLocale("en-US");
    try {
      const pinia = createPinia();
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
      ws.activeWcId = "wc-1";
      ws.statusFilter = "conflicted";
      ws.statusEntries = [
        {
          path: "src/props.txt",
          itemStatus: "normal",
          propsStatus: "conflicted",
          copied: false,
          treeConflicted: false,
          isDir: false,
        },
      ];

      const app = createSSRApp(WorkingCopyView);
      app.use(pinia);
      const html = await renderToString(app);
      expect(html).toContain("src/props.txt");
      expect(html).toContain("Mine");
      expect(html).toContain("Theirs");
      expect(html).toContain("Resolved");
      expect(html).toContain('data-guide-control="control-svn-resolve-buttons"');
    } finally {
      setAppLocale(previousLocale);
    }
  });

  it("renders the shared ContextMenu primitive with menu semantics", async () => {
    const context: SSRContext = {};
    const app = createSSRApp({
      render: () =>
        h(
          ContextMenu,
          { open: true, anchor: { x: 40, y: 50 }, label: "Actions" },
          {
            default: () =>
              h(ContextMenuItem, null, { default: () => "Alpha" }),
          }
        ),
    });
    app.use(createPinia());
    const html = await renderToString(app, context);
    const combined = `${html}${context.teleports?.body ?? ""}`;
    expect(combined).toContain('role="menu"');
    expect(combined).toContain('aria-label="Actions"');
    expect(combined).toContain('role="menuitem"');
    expect(combined).toContain("Alpha");
  });
});
