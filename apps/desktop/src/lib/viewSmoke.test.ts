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
import ResolveConflictsModal from "@/components/ResolveConflictsModal.vue";
import CommandPalette from "@/components/CommandPalette.vue";
import CommitModal from "@/components/CommitModal.vue";
import GitRebaseModal from "@/components/GitRebaseModal.vue";
import { useGuideStore } from "@/stores/guide";
import { getAppLocale, setAppLocale } from "@/lib/i18n";
import { useAssistantStore } from "@/stores/assistant";
import { useWorkspaceStore } from "@/stores/workspace";
import type { ConflictDetail, ConflictSide, StatusEntry } from "@/types/svn";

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
    expect(html).toContain('data-guide-control="control-diff-find"');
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

  it("renders Resolve Conflicts dialog states with guide annotations and localized copy", async () => {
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
      const conflicting = (path: string): StatusEntry => ({
        path,
        itemStatus: "conflicted",
        propsStatus: "none",
        copied: false,
        treeConflicted: false,
        isDir: false,
      });
      const available = (content: string): ConflictSide => ({
        available: true,
        content,
        reason: null,
        reasonCode: null,
      });
      const detail = (overrides: Partial<ConflictDetail> = {}): ConflictDetail => ({
        path: "src/a.txt",
        isTextConflict: true,
        isPropertyConflict: false,
        isTreeConflict: false,
        isBinaryConflict: false,
        mine: available("line 1\nMINE\nline 3\n"),
        base: available("line 1\nshared\nline 3\n"),
        theirs: available("line 1\nTHEIRS\nline 3\n"),
        working: available("line 1\n<<<<<<< .mine\nMINE\n=======\nTHEIRS\n>>>>>>> .r2\nline 3\n"),
        propertyDescription: null,
        treeConflict: null,
        ...overrides,
      });
      const render = async () => {
        const app = createSSRApp(ResolveConflictsModal);
        app.use(pinia);
        return renderToString(app);
      };

      ws.showResolveConflictDialog = true;
      ws.statusEntries = [conflicting("src/a.txt")];
      ws.resolveConflictPath = "src/a.txt";
      ws.resolveConflictDetailLoading = true;
      const loadingHtml = await render();
      expect(loadingHtml).toContain("Resolve Conflicts");
      expect(loadingHtml).toContain("Loading conflict details…");
      expect(loadingHtml).toContain('data-guide-dialog="resolve-conflicts"');
      expect(loadingHtml).toContain('data-guide-control="view-resolve-conflicts-dialog"');

      ws.resolveConflictDetailLoading = false;
      ws.resolveConflictDetail = detail();
      const textHtml = await render();
      expect(textHtml).toContain("Text conflict");
      expect(textHtml).toContain("Mine vs Theirs");
      expect(textHtml).toContain("Base vs Mine");
      expect(textHtml).toContain("Working File");
      expect(textHtml).toContain('data-guide-control="control-svn-conflict-comparison"');
      expect(textHtml).toContain('data-guide-control="control-svn-conflict-list"');
      expect(textHtml).toContain("MINE");
      expect(textHtml).toContain("THEIRS");
      expect(textHtml).toContain("Open in Editor");
      expect(textHtml).not.toContain("Merge Tool");
      expect(textHtml).toContain('data-guide-control="control-svn-conflict-open-actions"');
      expect(textHtml).toContain('data-guide-control="control-svn-conflict-actions"');
      for (const label of [
        "Use Mine",
        "Use Theirs",
        "Use Base",
        "Mine in Conflict Blocks",
        "Theirs in Conflict Blocks",
        "Keep Working File",
        "Whole file",
        "Conflicted blocks only",
      ]) {
        expect(textHtml).toContain(label);
      }

      ws.config.settings.externalMergeTool = "meld";
      const toolsHtml = await render();
      expect(toolsHtml).toContain("Merge Tool");
      ws.config.settings.externalMergeTool = null;

      ws.resolveConflictComparison = "working";
      const workingHtml = await render();
      expect(workingHtml).toContain("&lt;&lt;&lt;&lt;&lt;&lt;&lt; .mine");
      expect(workingHtml).toContain('data-conflict-marker="true"');

      ws.resolveConflictComparison = "mine-vs-theirs";
      ws.resolveConflictDetail = detail({
        mine: {
          available: false,
          content: null,
          reason: "missing",
          reasonCode: "missing",
        },
      });
      const missingHtml = await render();
      expect(missingHtml).toContain("This side is missing.");

      const missing = {
        available: false,
        content: null,
        reason: "missing",
        reasonCode: "missing" as const,
      };
      ws.resolveConflictDetail = detail({
        isTextConflict: false,
        isPropertyConflict: true,
        mine: missing,
        base: missing,
        theirs: missing,
        propertyDescription: "testprop: mine vs theirs",
      });
      const propertyHtml = await render();
      expect(propertyHtml).toContain("Property conflict");
      expect(propertyHtml).toContain("Text comparison is not available for this conflict kind.");
      expect(propertyHtml).toContain("Property conflict description");
      expect(propertyHtml).toContain("testprop: mine vs theirs");
      expect(propertyHtml).toContain("Unavailable sides");
      expect(propertyHtml).toContain("This side is missing.");
      expect(propertyHtml).toContain('data-guide-control="control-svn-nontext-conflict-actions"');
      for (const label of ["Use Mine", "Use Theirs", "Keep Working File"]) {
        expect(propertyHtml).toContain(label);
      }
      expect(propertyHtml).not.toContain("Mine vs Theirs");
      expect(propertyHtml).not.toContain("Use Base");
      expect(propertyHtml).not.toContain("Mine in Conflict Blocks");
      expect(propertyHtml).not.toContain("Conflicted blocks only");

      ws.statusEntries = [
        {
          path: "src/a.txt",
          itemStatus: "normal",
          propsStatus: "none",
          copied: false,
          treeConflicted: true,
          isDir: false,
        },
      ];
      ws.resolveConflictDetail = detail({
        isTextConflict: false,
        isTreeConflict: true,
        mine: missing,
        base: missing,
        theirs: missing,
        working: available("local\n"),
        treeConflict: { action: "add", operation: "update", kind: "file", reason: "add" },
      });
      const treeHtml = await render();
      expect(treeHtml).toContain("Tree conflict");
      expect(treeHtml).toContain("Tree conflict details");
      expect(treeHtml).toContain("Action");
      expect(treeHtml).toContain("update");
      expect(treeHtml).toContain("Reason");
      expect(treeHtml).toContain("add");
      expect(treeHtml).toContain('data-guide-control="control-svn-nontext-conflict-actions"');
      expect(treeHtml).toContain("Use Mine");
      expect(treeHtml).toContain("Keep Working File");
      expect(treeHtml).not.toContain("Mine vs Theirs");
      expect(treeHtml).not.toContain("Mine in Conflict Blocks");

      const unavailableBinary = {
        available: false,
        content: null,
        reason: "binary",
        reasonCode: "binary" as const,
      };
      ws.statusEntries = [conflicting("src/a.txt")];
      ws.resolveConflictDetail = detail({
        isTextConflict: false,
        isBinaryConflict: true,
        mine: unavailableBinary,
        base: unavailableBinary,
        theirs: unavailableBinary,
        working: unavailableBinary,
      });
      const binaryHtml = await render();
      expect(binaryHtml).toContain("Binary conflict");
      expect(binaryHtml).toContain("This is a binary conflict. Text comparison is unavailable.");
      expect(binaryHtml).toContain("Binary file — text comparison is unavailable.");
      expect(binaryHtml).toContain("Use Mine");
      expect(binaryHtml).toContain("Use Theirs");
      expect(binaryHtml).toContain("Keep Working File");
      expect(binaryHtml).not.toContain("Mine vs Theirs");
      expect(binaryHtml).not.toContain("Use Base");

      ws.resolveConflictDetail = null;
      ws.resolveConflictDetailError = "detail exploded";
      const errorHtml = await render();
      expect(errorHtml).toContain("detail exploded");
      expect(errorHtml).toContain("Retry");

      ws.resolveConflictDetailError = null;
      ws.resolveConflictPath = null;
      ws.statusEntries = [];
      const emptyHtml = await render();
      expect(emptyHtml).toContain("All conflicts are resolved.");
    } finally {
      setAppLocale(previousLocale);
    }
  });

  it("renders the Manual Merge tab with blocks, editable draft, notices, and unavailable working side fallback", async () => {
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
      ws.showResolveConflictDialog = true;
      const conflicting: StatusEntry = {
        path: "src/a.txt",
        itemStatus: "conflicted",
        propsStatus: "none",
        copied: false,
        treeConflicted: false,
        isDir: false,
      };
      ws.statusEntries = [conflicting];
      ws.resolveConflictPath = "src/a.txt";
      const available = (content: string): ConflictSide => ({
        available: true,
        content,
        reason: null,
        reasonCode: null,
      });
      const baseDetail: ConflictDetail = {
        path: "src/a.txt",
        isTextConflict: true,
        isPropertyConflict: false,
        isTreeConflict: false,
        isBinaryConflict: false,
        mine: available("MINE\n"),
        base: available("BASE\n"),
        theirs: available("THEIRS\n"),
        working: available(
          "before\n<<<<<<< .mine\nMINE\n=======\nTHEIRS\n>>>>>>> .r2\nafter\n"
        ),
        propertyDescription: null,
        treeConflict: null,
      };
      ws.resolveConflictDetail = baseDetail;
      ws.resolveConflictComparison = "manual";

      const render = async () => {
        const app = createSSRApp(ResolveConflictsModal);
        app.use(pinia);
        return renderToString(app);
      };

      const markersHtml = await render();
      expect(markersHtml).toContain("Manual Merge");
      expect(markersHtml).toContain('data-guide-control="control-svn-manual-merge"');
      expect(markersHtml).toContain("Conflict block 1");
      expect(markersHtml).toContain("Merged draft");
      expect(markersHtml).toContain("Apply and Resolve");
      expect(markersHtml).toContain(
        "Conflict markers remain. Resolve each block or remove the markers before applying."
      );

      ws.resolveConflictDetail = {
        ...baseDetail,
        working: available("resolved content\n"),
      };
      const cleanHtml = await render();
      expect(cleanHtml).not.toContain("Conflict block 1");
      expect(cleanHtml).not.toContain("Conflict markers remain.");
      expect(cleanHtml).toContain("Apply and Resolve");

      ws.resolveConflictDetail = {
        ...baseDetail,
        working: {
          available: false,
          content: null,
          reason: "missing",
          reasonCode: "missing",
        },
      };
      ws.resolveConflictComparison = "manual";
      const unavailableHtml = await render();
      expect(unavailableHtml).not.toContain("Manual Merge");
      expect(unavailableHtml).not.toContain("Merged draft");
      expect(unavailableHtml).toContain("Mine vs Theirs");
    } finally {
      setAppLocale(previousLocale);
    }
  });

  it("renders the interactive rebase modal with plan rows and validation", async () => {
    const previousLocale = getAppLocale();
    setAppLocale("en-US");
    try {
      const pinia = createPinia();
      const commits = [
        { id: "1111111111111111111111111111111111111111", parents: ["0000000000000000000000000000000000000000"], subject: "one", originalMessage: "one\n" },
        { id: "2222222222222222222222222222222222222222", parents: ["1111111111111111111111111111111111111111"], subject: "two", originalMessage: "two\n" },
      ];
      const app = createSSRApp(GitRebaseModal, {
        path: "/tmp/repo",
        base: "0000000000000000000000000000000000000000",
        expectedHead: commits[1].id,
        commits,
      });
      app.use(pinia);
      const html = await renderToString(app);
      expect(html).toContain('data-guide-dialog="git-rebase"');
      expect(html).toContain('data-guide-control="view-git-rebase-modal"');
      expect(html).toContain("Interactive Rebase");
      expect(html).toContain("one");
      expect(html).toContain("two");
      expect(html).toContain("Pick");
      expect(html).toContain("Reword");
      expect(html).toContain("Squash");
      expect(html).toContain("Fixup");
      expect(html).toContain("Drop");
      expect(html).toContain("Start Rebase");
      expect(html).toContain('title="Move up"');

      const invalidApp = createSSRApp(GitRebaseModal, {
        path: "/tmp/repo",
        base: "0000000000000000000000000000000000000000",
        expectedHead: "3333333333333333333333333333333333333333",
        commits: [
          {
            id: "3333333333333333333333333333333333333333",
            parents: ["1111111111111111111111111111111111111111", "2222222222222222222222222222222222222222"],
            subject: "merge",
            originalMessage: "merge\n",
          },
        ],
      });
      invalidApp.use(pinia);
      const invalidHtml = await renderToString(invalidApp);
      expect(invalidHtml).toContain("Merge commits cannot be included in an interactive rebase.");
    } finally {
      setAppLocale(previousLocale);
    }
  });

  it("renders the commit conflict warning with conflicted paths and a Resolve Conflicts button", async () => {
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
      ws.showCommitModal = true;
      ws.statusEntries = [
        {
          path: "src/a.txt",
          itemStatus: "conflicted",
          propsStatus: "none",
          copied: false,
          treeConflicted: false,
          isDir: false,
        },
      ];
      ws.checkedPaths = new Set(["src/a.txt"]);
      ws.commitConflictPaths = ["src/a.txt"];

      const app = createSSRApp(CommitModal);
      app.use(pinia);
      const html = await renderToString(app);
      expect(html).toContain('data-guide-control="control-svn-commit-conflict-warning"');
      expect(html).toContain("Conflicted paths still selected");
      expect(html).toContain("src/a.txt");
      expect(html).toContain("Resolve Conflicts...");
    } finally {
      setAppLocale(previousLocale);
    }
  });

  it("shows the Resolve Conflicts toolbar button and command palette action only while conflicts exist", async () => {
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
      ws.statusFilter = "changed";
      ws.statusEntries = [
        {
          path: "src/a.txt",
          itemStatus: "conflicted",
          propsStatus: "none",
          copied: false,
          treeConflicted: false,
          isDir: false,
        },
      ];

      const wcApp = createSSRApp(WorkingCopyView);
      wcApp.use(pinia);
      const wcHtml = await renderToString(wcApp);
      expect(wcHtml).toContain("Resolve Conflicts (1)");
      expect(wcHtml).toContain('data-guide-control="op-resolve-conflicts"');

      const paletteApp = createSSRApp(CommandPalette);
      paletteApp.use(pinia);
      ws.showCommandPalette = true;
      const paletteHtml = await renderToString(paletteApp);
      expect(paletteHtml).toContain("Resolve Conflicts");

      ws.statusEntries = [
        {
          path: "src/mod.txt",
          itemStatus: "modified",
          propsStatus: "none",
          copied: false,
          treeConflicted: false,
          isDir: false,
        },
      ];
      const noConflictWc = await renderToString(createSSRApp(WorkingCopyView).use(pinia));
      expect(noConflictWc).not.toContain("Resolve Conflicts");
      const noConflictPalette = await renderToString(createSSRApp(CommandPalette).use(pinia));
      expect(noConflictPalette).not.toContain("Resolve Conflicts");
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
