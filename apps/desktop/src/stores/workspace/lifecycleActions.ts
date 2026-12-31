import { computed, ref, type ComputedRef, type Ref, type ShallowRef } from "vue";
import { api } from "@/lib/tauri";
import { git } from "@/lib/git";
import { routeAppError } from "@/lib/errorRouting";
import { urlWithinScope } from "@/lib/repoAuth";
import { applyAppearanceCssVars, resolveAppIconVariant } from "@/lib/appearance";
import { setAppLocale, t } from "@/lib/i18n";
import type {
  AppSettings,
  RepoBookmark,
  TranscriptEntry,
  WorkingCopy,
  WorkspaceConfig,
} from "@/types/svn";
import whimbrelLightIcon from "@/assets/whimbrel-light.png";
import whimbrelDarkIcon from "@/assets/whimbrel-dark.png";
import type { ToastNotice } from "./types";

type StatusViewMode = "flat" | "tree";

export interface LifecycleActionDeps {
  config: Ref<WorkspaceConfig>;
  svnVersion: Ref<string>;
  svnBinaryPath: Ref<string>;
  gitVersion: Ref<string>;
  gitBinaryPath: Ref<string>;
  configPath: Ref<string>;
  statusViewMode: Ref<StatusViewMode>;
  activeWc: ComputedRef<WorkingCopy | null>;
  activeRepo: ComputedRef<RepoBookmark | null>;
  authPrompt: Ref<unknown>;
  toasts: Ref<ToastNotice[]>;
  transcript: ShallowRef<TranscriptEntry[]>;
  showTranscript: Ref<boolean>;
  gitCloning: Ref<boolean>;
  selectWorkingCopy: (id: string) => Promise<void>;
  selectRepository: (id: string) => Promise<void>;
  refreshAllSummaries: () => Promise<void>;
}

export function createLifecycleActions(deps: LifecycleActionDeps) {
  const {
    config,
    svnVersion,
    svnBinaryPath,
    gitVersion,
    gitBinaryPath,
    configPath,
    statusViewMode,
    activeWc,
    activeRepo,
    authPrompt,
    toasts,
    transcript,
    showTranscript,
    gitCloning,
    selectWorkingCopy,
    selectRepository,
    refreshAllSummaries,
  } = deps;

  let toastSeq = 0;
function notify(kind: ToastNotice["kind"], message: string) {
  const id = ++toastSeq;
  toasts.value.push({ id, kind, message });
  setTimeout(() => {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }, 4500);
}

function handleError(
  err: unknown,
  contextRepoKey?: string,
  retry?: (username?: string) => Promise<unknown> | unknown
) {
  const routed = routeAppError(err);
  if (routed.kind === "auth") {
    if (routed.vcs === "git") {
      if (!routed.url) {
        notify("error", routed.message || t("opFailed"));
        return;
      }
      const detail = routed.message ?? "";
      const failed = /authentication failed|returned error: 40[13]|access denied|invalid username or password/i.test(
        detail
      );
      authPrompt.value = {
        vcs: "git",
        repoKey: routed.url,
        workingCopyId: null,
        repoId: null,
        message: failed ? t("gitAuthFailedHint") : t("gitAuthRequiredHint"),
        retry,
      };
      return;
    }
    const repoKey = contextRepoKey || routed.url || activeWc.value?.repoRoot || activeRepo.value?.url || "";
    const wc = activeWc.value;
    const repo = activeRepo.value;
    const wcMatches = Boolean(
      wc &&
        repoKey &&
        ((wc.repoRoot && urlWithinScope(repoKey, wc.repoRoot)) ||
          (wc.url && urlWithinScope(repoKey, wc.url)))
    );
    const repoMatches = Boolean(repo && repoKey && urlWithinScope(repoKey, repo.url));
    authPrompt.value = {
      vcs: "svn",
      repoKey,
      workingCopyId: wcMatches ? wc!.id : null,
      repoId: repoMatches ? repo!.id : null,
      message: routed.message,
      retry,
    };
    return;
  }
  if (routed.kind === "cancelled") {
    notify("info", t("operationCancelled"));
    return;
  }
  if (!gitCloning.value && config.value.settings.autoOpenTranscriptOnError) {
    showTranscript.value = true;
  }
  notify("error", routed.message);
}

async function refreshTranscript() {
  try {
    transcript.value = await api.getTranscript();
  } catch {
    // ignore
  }
}

async function refreshRecentMessages() {
  try {
    const latest = await api.loadWorkspace();
    config.value = {
      ...config.value,
      recentCommitMessages: latest.recentCommitMessages,
    };
  } catch {
    // ignore
  }
}

async function init() {
  try {
    // Do not read the credential store at startup: unsigned macOS builds prompt
    // for the keychain password on every read. SettingsModal asks on demand.
    const [ver, bin, gVer, gBin, cfgPath] = await Promise.all([
      api.svnVersion().catch(() => ""),
      api.getSvnBinaryPath().catch(() => ""),
      git.version().catch(() => ""),
      git.binaryPath().catch(() => ""),
      api.getConfigPath().catch(() => ""),
    ]);
    svnVersion.value = ver;
    svnBinaryPath.value = bin;
    gitVersion.value = gVer;
    gitBinaryPath.value = gBin;
    configPath.value = cfgPath;
  } catch (e) {
    handleError(e);
  }
  try {
    config.value = await api.loadWorkspace();
    applySettingsSideEffects(config.value.settings);
    statusViewMode.value = config.value.settings.defaultViewMode || "flat";
    if (config.value.workingCopies.length > 0) {
      await selectWorkingCopy(config.value.workingCopies[0].id);
    } else if (config.value.repositories.length > 0) {
      await selectRepository(config.value.repositories[0].id);
    }
    void refreshAllSummaries();
  } catch (e) {
    handleError(e);
  }
  await refreshTranscript();
}

const isDarkTheme = ref(false);
let appliedAppIcon: "light" | "dark" | null = null;

function resolveAppIcon(settings: AppSettings, dark: boolean): "light" | "dark" {
  return resolveAppIconVariant(settings, dark);
}

function syncAppIcon(settings: AppSettings, dark: boolean) {
  const variant = resolveAppIcon(settings, dark);
  if (appliedAppIcon === variant) return;
  appliedAppIcon = variant;
  api.setAppIcon(variant).catch(() => {
    appliedAppIcon = null;
  });
}

const activeLogo = computed(() =>
  resolveAppIcon(config.value.settings, isDarkTheme.value) === "dark"
    ? whimbrelDarkIcon
    : whimbrelLightIcon
);

function applySettingsSideEffects(settings: AppSettings) {
  applyTheme(settings.theme);
  const dark = document.documentElement.classList.contains("dark");
  isDarkTheme.value = dark;
  syncAppIcon(settings, dark);
  setAppLocale(settings.locale || "system");
  applyAppearanceCssVars(settings, dark);
}

function applyTheme(theme: "system" | "light" | "dark") {
  const root = document.documentElement;
  if (theme === "dark") {
    root.classList.add("dark");
  } else if (theme === "light") {
    root.classList.remove("dark");
  } else {
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    root.classList.toggle("dark", prefersDark);
  }
}

// Registration touches the filesystem; never let it delay showing the workspace.
function startWatching(path: string): void {
  void api.watchWorkingCopy(path).catch(() => {});
}

  return {
    notify,
    handleError,
    refreshTranscript,
    refreshRecentMessages,
    init,
    isDarkTheme,
    activeLogo,
    applySettingsSideEffects,
    startWatching,
  };
}
