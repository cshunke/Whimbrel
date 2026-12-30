import { createPinia } from "pinia";
import { createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";
import { expect, it, vi } from "vitest";
import GitHistoryView from "@/components/GitHistoryView.vue";
import { git } from "./git";
import { t } from "./i18n";

it("requests the first page of history as soon as the view opens", async () => {
  vi.stubGlobal("localStorage", { getItem: () => null });
  const history = vi.spyOn(git, "history").mockResolvedValue([]);
  try {
    const app = createSSRApp(GitHistoryView, {
      path: "/repo",
      status: { branch: "main", head: "abc", ahead: 0, behind: 0, upstream: null, files: [] },
      refFilter: "",
      disabled: false,
    });
    app.use(createPinia());
    const html = await renderToString(app);
    expect(history).toHaveBeenCalledOnce();
    expect(history.mock.calls[0][0]).toBe("/repo");
    expect(html).toContain(t("gitHistorySearchModeMessage"));
    expect(html).toContain(t("gitHistorySearchModeAuthor"));
    expect(html).toContain(t("gitHistorySearchModeCode"));
  } finally {
    history.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("shows loading feedback while history is loading", async () => {
  vi.stubGlobal("localStorage", { getItem: () => null });
  const pending = new Promise<never>(() => {});
  const history = vi.spyOn(git, "history").mockReturnValue(pending);
  try {
    const app = createSSRApp(GitHistoryView, {
      path: "/repo",
      status: { branch: "main", head: "abc", ahead: 0, behind: 0, upstream: null, files: [] },
      refFilter: "",
      disabled: false,
    });
    app.use(createPinia());
    const html = await renderToString(app);
    expect(history).toHaveBeenCalledOnce();
    expect(html).toContain(t("gitHistoryLoading"));
  } finally {
    history.mockRestore();
    vi.unstubAllGlobals();
  }
});
