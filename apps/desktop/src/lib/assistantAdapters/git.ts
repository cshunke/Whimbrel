import { git } from "@/lib/git";
import { t } from "@/lib/i18n";
import { isGitStagedChange } from "@/lib/commitSelection";
import type { WorkingCopy } from "@/types/svn";
import { clip, type AssistantToolResult, type WorkspaceStoreLike } from "./types";

export async function runGitAssistantTool(
  ws: WorkspaceStoreLike,
  cur: WorkingCopy,
  name: string,
  args: Record<string, unknown>
): Promise<AssistantToolResult> {
      switch (name) {
        case "git_list_refs": {
          const refs = await git.refs(cur.path);
          return {
            content: JSON.stringify(
              {
                local: refs.local.slice(0, 60),
                localTotal: refs.local.length,
                remote: refs.remote.slice(0, 60),
                remoteTotal: refs.remote.length,
                tags: refs.tags.slice(0, 40),
                tagsTotal: refs.tags.length,
                stashes: refs.stashes.slice(0, 20),
                operation: refs.operation,
              },
              null,
              2
            ),
            summary: `${t("aiToolGitRefs")} (${refs.local.length})`,
          };
        }
        case "git_stage_files": {
          const paths = Array.isArray(args.paths) ? args.paths.map(String).filter(Boolean) : [];
          if (paths.length === 0) throw new Error("paths is required.");
          await git.action(cur.path, { action: "stage", files: paths });
          ws.gitRefreshKey++;
          return {
            content: JSON.stringify({ staged: paths }),
            summary: `${t("aiToolGitStage")} (${paths.length})`,
          };
        }
        case "git_unstage_files": {
          const paths = Array.isArray(args.paths) ? args.paths.map(String).filter(Boolean) : [];
          if (paths.length === 0) throw new Error("paths is required.");
          await git.action(cur.path, { action: "unstage", files: paths });
          ws.gitRefreshKey++;
          return {
            content: JSON.stringify({ unstaged: paths }),
            summary: `${t("aiToolGitUnstage")} (${paths.length})`,
          };
        }
        case "get_working_copy_status": {
          const st = await git.status(cur.path);
          const q = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
          const items = st.files
            .filter((f) => !q || f.path.toLowerCase().includes(q))
            .map((f) => ({
              path: f.path,
              previousPath: f.previousPath ?? undefined,
              index: f.index,
              worktree: f.worktree,
              conflicted: f.conflicted || undefined,
            }));
          const shown = items.slice(0, 80);
          return {
            content: JSON.stringify(
              {
                repository: {
                  name: cur.name,
                  path: cur.path,
                  branch: st.branch,
                  head: st.head,
                  upstream: st.upstream,
                  ahead: st.ahead,
                  behind: st.behind,
                },
                total: items.length,
                shown: shown.length,
                truncated: items.length > shown.length,
                entries: shown,
              },
              null,
              2
            ),
            summary: t("aiToolSummaryStatus", { n: items.length }),
          };
        }
        case "get_file_diff": {
          const path = typeof args.path === "string" && args.path.trim() ? args.path.trim() : "";
          if (!path) throw new Error("Specify a file path for Git diff.");
          const st = await git.status(cur.path);
          const entry = st.files.find((f) => f.path === path);
          const source: "staged" | "working" =
            entry && entry.index !== "." && entry.index !== "?" && (entry.worktree === "." || entry.worktree === " ")
              ? "staged"
              : "working";
          const diff = await git.diff(
            cur.path,
            { source, file: path, previousPath: entry?.previousPath },
            ws.config.settings.diffIgnoreWhitespace
          );
          if (diff.isBinary) {
            return { content: `Binary file: ${path}`, summary: t("aiToolSummaryDiff", { path }) };
          }
          return {
            content: clip(`File (${source}): ${path}\n\n${diff.plainContent ?? diff.unifiedDiff ?? ""}`),
            summary: t("aiToolSummaryDiff", { path }),
          };
        }
        case "get_log": {
          const limitRaw = typeof args.limit === "number" && Number.isFinite(args.limit) ? args.limit : 15;
          const limit = Math.max(1, Math.min(50, Math.round(limitRaw)));
          const filePath = typeof args.path === "string" && args.path.trim() ? args.path.trim() : undefined;
          const commits = await git.history(cur.path, false, undefined, filePath, limit, 0);
          return {
            content: JSON.stringify(
              commits.map((c) => ({
                id: c.id.slice(0, 10),
                refs: c.refs || undefined,
                author: c.author,
                date: c.date,
                subject: c.subject,
                body: c.body ? c.body.slice(0, 300) : undefined,
              })),
              null,
              2
            ),
            summary: t("aiToolSummaryLog", { n: commits.length }),
          };
        }
        case "get_blame": {
          const path = typeof args.path === "string" ? args.path.trim() : "";
          if (!path) throw new Error("path is required.");
          const lines = await git.blame(cur.path, path);
          const shown = lines.slice(0, 200);
          const text = shown
            .map((l) => `L${l.line}\t${l.commit.slice(0, 8)} ${l.author}: ${l.text}`)
            .join("\n");
          const note =
            lines.length > shown.length ? `\n... (${lines.length - shown.length} more lines omitted)` : "";
          return {
            content: clip(`Blame for ${path}:\n${text}${note}`),
            summary: t("aiToolSummaryBlame", { path, n: lines.length }),
          };
        }
        case "list_shelves": {
          const refs = await git.refs(cur.path);
          return {
            content: JSON.stringify(refs.stashes, null, 2),
            summary: t("aiToolSummaryShelves", { n: refs.stashes.length }),
          };
        }
        case "switch_tab": {
          const tab = String(args.tab || "");
          if (tab === "changes") ws.gitTab = "changes";
          else if (tab === "log" || tab === "history") ws.gitTab = "history";
          else if (tab === "blame") ws.gitTab = "blame";
          else throw new Error("For Git workspaces, tab must be changes, log/history, or blame.");
          ws.gitTabSeq++;
          return { content: `Switched to Git tab: ${ws.gitTab}`, summary: t("aiToolSummarySwitchTab", { tab: ws.gitTab }) };
        }
        case "draft_commit": {
          const requested: string[] = Array.isArray(args.paths)
            ? Array.from(new Set((args.paths as unknown[]).map((p) => String(p)).filter(Boolean)))
            : [];
          const st = await git.status(cur.path);
          const staged = st.files.filter(isGitStagedChange);
          const stagedPaths = new Set(staged.map((f) => f.path));
          if (requested.length > 0) {
            const matched = requested.filter((p) => stagedPaths.has(p));
            if (matched.length === 0) {
              throw new Error(
                "No staged, non-conflicted paths matched. Stage changes before opening the commit dialog."
              );
            }
          }
          if (staged.length === 0) {
            throw new Error("No staged changes to commit. Stage changes first.");
          }
          const ignored = requested.length > 0
            ? requested.filter((p) => !stagedPaths.has(p)).length
            : 0;
          ws.gitCommitDraftMessage =
            typeof args.message === "string" ? args.message.trim() : null;
          ws.showGitCommitModal = true;
          return {
            content: `Opened Git Commit modal with drafted message. ${staged.length} staged file(s) will be committed${ignored > 0 ? `; ${ignored} requested path(s) are not staged and were ignored` : ""}.`,
            summary: t("aiToolSummaryDraftCommit", { n: staged.length }),
          };
        }
        default:
          throw new Error(`Tool "${name}" is SVN-only and not supported in Git workspaces.`);
      }

}
