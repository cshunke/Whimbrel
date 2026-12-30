import { api } from "@/lib/tauri";
import { t } from "@/lib/i18n";
import { isSvnCommittableStatus } from "@/lib/commitSelection";
import { isSvnConflicted } from "@/lib/svnConflict";
import type { WorkingCopy } from "@/types/svn";
import { clip, type AssistantToolResult, type ConfirmDetails, type WorkspaceStoreLike } from "./types";

export async function runSvnAssistantTool(
  ws: WorkspaceStoreLike,
  requireWc: () => WorkingCopy,
  name: string,
  args: Record<string, unknown>,
  details?: ConfirmDetails
): Promise<AssistantToolResult> {
  const wc = ws.activeWc;
    switch (name) {
      case "get_working_copy_status": {
        const cur = requireWc();
        const entries = await api.svnStatus(cur.path, false, cur.repoRoot, cur.username);
        const q = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
        const items = entries
          .filter((e) => !q || e.path.toLowerCase().includes(q))
          .map((e) => ({
            path: e.path,
            status: e.itemStatus,
            propsStatus: e.propsStatus || undefined,
            revision: e.revision ?? undefined,
            changelist: e.changelist || undefined,
            lock: e.lock?.owner || undefined,
            treeConflicted: e.treeConflicted || undefined,
            isDir: e.isDir || undefined,
          }));
        const shown = items.slice(0, 80);
        return {
          content: JSON.stringify(
            {
              workingCopy: {
                name: cur.name,
                path: cur.path,
                url: cur.url,
                revision: cur.revision,
                checkedFiles: Array.from(ws.checkedPaths),
                selectedFile: ws.selectedFilePath,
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
        const cur = requireWc();
        const path =
          typeof args.path === "string" && args.path.trim()
            ? args.path.trim()
            : ws.selectedFilePath;
        if (!path) throw new Error("No file path given and no file selected.");
        const entry = ws.statusEntries.find((e) => e.path === path);
        const diff = await api.svnDiffFile(
          cur.path,
          path,
          entry?.itemStatus ?? null,
          ws.config.settings.diffIgnoreWhitespace,
          cur.repoRoot,
          cur.username
        );
        if (diff.isBinary) {
          return {
            content: `Binary file: ${path}`,
            summary: t("aiToolSummaryDiff", { path }),
          };
        }
        const body = diff.plainContent ?? diff.unifiedDiff ?? "";
        return {
          content: clip(`File: ${path}\n\n${body}`),
          summary: t("aiToolSummaryDiff", { path }),
        };
      }

      case "get_log": {
        const activeRepo = ws.activeRepo;
        const logRemoteUrl = ws.logRemoteUrl;
        let target: string | undefined;
        let repoKey: string | undefined;
        let username: string | undefined;
        if (logRemoteUrl) {
          target = logRemoteUrl;
          repoKey = activeRepo?.url ?? wc?.repoRoot ?? logRemoteUrl;
          username = activeRepo?.username ?? wc?.username ?? undefined;
        } else if (activeRepo) {
          target = ws.repoBrowseUrl || activeRepo.url;
          repoKey = activeRepo.url;
          username = activeRepo.username ?? wc?.username ?? undefined;
        } else {
          target = wc?.path ?? undefined;
          repoKey = wc?.repoRoot ?? undefined;
          username = wc?.username ?? undefined;
        }
        if (!target) throw new Error("No working copy or repository selected.");
        const limitRaw =
          typeof args.limit === "number" && Number.isFinite(args.limit) ? args.limit : 10;
        const limit = Math.max(1, Math.min(50, Math.round(limitRaw)));
        const path = typeof args.path === "string" && args.path.trim() ? args.path.trim() : null;
        const entries = await api.svnLog(
          target,
          limit,
          null,
          null,
          path,
          repoKey,
          username
        );
        return {
          content: JSON.stringify(
            entries.map((e) => ({
              revision: e.revision,
              author: e.author,
              date: e.date,
              message: e.message.slice(0, 500),
              paths: e.paths.slice(0, 30).map((p) => `${p.action} ${p.path}`),
            })),
            null,
            2
          ),
          summary: t("aiToolSummaryLog", { n: entries.length }),
        };
      }

      case "get_blame": {
        const cur = requireWc();
        const path = typeof args.path === "string" ? args.path.trim() : "";
        if (!path) throw new Error("path is required.");
        const lines = await api.svnBlameOpts(
          cur.path,
          path,
          null,
          ws.blameIgnoreWhitespace,
          cur.repoRoot,
          cur.username
        );
        const shown = lines.slice(0, 200);
        const text = shown
          .map(
            (l) =>
              `L${l.lineNumber}\tr${l.revision ?? "?"} ${l.author} ${l.date.slice(0, 10)}: ${l.content}`
          )
          .join("\n");
        const note =
          lines.length > shown.length
            ? `\n... (${lines.length - shown.length} more lines omitted)`
            : "";
        return {
          content: clip(`Blame for ${path}:\n${text}${note}`),
          summary: t("aiToolSummaryBlame", { path, n: lines.length }),
        };
      }

      case "get_properties": {
        const cur = requireWc();
        const path = typeof args.path === "string" ? args.path.trim() : "";
        if (!path) throw new Error("path is required.");
        const props = await api.svnListProps(cur.path, path);
        return {
          content: JSON.stringify({ path, properties: props }, null, 2),
          summary: t("aiToolSummaryProps", { path }),
        };
      }

      case "get_wc_health": {
        const cur = requireWc();
        const health = await api.svnHealth(cur.path, cur.repoRoot, cur.username);
        return {
          content: JSON.stringify(health, null, 2),
          summary: t("aiToolSummaryHealth"),
        };
      }

      case "list_shelves": {
        const cur = requireWc();
        const shelves = await api.listShelves(cur.path);
        return {
          content: JSON.stringify(shelves, null, 2),
          summary: t("aiToolSummaryShelves", { n: shelves.length }),
        };
      }

      case "list_remote": {
        const url =
          typeof args.url === "string" && args.url.trim()
            ? args.url.trim()
            : ws.repoBrowseUrl || ws.activeRepo?.url || wc?.url || "";
        if (!url) throw new Error("No repository URL available.");
        // Only reuse stored credentials when the requested URL belongs to the active repository.
        const currentRoot = ws.activeRepo?.url ?? wc?.repoRoot;
        const sameRepo = Boolean(currentRoot && (url === currentRoot || url.startsWith(`${currentRoot}/`)));
        const repoKey = sameRepo ? currentRoot ?? undefined : undefined;
        const username = sameRepo
          ? ws.activeRepo?.username ?? wc?.username ?? undefined
          : undefined;
        const entries = await api.svnList(url, repoKey, username);
        const shown = entries.slice(0, 100);
        return {
          content: JSON.stringify(
            {
              url,
              total: entries.length,
              shown: shown.length,
              truncated: entries.length > shown.length,
              entries: shown.map((e) => ({
                kind: e.kind,
                name: e.name,
                url: e.url,
                size: e.size ?? undefined,
                revision: e.commitRev,
              })),
            },
            null,
            2
          ),
          summary: t("aiToolSummaryRemote", { n: entries.length }),
        };
      }

      case "switch_tab": {
        const tab = String(args.tab || "");
        if (!["changes", "log", "blame", "repo"].includes(tab)) {
          throw new Error("tab must be one of changes, log, blame, repo.");
        }
        ws.activeTab = tab as "changes" | "log" | "blame" | "repo";
        if (tab === "log") await ws.loadLog();
        if (tab === "repo") {
          const url = ws.repoBrowseUrl || ws.activeRepo?.url || wc?.url;
          if (url) await ws.browseRepo(url);
        }
        return {
          content: `Switched to tab: ${tab}`,
          summary: t("aiToolSummarySwitchTab", { tab }),
        };
      }

      case "open_file": {
        requireWc();
        const path = typeof args.path === "string" ? args.path.trim() : "";
        if (!path) throw new Error("path is required.");
        ws.activeTab = "changes";
        await ws.selectFile(path);
        return {
          content: `Opened ${path} in Working Copy view.`,
          summary: t("aiToolSummaryOpenFile", { path }),
        };
      }

      case "open_revision": {
        const rev = Number(args.revision);
        if (!Number.isFinite(rev) || rev <= 0) throw new Error("revision must be a positive number.");
        const r = Math.round(rev);
        ws.activeTab = "log";
        await ws.loadLog();
        await ws.selectLogRevision(r);
        return {
          content: `Opened r${r} in Log view.`,
          summary: t("aiToolSummaryOpenRev", { rev: r }),
        };
      }

      case "add_files": {
        requireWc();
        const paths = Array.isArray(args.paths)
          ? (args.paths as unknown[]).map((p) => String(p)).filter(Boolean)
          : [];
        if (paths.length === 0) throw new Error("paths is required.");
        const ok = await ws.addFiles(paths);
        if (!ok) throw new Error("svn add failed. Check Transcript for details.");
        return {
          content: JSON.stringify({ added: paths }),
          summary: t("aiToolSummaryAddFiles", { n: paths.length }),
        };
      }

      case "delete_files": {
        requireWc();
        const paths = Array.isArray(args.paths)
          ? (args.paths as unknown[]).map((p) => String(p)).filter(Boolean)
          : [];
        if (paths.length === 0) throw new Error("paths is required.");
        const ok = await ws.deleteFiles(paths, false);
        if (!ok) throw new Error("Delete failed. Check Transcript for details.");
        return {
          content: JSON.stringify({ deleted: paths }),
          summary: t("aiToolSummaryDeleteFiles", { n: paths.length }),
        };
      }

      case "draft_commit": {
        const cur = requireWc();
        let requested: string[] = Array.isArray(args.paths)
          ? (args.paths as unknown[]).map((p) => String(p)).filter(Boolean)
          : [];
        if (requested.length === 0 && ws.checkedPaths.size > 0) {
          requested = Array.from(ws.checkedPaths);
        }
        const entries = await api.svnStatus(cur.path, false, cur.repoRoot, cur.username);
        const statusMap = new Map(entries.map((e) => [e.path, e]));
        let tracked: string[] = [];
        let unversioned: string[] = [];
        let ignored = 0;
        if (requested.length > 0) {
          const unique = Array.from(new Set(requested));
          tracked = unique.filter((p) => {
            const e = statusMap.get(p);
            return Boolean(e && isSvnCommittableStatus(e.itemStatus) && !isSvnConflicted(e));
          });
          unversioned = unique.filter((p) => statusMap.get(p)?.itemStatus === "unversioned");
          ignored = unique.length - tracked.length - unversioned.length;
          if (tracked.length === 0 && unversioned.length === 0) {
            throw new Error("No changed, non-conflicted paths matched.");
          }
        } else {
          tracked = entries
            .filter((e) => isSvnCommittableStatus(e.itemStatus) && !isSvnConflicted(e))
            .map((e) => e.path);
          if (tracked.length === 0) {
            throw new Error("No changed files to commit.");
          }
        }
        ws.checkedPaths = new Set(tracked);
        ws.commitDraftUnversioned = unversioned;
        ws.commitDraftMessage = typeof args.message === "string" ? args.message : null;
        ws.showCommitModal = true;
        return {
          content: `Opened Commit dialog with ${tracked.length} tracked and ${unversioned.length} unversioned files${ignored > 0 ? `; ${ignored} invalid path(s) ignored` : ""}.`,
          summary: t("aiToolSummaryDraftCommit", { n: tracked.length + unversioned.length }),
        };
      }

      case "open_branch_dialog": {
        requireWc();
        const mode = String(args.mode || "");
        if (!["switch", "merge", "branch"].includes(mode)) {
          throw new Error("mode must be switch, merge, or branch.");
        }
        const targetUrl = typeof args.targetUrl === "string" && args.targetUrl.trim()
          ? args.targetUrl.trim()
          : undefined;
        ws.branchPreset = {
          mode: mode as "switch" | "merge" | "branch",
          targetUrl,
        };
        ws.showBranchModal = true;
        return {
          content: `Opened ${mode} dialog${targetUrl ? ` for ${targetUrl}` : ""}.`,
          summary: t("aiToolSummaryBranchDialog"),
        };
      }

      case "update_working_copy": {
        requireWc();
        const ok = await ws.updateWc();
        if (!ok) {
          if (ws.authPrompt) {
            throw new Error("Authentication required — login dialog is open; tell the user to complete it.");
          }
          if (ws.confirmDialog) throw new Error("Action was cancelled.");
          throw new Error("Update failed. Check Transcript for details.");
        }
        return {
          content: "Working copy updated successfully.",
          summary: t("aiToolSummaryUpdate"),
        };
      }

      case "cleanup_working_copy": {
        requireWc();
        const ok = await ws.cleanupWc();
        if (!ok) {
          if (ws.authPrompt) throw new Error("Authentication required for cleanup.");
          throw new Error("Cleanup failed. Check Transcript for details.");
        }
        return {
          content: "Working copy cleanup completed.",
          summary: t("aiToolSummaryCleanup"),
        };
      }

      case "commit_changes": {
        const cur = requireWc();
        const message = typeof args.message === "string" ? args.message.trim() : "";
        if (!message) throw new Error("message is required.");
        let paths: string[] = details?.paths
          ? [...details.paths]
          : Array.isArray(args.paths)
            ? (args.paths as unknown[]).map((p) => String(p)).filter(Boolean)
            : [];
        let addPaths: string[] = details?.addPaths ? [...details.addPaths] : [];
        const prepared = Boolean(details && Array.isArray(details.paths));
        if (!prepared) {
          if (addPaths.length === 0 && paths.length > 0) {
            const entries = await api.svnStatus(cur.path, false, cur.repoRoot, cur.username);
            const map = new Map(entries.map((e) => [e.path, e]));
            addPaths = paths.filter((p) => map.get(p)?.itemStatus === "unversioned");
            paths = paths.filter((p) => !addPaths.includes(p));
          } else if (paths.length === 0) {
            const entries = await api.svnStatus(cur.path, false, cur.repoRoot, cur.username);
            paths = entries
              .filter(
                (e) =>
                  e.itemStatus !== "unversioned" &&
                  e.itemStatus !== "normal" &&
                  e.itemStatus !== "ignored" &&
                  !isSvnConflicted(e)
              )
              .map((e) => e.path);
          }
        }
        if (addPaths.length > 0) {
          const okAdd = await ws.addFiles(addPaths);
          if (!okAdd) throw new Error("svn add failed before commit. Check Transcript.");
          paths = [...paths, ...addPaths];
        }
        if (paths.length === 0) throw new Error("No tracked changed files to commit.");
        const ok = await ws.commitFiles(paths, message);
        if (!ok) throw new Error("Commit failed. Check Transcript for details.");
        return {
          content: JSON.stringify({ committed: paths, added: addPaths, message }),
          summary: t("aiToolSummaryCommit", { n: paths.length }),
        };
      }

      case "revert_files": {
        requireWc();
        const paths = Array.isArray(args.paths)
          ? (args.paths as unknown[]).map((p) => String(p)).filter(Boolean)
          : [];
        if (paths.length === 0) throw new Error("paths is required.");
        const ok = await ws.revertFiles(paths);
        if (!ok) throw new Error("Revert failed. Check Transcript for details.");
        return {
          content: JSON.stringify({ reverted: paths }),
          summary: t("aiToolSummaryRevert", { n: paths.length }),
        };
      }

      case "resolve_conflict": {
        requireWc();
        const path = typeof args.path === "string" ? args.path.trim() : "";
        const accept = String(args.accept || "");
        if (!path) throw new Error("path is required.");
        if (!["mine-full", "theirs-full", "working"].includes(accept)) {
          throw new Error("accept must be mine-full, theirs-full, or working.");
        }
        const ok = await ws.resolveFiles([path], accept);
        if (!ok) throw new Error("Resolve failed. Check Transcript for details.");
        return {
          content: JSON.stringify({ path, accept }),
          summary: t("aiToolSummaryResolve", { path, accept }),
        };
      }

      case "add_ignore": {
        requireWc();
        const path = typeof args.path === "string" ? args.path.trim() : "";
        if (!path) throw new Error("path is required.");
        const byExt = Boolean(args.byExtension);
        const ok = await ws.addIgnore(path, byExt);
        if (!ok) throw new Error("Add ignore failed. Check Transcript for details.");
        return {
          content: JSON.stringify({ path, byExtension: byExt }),
          summary: t("aiToolSummaryIgnore", { path }),
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
}
