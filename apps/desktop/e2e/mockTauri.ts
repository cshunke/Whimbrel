import type { Page } from "@playwright/test";

export interface MockConfig {
  workingCopies: unknown[];
  repositories: unknown[];
  wcGroups: string[];
  repoGroups: string[];
  recentCommitMessages: string[];
  settings: unknown;
}

export interface TauriMockFixture {
  config: MockConfig;
  entries?: unknown[];
  info?: unknown;
  diff?: unknown;
  gitStatus?: unknown;
  gitRefs?: unknown;
  gitHistory?: unknown[];
  gitCommitFiles?: string[];
  conflictDetail?: unknown;
  svnLog?: unknown[];
  logDiff?: unknown;
  locale?: string;
  platform?: string;
}

export const baseSettings = {
  gitBinary: null,
  gitPullMode: "ff-only",
  gitAutoPrune: false,
  gitSignCommits: false,
  gitSigningFormat: "gpg",
  gitSigningKey: null,
  theme: "light",
  accentColor: "blue",
  iconStyle: "auto",
  locale: "en-US",
  autoWatch: true,
  defaultViewMode: "flat",
  defaultDiffMode: "split",
  fontSize: 12,
  uiFontSize: 14,
  codeLineHeight: 1.55,
  httpProxy: null,
  diffIgnoreWhitespace: false,
  defaultLogLimit: 100,
  trustServerCert: false,
  globalIgnores: [".DS_Store"],
  autoOpenTranscriptOnError: false,
  terminalApp: null,
  externalMergeTool: null,
  ai: {
    endpoint: "https://api.openai.com/v1",
    model: "",
    language: "auto",
    promptCommit: "",
    promptReview: "",
    promptSummary: "",
    promptConflict: "",
  },
};

export const svnWorkingCopy = {
  kind: "svn",
  id: "wc-svn-demo",
  name: "demo-wc",
  path: "/tmp/demo-wc",
  url: "https://svn.example.com/repos/demo/trunk",
  repoRoot: "https://svn.example.com/repos/demo",
  revision: 12,
  username: null,
  group: null,
};

export const svnInfo = {
  path: "/tmp/demo-wc",
  url: "https://svn.example.com/repos/demo/trunk",
  repoRoot: "https://svn.example.com/repos/demo",
  repoUuid: "11111111-2222-3333-4444-555555555555",
  revision: 12,
  lastChangedRev: 11,
  lastChangedAuthor: "alice",
  lastChangedDate: "2026-01-01T00:00:00.000000Z",
  nodeKind: "dir",
};

export const svnEntries = [
  {
    path: "src/app.ts",
    itemStatus: "modified",
    propsStatus: "none",
    revision: 12,
    copied: false,
    treeConflicted: false,
    changelist: null,
    lock: null,
    isDir: false,
  },
  {
    path: "notes/plan.md",
    itemStatus: "modified",
    propsStatus: "none",
    revision: 10,
    copied: false,
    treeConflicted: false,
    changelist: null,
    lock: null,
    isDir: false,
  },
];

export const svnDiff = {
  path: "src/app.ts",
  isBinary: false,
  isImage: false,
  isUnchanged: false,
  plainContent: null,
  unifiedDiff:
    "Index: src/app.ts\n===================================================================\n--- src/app.ts\t(revision 12)\n+++ src/app.ts\t(working copy)\n@@ -1,2 +1,2 @@\n-export const answer = 0;\n+export const answer = 42;\n",
};

export async function installTauriMock(page: Page, fixture: TauriMockFixture): Promise<void> {
  await page.addInitScript((data: TauriMockFixture) => {
    Object.defineProperty(navigator, "platform", {
      configurable: true,
      get: () => data.platform ?? "Linux x86_64",
    });
    Object.defineProperty(navigator, "language", {
      configurable: true,
      get: () => data.locale ?? "en-US",
    });

    const callbacks = new Map<number, (event: unknown) => void>();
    const listeners = new Map<string, Set<number>>();
    const invokeLog: string[] = [];
    let nextCallback = 1;

    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      metadata: {
        currentWindow: { label: "main" },
        currentWebview: { label: "main", windowLabel: "main" },
      },
      transformCallback(callback: (event: unknown) => void) {
        const id = nextCallback++;
        callbacks.set(id, callback);
        return id;
      },
      unregisterCallback(id: number) {
        callbacks.delete(id);
        for (const handlers of listeners.values()) handlers.delete(id);
      },
      convertFileSrc(path: string) {
        return path;
      },
      async invoke(cmd: string, args: Record<string, unknown> = {}) {
        invokeLog.push(cmd);
        switch (cmd) {
          case "svn_version":
            return "1.14.0";
          case "get_svn_binary_path":
            return "/usr/bin/svn";
          case "git_version":
            return "2.45.0";
          case "get_git_binary_path":
            return "/usr/bin/git";
          case "get_config_path":
            return "/tmp/whimbrel-workspace.json";
          case "load_workspace":
            return data.config;
          case "update_settings":
            return data.config;
          case "set_app_icon":
            return null;
          case "watch_working_copy":
            return null;
          case "get_transcript":
            return [];
          case "svn_info":
            return data.info;
          case "svn_status":
            return data.entries ?? [];
          case "svn_diff_file":
            return data.diff;
          case "check_commit_hygiene":
            return [];
          case "svn_conflict_detail":
            return data.conflictDetail;
          case "svn_read_working_file":
            return data.conflictDetail ? String((data.conflictDetail as { working?: { content?: string } }).working?.content ?? "") : "";
          case "svn_log":
            return data.svnLog ?? [];
          case "svn_diff_revision":
            return data.logDiff ?? data.diff;
          case "git_status":
            return (
              data.gitStatus ?? {
                branch: "main",
                head: null,
                ahead: 0,
                behind: 0,
                upstream: null,
                files: [],
              }
            );
          case "git_refs":
            return data.gitRefs ?? { local: ["main"], remote: [], tags: [], stashes: [], operation: null };
          case "git_remotes":
            return [];
          case "git_worktrees":
            return [];
          case "git_history":
            return data.gitHistory ?? [];
          case "git_commit_files":
            return data.gitCommitFiles ?? [];
          case "git_diff":
            return data.diff;
          case "git_global_config":
            return { userName: "", userEmail: "" };
          case "set_git_global_config":
            return { userName: "", userEmail: "" };
          case "has_ai_api_key":
            return false;
          case "plugin:app|version":
            return "0.2.3";
          case "plugin:event|listen": {
            const handlerId = args.handler as number;
            const event = args.event as string;
            const set = listeners.get(event) ?? new Set<number>();
            set.add(handlerId);
            listeners.set(event, set);
            return handlerId;
          }
          case "plugin:event|unlisten":
            return null;
          case "plugin:event|emit":
            return null;
          default: {
            const w = window as unknown as { __tauriUnhandled?: string[] };
            w.__tauriUnhandled = [...(w.__tauriUnhandled ?? []), cmd];
            return null;
          }
        }
      },
    };
    (window as unknown as { __whimbrelMock: unknown }).__whimbrelMock = {
      invokeLog,
      listenerCount: (event: string) => listeners.get(event)?.size ?? 0,
    };
  }, fixture);
}
