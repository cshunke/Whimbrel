import { createPinia } from "pinia";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AiResultModal from "@/components/AiResultModal.vue";
import ConfirmModal from "@/components/ConfirmModal.vue";
import DiffViewer from "@/components/DiffViewer.vue";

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
