import { createPinia } from "pinia";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AiResultModal from "@/components/AiResultModal.vue";
import ConfirmModal from "@/components/ConfirmModal.vue";
import DiffViewer from "@/components/DiffViewer.vue";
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

  it("mounts AiResultModal and ConfirmModal cleanly", async () => {
    for (const Component of [AiResultModal, ConfirmModal]) {
      const app = createSSRApp(Component);
      app.use(createPinia());
      const html = await renderToString(app);
      expect(typeof html).toBe("string");
    }
  });
});
