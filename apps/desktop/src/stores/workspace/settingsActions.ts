import type { ComputedRef, Ref, ShallowRef } from "vue";
import { api } from "@/lib/tauri";
import { git } from "@/lib/git";
import { setAppLocale } from "@/lib/i18n";
import type { AppSettings, LocaleSetting, StatusEntry, WorkingCopy, WorkspaceConfig } from "@/types/svn";
import type { MainTab } from "./types";

export interface SettingsActionDeps {
  config: Ref<WorkspaceConfig>;
  svnVersion: Ref<string>;
  svnBinaryPath: Ref<string>;
  gitVersion: Ref<string>;
  gitBinaryPath: Ref<string>;
  statusViewMode: Ref<"flat" | "tree">;
  activeWc: ComputedRef<WorkingCopy | null>;
  activeWcId: Ref<string | null>;
  activeTab: Ref<MainTab>;
  selectedFilePath: Ref<string | null>;
  statusEntries: ShallowRef<StatusEntry[]>;
  currentDiff: ShallowRef<import("@/types/svn").DiffResult | null>;
  applySettingsSideEffects: (settings: AppSettings) => void;
  startWatching: (path: string) => void;
  refreshStatus: () => Promise<void>;
  selectWorkingCopy: (id: string) => Promise<void>;
  selectRepository: (id: string) => Promise<void>;
  loadDiff: (relPath: string) => Promise<void>;
  handleError: (err: unknown, contextRepoKey?: string) => void;
}

export function createSettingsActions(deps: SettingsActionDeps) {
  const {
    config,
    svnVersion,
    svnBinaryPath,
    gitVersion,
    gitBinaryPath,
    statusViewMode,
    activeWc,
    activeWcId,
    activeTab,
    selectedFilePath,
    statusEntries,
    currentDiff,
    applySettingsSideEffects,
    startWatching,
    refreshStatus,
    selectWorkingCopy,
    selectRepository,
    loadDiff,
    handleError,
  } = deps;

  async function reapplyImportedConfig() {
    applySettingsSideEffects(config.value.settings);
    statusViewMode.value = config.value.settings.defaultViewMode || "flat";
    await saveSettings(config.value.settings);
    if (activeWcId.value && !config.value.workingCopies.some((w) => w.id === activeWcId.value)) {
      activeWcId.value = null;
    }
    if (activeWcId.value && activeWc.value) {
      if (config.value.settings.autoWatch) {
        startWatching(activeWc.value.path);
      }
      await refreshStatus();
    } else if (config.value.workingCopies.length > 0) {
      await selectWorkingCopy(config.value.workingCopies[0].id);
    } else if (config.value.repositories.length > 0) {
      await selectRepository(config.value.repositories[0].id);
    } else {
      statusEntries.value = [];
      currentDiff.value = null;
    }
  }

  async function saveSettings(next: AppSettings) {
    const prevSettings = config.value.settings;
    const prevViewMode = prevSettings.defaultViewMode;
    const prevIgnores = JSON.stringify(prevSettings.globalIgnores || []);
    const prevIgnoreWs = prevSettings.diffIgnoreWhitespace;

    // Apply immediately so Theme, Accent, Icon, Language, Font Size, Line Height render in real time
    config.value = { ...config.value, settings: next };
    applySettingsSideEffects(next);
    if (next.defaultViewMode && next.defaultViewMode !== prevViewMode) {
      statusViewMode.value = next.defaultViewMode;
      try {
        localStorage.setItem("whimbrel.statusViewMode", next.defaultViewMode);
      } catch {
        // ignore storage errors
      }
    }

    try {
      config.value = await api.updateSettings(next);
      applySettingsSideEffects(config.value.settings);
      svnBinaryPath.value = await api.getSvnBinaryPath().catch(() => svnBinaryPath.value);
      svnVersion.value = await api.svnVersion().catch(() => svnVersion.value);
      gitBinaryPath.value = await git.binaryPath().catch(() => gitBinaryPath.value);
      gitVersion.value = await git.version().catch(() => gitVersion.value);
      if (activeWc.value && next.autoWatch) {
        startWatching(activeWc.value.path);
      }
      const ignoresChanged = JSON.stringify(next.globalIgnores || []) !== prevIgnores;
      if (activeWc.value && activeTab.value === "changes" && (ignoresChanged || next.defaultViewMode !== prevViewMode)) {
        await refreshStatus();
      } else if (selectedFilePath.value && activeTab.value === "changes" && next.diffIgnoreWhitespace !== prevIgnoreWs) {
        await loadDiff(selectedFilePath.value);
      }
    } catch (e) {
      config.value = { ...config.value, settings: prevSettings };
      applySettingsSideEffects(prevSettings);
      statusViewMode.value = prevViewMode || "flat";
      handleError(e);
    }
  }

  function refreshAppearance() {
    applySettingsSideEffects(config.value.settings);
  }

  async function setStatusViewMode(mode: "flat" | "tree") {
    statusViewMode.value = mode;
    try {
      localStorage.setItem("whimbrel.statusViewMode", mode);
    } catch {
      // ignore storage errors
    }
    if (config.value.settings.defaultViewMode !== mode) {
      const next: AppSettings = { ...config.value.settings, defaultViewMode: mode };
      config.value = { ...config.value, settings: next };
      try {
        config.value = await api.updateSettings(next);
      } catch {
        // Keep local preference even if config file write fails
      }
    }
  }

  async function toggleTheme() {
    const isDark = document.documentElement.classList.contains("dark");
    const nextTheme = isDark ? "light" : "dark";
    await saveSettings({
      ...config.value.settings,
      theme: nextTheme,
    });
  }

  async function setLocale(locale: LocaleSetting) {
    const prevLocale = config.value.settings.locale;
    setAppLocale(locale);
    try {
      config.value = await api.updateSettings({
        ...config.value.settings,
        locale,
      });
    } catch (e) {
      setAppLocale(prevLocale);
      handleError(e);
    }
  }

  return {
    reapplyImportedConfig,
    saveSettings,
    refreshAppearance,
    setStatusViewMode,
    toggleTheme,
    setLocale,
  };
}
