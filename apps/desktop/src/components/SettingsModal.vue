<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  SlidersHorizontal,
  Columns2,
  GitBranch,
  Terminal,
  KeyRound,
  Sparkles,
  Keyboard,
  HardDrive,
  Info,
  RefreshCw,
  X,
  FolderOpen,
  Trash2,
  Download,
  Upload,
  Eye,
  EyeOff,
  ChevronDown,
} from "lucide-vue-next";
import { open, save } from "@tauri-apps/plugin-dialog";
import { useWorkspaceStore } from "@/stores/workspace";
import { useAppUpdateStore } from "@/stores/appUpdate";
import { useI18n } from "@/lib/i18n";
import { api } from "@/lib/tauri";
import { git } from "@/lib/git";
import AppSelect from "./AppSelect.vue";
import whimbrelLightIcon from "@/assets/whimbrel-light.png";
import whimbrelDarkIcon from "@/assets/whimbrel-dark.png";
import type { AccentColor, AppSettings, IconStyle, SettingsTab } from "@/types/svn";

const accentSwatches: { id: AccentColor; color: string }[] = [
  { id: "blue", color: "#2563eb" },
  { id: "amber", color: "#f59e0b" },
  { id: "emerald", color: "#10b981" },
  { id: "violet", color: "#8b5cf6" },
  { id: "rose", color: "#f43f5e" },
  { id: "slate", color: "#64748b" },
];

const store = useWorkspaceStore();
const appUpdateStore = useAppUpdateStore();
const { t } = useI18n();
const activeTab = ref<SettingsTab>("general");
const gitUserName = ref("");
const gitUserEmail = ref("");
const gitIdentitySaving = ref(false);
const gitIdentityLoaded = ref(false);

async function loadGitIdentity() {
  try {
    const cfg = await git.globalConfig();
    gitUserName.value = cfg.userName;
    gitUserEmail.value = cfg.userEmail;
    gitIdentityLoaded.value = true;
  } catch {
    // non-fatal
  }
}

async function saveGitIdentity() {
  gitIdentitySaving.value = true;
  try {
    const cfg = await git.setGlobalConfig(gitUserName.value, gitUserEmail.value);
    gitUserName.value = cfg.userName;
    gitUserEmail.value = cfg.userEmail;
    store.notify("success", t("gitIdentitySaved"));
  } catch (e) {
    store.handleError(e);
  } finally {
    gitIdentitySaving.value = false;
  }
}

watch(
  () => store.showSettingsModal,
  (isOpen) => {
    if (isOpen) {
      activeTab.value = store.settingsTab || "general";
      if (activeTab.value === "git") void loadGitIdentity();
      if (activeTab.value === "ai") void store.refreshAiKeyState();
      void appUpdateStore.loadCurrentVersion();
    }
  }
);
watch(activeTab, (tab) => {
  if (!store.showSettingsModal) return;
  if (tab === "git") void loadGitIdentity();
  if (tab === "ai") void store.refreshAiKeyState();
});
const aiKeyInput = ref("");
const showAiKey = ref(false);
const aiTestResult = ref<{ ok: boolean; text: string } | null>(null);
const aiTesting = ref(false);
const aiModels = ref<string[]>([]);
const aiModelsLoading = ref(false);
const aiModelsError = ref<string | null>(null);
const modelInput = ref(store.config.settings.ai.model || "");
const modelDropdownOpen = ref(false);

watch(
  () => store.config.settings.ai.model,
  (val) => {
    if (val !== undefined) modelInput.value = val;
  }
);

const filteredModels = computed(() => {
  const q = modelInput.value.trim().toLowerCase();
  if (!q) return aiModels.value;
  return aiModels.value.filter((m) => m.toLowerCase().includes(q));
});

function onModelEsc(event: KeyboardEvent) {
  if (!modelDropdownOpen.value) return;
  event.stopPropagation();
  modelDropdownOpen.value = false;
}

function openModelDropdown() {
  modelDropdownOpen.value = true;
  if (aiModels.value.length === 0 && !aiModelsLoading.value) {
    fetchAiModels();
  }
}

function selectModel(m: string) {
  modelInput.value = m;
  modelDropdownOpen.value = false;
  patchAi({ model: m });
}

function commitModelInput() {
  const val = modelInput.value.trim();
  if (val !== (settings.value.ai.model || "")) {
    patchAi({ model: val });
  }
}

async function fetchAiModels() {
  aiModelsLoading.value = true;
  aiModelsError.value = null;
  try {
    const list = await api.listAiModels();
    aiModels.value = list;
    if (list.length === 0) {
      aiModelsError.value = t("aiNoModels");
    }
  } catch (e: unknown) {
    const msg =
      typeof e === "object" && e && "message" in e
        ? String((e as { message: string }).message)
        : String(e);
    aiModelsError.value = msg;
  } finally {
    aiModelsLoading.value = false;
  }
}
const ignorePatternInput = ref("");

const DEFAULT_GLOBAL_IGNORES = [
  ".DS_Store",
  "*.swp",
  "*~",
  "*.pyc",
  "__pycache__",
  "node_modules",
  "target",
  "dist",
  "*.xcuserdata",
];

async function addGlobalIgnore() {
  const val = ignorePatternInput.value.trim();
  if (!val) return;
  const cur = settings.value.globalIgnores || [];
  if (!cur.includes(val)) {
    await patch({ globalIgnores: [...cur, val] });
  }
  ignorePatternInput.value = "";
}

async function removeGlobalIgnore(pattern: string) {
  const cur = settings.value.globalIgnores || [];
  await patch({ globalIgnores: cur.filter((p) => p !== pattern) });
}

async function resetGlobalIgnores() {
  await patch({ globalIgnores: [...DEFAULT_GLOBAL_IGNORES] });
}

const tabs = computed<{ id: SettingsTab; label: string }[]>(() => [
  { id: "general", label: t("settingsTabGeneral") },
  { id: "diff", label: t("settingsTabDiff") },
  { id: "git", label: t("settingsTabGit") },
  { id: "svn", label: t("settingsTabSvn") },
  { id: "ai", label: t("settingsTabAi") },
  { id: "accounts", label: t("settingsTabAccounts") },
  { id: "shortcuts", label: t("settingsTabShortcuts") },
  { id: "backup", label: t("settingsTabBackup") },
  { id: "about", label: t("settingsTabAbout") },
]);

const diffPresets = [
  { label: "VS Code", cmd: "code --diff" },
  { label: "Beyond Compare", cmd: "bcomp" },
  { label: "Kaleidoscope", cmd: "ksdiff" },
  { label: "FileMerge", cmd: "opendiff" },
];

const terminalPresets = [
  { label: "", cmd: "" },
  { label: "Ghostty", cmd: "open -na Ghostty --args --working-directory={path}" },
  { label: "Terminal", cmd: "open -a Terminal {path}" },
  { label: "iTerm2", cmd: "open -a iTerm {path}" },
  { label: "Warp", cmd: "open -a Warp {path}" },
  { label: "kitty", cmd: "kitty --directory {path}" },
];

const mergePresets = [
  { label: "VS Code", cmd: "code --wait --merge {remote} {local} {base} {merged}" },
  { label: "Beyond Compare", cmd: "bcomp {local} {remote} {base} {merged}" },
  { label: "Kaleidoscope", cmd: "ksdiff --merge --output {merged} {local} {base} {remote}" },
  { label: "FileMerge", cmd: "opendiff {local} {remote} -ancestor {base} -merge {merged}" },
];

const aiPresets = [
  { label: "Magpie", endpoint: "http://127.0.0.1:3425/v1", model: "" },
  { label: "OpenAI", endpoint: "https://api.openai.com/v1", model: "" },
  { label: "DeepSeek", endpoint: "https://api.deepseek.com/v1", model: "" },
  { label: "Ollama", endpoint: "http://localhost:11434/v1", model: "" },
];

const shortcuts = computed(() => {
  const isMac =
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
  const mod = isMac ? "⌘" : "Ctrl";
  const shift = isMac ? "⇧" : "Shift";
  return [
    { keys: `${mod} ,`, desc: t("shortcutSettings") },
    { keys: `${mod} ${shift} A`, desc: t("shortcutAssistant") },
    { keys: `${mod} R`, desc: t("shortcutRefresh") },
    { keys: `${mod} K`, desc: t("shortcutPalette") },
    { keys: `${mod} ${shift} K`, desc: t("shortcutCommit") },
    { keys: `${mod} U`, desc: t("shortcutUpdate") },
    { keys: "↑ / ↓", desc: t("shortcutNav") },
    { keys: "Space", desc: t("shortcutCheck") },
    { keys: `${mod} Enter`, desc: t("shortcutCommitSend") },
  ];
});

const settings = computed(() => store.config.settings);

async function patch(partial: Partial<AppSettings>) {
  await store.saveSettings({
    ...settings.value,
    ...partial,
  });
}

function patchPrompt(key: string, value: string) {
  patchAi({ [key]: value } as Partial<AppSettings["ai"]>);
}

async function patchAi(partial: Partial<AppSettings["ai"]>) {
  await patch({
    ai: {
      ...settings.value.ai,
      ...partial,
    },
  });
}

async function saveAiKey() {
  await store.saveAiKey(aiKeyInput.value);
  aiKeyInput.value = "";
}

async function testAi() {
  aiTesting.value = true;
  aiTestResult.value = null;
  try {
    const msg = await api.testAiConnection();
    aiTestResult.value = { ok: true, text: msg };
  } catch (e: unknown) {
    const msg =
      typeof e === "object" && e && "message" in e
        ? String((e as { message: string }).message)
        : String(e);
    aiTestResult.value = { ok: false, text: msg };
  } finally {
    aiTesting.value = false;
  }
}

async function pickSvnBinary() {
  const selected = await open({
    directory: false,
    multiple: false,
    title: t("svnBinaryLabel"),
  });
  if (typeof selected === "string" && selected) {
    await patch({ svnBinary: selected });
  }
}

async function pickGitBinary() {
  const selected = await open({
    directory: false,
    multiple: false,
    title: t("gitBinaryLabel"),
  });
  if (typeof selected === "string" && selected) {
    await patch({ gitBinary: selected });
  }
}

async function exportCfg() {
  try {
    const dest = await save({
      title: t("exportConfig"),
      defaultPath: "whimbrel-config.json",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (typeof dest === "string" && dest) {
      await api.exportWorkspaceConfig(dest);
      store.notify("success", t("configExported"));
    }
  } catch (e) {
    store.handleError(e);
  }
}

async function importCfg() {
  try {
    const src = await open({
      title: t("importConfig"),
      multiple: false,
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (typeof src === "string" && src) {
      store.askConfirm({
        title: t("importConfig"),
        description: t("importConfirmDesc"),
        confirmLabel: t("importConfig"),
        onConfirm: async () => {
          try {
            store.config = await api.importWorkspaceConfig(src);
            await store.reapplyImportedConfig();
            store.notify("success", t("configImported"));
          } catch (e) {
            store.handleError(e);
          }
        },
      });
    }
  } catch (e) {
    store.handleError(e);
  }
}

function confirmDeleteAuth(params: {
  repoKey: string;
  username: string;
  workingCopyId?: string | null;
  repoId?: string | null;
}) {
  store.askConfirm({
    title: t("confirmClearCredsTitle"),
    description: t("confirmClearCredsDesc", { username: params.username }),
    confirmLabel: t("clearCredentials"),
    danger: true,
    onConfirm: () => store.deleteAuth(params),
  });
}

function editAccount(params: {
  repoKey: string;
  workingCopyId?: string | null;
  repoId?: string | null;
}) {
  store.authPrompt = {
    vcs: "svn",
    ...params,
    message: t("authModalHint"),
  };
}
</script>

<template>
  <div
    v-if="store.showSettingsModal"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="store.showSettingsModal = false"
  >
    <div
      class="w-[740px] h-[540px] max-w-[94vw] max-h-[88vh] rounded-xl border shadow-2xl overflow-hidden flex flex-col"
      style="background: var(--bg-surface); border-color: var(--border)"
      data-guide-dialog="settings"
    >
      <!-- Header -->
      <div
        class="h-12 shrink-0 px-4 border-b flex items-center justify-between"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <span class="text-[15px] font-semibold">{{ t("settingsTitle") }}</span>
        <button
          class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
          @click="store.showSettingsModal = false"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <!-- Body -->
      <div class="flex-1 flex min-h-0 overflow-hidden">
        <nav
          class="w-48 shrink-0 border-r p-2.5 space-y-1 overflow-y-auto"
          style="background: var(--bg-sidebar); border-color: var(--border)"
        >
          <button
            v-for="tab in tabs"
            :key="tab.id"
            class="w-full px-3 py-2 rounded-lg text-[13px] font-medium flex items-center gap-2.5 transition-colors"
            :style="
              activeTab === tab.id
                ? 'background: var(--bg-selected); color: var(--accent)'
                : 'color: var(--text-secondary)'
            "
            @click="activeTab = tab.id"
          >
            <SlidersHorizontal v-if="tab.id === 'general'" class="w-4 h-4" />
            <Columns2 v-else-if="tab.id === 'diff'" class="w-4 h-4" />
            <GitBranch v-else-if="tab.id === 'git'" class="w-4 h-4" />
            <Terminal v-else-if="tab.id === 'svn'" class="w-4 h-4" />
            <Sparkles v-else-if="tab.id === 'ai'" class="w-4 h-4" />
            <KeyRound v-else-if="tab.id === 'accounts'" class="w-4 h-4" />
            <Keyboard v-else-if="tab.id === 'shortcuts'" class="w-4 h-4" />
            <HardDrive v-else-if="tab.id === 'backup'" class="w-4 h-4" />
            <Info v-else class="w-4 h-4" />
            <span>{{ tab.label }}</span>
          </button>
        </nav>

        <div class="flex-1 overflow-y-auto p-6 space-y-5">
          <!-- General Tab -->
          <template v-if="activeTab === 'general'">
            <div class="setting-row">
              <div class="setting-label">{{ t("languageLabel") }}</div>
              <AppSelect
                :model-value="settings.locale"
                :options="[
                  { value: 'system', label: t('langSystem') },
                  { value: 'zh-CN', label: t('langZh') },
                  { value: 'en-US', label: t('langEn') },
                ]"
                @update:model-value="patch({ locale: $event as AppSettings['locale'] })"
              />
            </div>

            <div class="setting-row">
              <div class="setting-label">{{ t("themeLabel") }}</div>
              <div
                class="flex p-0.5 rounded-lg border text-[13px]"
                style="background: var(--bg-subtle); border-color: var(--border-subtle)"
              >
                <button
                  v-for="opt in (['system', 'light', 'dark'] as const)"
                  :key="opt"
                  class="px-3 py-1 rounded-md font-medium"
                  :style="
                    settings.theme === opt
                      ? 'background: var(--bg-surface); color: var(--text-primary)'
                      : 'color: var(--text-muted)'
                  "
                  @click="patch({ theme: opt })"
                >
                  {{
                    opt === "system"
                      ? t("themeSystem")
                      : opt === "light"
                        ? t("themeLight")
                        : t("themeDark")
                  }}
                </button>
              </div>
            </div>

            <div class="setting-row">
              <div class="setting-label">{{ t("accentColorLabel") }}</div>
              <div class="flex items-center gap-2">
                <button
                  v-for="sw in accentSwatches"
                  :key="sw.id"
                  class="w-6 h-6 rounded-full transition-transform hover:scale-110 flex items-center justify-center"
                  :style="{
                    background: sw.color,
                    boxShadow:
                      (settings.accentColor || 'blue') === sw.id
                        ? '0 0 0 2px var(--bg-surface), 0 0 0 4px ' + sw.color
                        : 'none',
                  }"
                  :title="sw.id"
                  @click="patch({ accentColor: sw.id })"
                />
              </div>
            </div>

            <div class="setting-row">
              <div class="setting-label">{{ t("iconStyleLabel") }}</div>
              <div class="flex items-center gap-2">
                <button
                  v-for="opt in (['auto', 'light', 'dark'] as IconStyle[])"
                  :key="opt"
                  class="px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors"
                  :style="
                    (settings.iconStyle || 'auto') === opt
                      ? 'border-color: var(--accent); background: var(--bg-selected); color: var(--accent)'
                      : 'border-color: var(--border); color: var(--text-secondary)'
                  "
                  @click="patch({ iconStyle: opt })"
                >
                  <img
                    v-if="opt === 'light'"
                    :src="whimbrelLightIcon"
                    alt="Light"
                    class="w-5 h-5"
                  />
                  <img
                    v-else-if="opt === 'dark'"
                    :src="whimbrelDarkIcon"
                    alt="Dark"
                    class="w-5 h-5"
                  />
                  <span>
                    {{
                      opt === "auto"
                        ? t("iconStyleAuto")
                        : opt === "light"
                          ? t("iconStyleLight")
                          : t("iconStyleDark")
                    }}
                  </span>
                </button>
              </div>
            </div>

            <div class="setting-row">
              <div class="setting-label">{{ t("uiDensityLabel") }}</div>
              <AppSelect
                :model-value="settings.uiFontSize || 14"
                :options="[
                  { value: 13, label: t('uiDensityCompact') },
                  { value: 14, label: t('uiDensityStandard') },
                  { value: 15, label: t('uiDensityLarge') },
                ]"
                @update:model-value="patch({ uiFontSize: Number($event) })"
              />
            </div>

            <div class="setting-row">
              <div class="setting-label">{{ t("defaultViewLabel") }}</div>
              <AppSelect
                :model-value="settings.defaultViewMode"
                :options="[
                  { value: 'flat', label: t('flatList') },
                  { value: 'tree', label: t('dirTree') },
                ]"
                @update:model-value="patch({ defaultViewMode: $event as 'flat' | 'tree' })"
              />
            </div>

            <div class="setting-row">
              <div class="pr-4">
                <div class="setting-label">{{ t("autoWatchLabel") }}</div>
                <div class="setting-desc">{{ t("autoWatchDesc") }}</div>
              </div>
              <input
                type="checkbox"
                class="w-4 h-4 shrink-0"
                style="accent-color: var(--accent)"
                :checked="settings.autoWatch"
                @change="patch({ autoWatch: ($event.target as HTMLInputElement).checked })"
              />
            </div>

            <div class="setting-row">
              <div class="pr-4">
                <div class="setting-label">{{ t("autoTranscriptLabel") }}</div>
                <div class="setting-desc">{{ t("autoTranscriptDesc") }}</div>
              </div>
              <input
                type="checkbox"
                class="w-4 h-4 shrink-0"
                style="accent-color: var(--accent)"
                :checked="settings.autoOpenTranscriptOnError"
                @change="
                  patch({ autoOpenTranscriptOnError: ($event.target as HTMLInputElement).checked })
                "
              />
            </div>
          </template>

          <!-- Diff & Tools Tab -->
          <template v-else-if="activeTab === 'diff'">
            <div class="setting-row">
              <div class="setting-label">{{ t("defaultDiffModeLabel") }}</div>
              <AppSelect
                :model-value="settings.defaultDiffMode"
                :options="[
                  { value: 'split', label: t('split') },
                  { value: 'unified', label: t('unified') },
                ]"
                @update:model-value="patch({ defaultDiffMode: $event as 'split' | 'unified' })"
              />
            </div>

            <div class="setting-row">
              <div class="setting-label">{{ t("fontSizeLabel") }}</div>
              <div class="flex items-center gap-2.5">
                <input
                  type="range"
                  min="10"
                  max="18"
                  step="1"
                  :value="settings.fontSize"
                  class="w-28"
                  @input="patch({ fontSize: Number(($event.target as HTMLInputElement).value) })"
                />
                <span class="text-[13px] font-mono-code tabular-nums w-10 text-right">
                  {{ settings.fontSize }}px
                </span>
              </div>
            </div>

            <div class="setting-row">
              <div class="setting-label">{{ t("codeLineHeightLabel") }}</div>
              <AppSelect
                :model-value="settings.codeLineHeight || 1.55"
                :mono="true"
                :options="[
                  { value: 1.35, label: '1.35' },
                  { value: 1.55, label: '1.55' },
                  { value: 1.75, label: '1.75' },
                ]"
                @update:model-value="patch({ codeLineHeight: Number($event) })"
              />
            </div>

            <div class="setting-row">
              <div class="pr-4">
                <div class="setting-label">{{ t("ignoreWhitespaceLabel") }}</div>
                <div class="setting-desc">{{ t("ignoreWhitespaceDesc") }}</div>
              </div>
              <input
                type="checkbox"
                class="w-4 h-4 shrink-0"
                style="accent-color: var(--accent)"
                :checked="settings.diffIgnoreWhitespace"
                @change="patch({ diffIgnoreWhitespace: ($event.target as HTMLInputElement).checked })"
              />
            </div>

            <div class="space-y-2 pt-1">
              <div>
                <div class="setting-label">{{ t("externalDiffLabel") }}</div>
                <div class="setting-desc">{{ t("externalDiffDesc") }}</div>
              </div>
              <input
                :value="settings.externalDiffTool || ''"
                type="text"
                :placeholder="t('externalDiffPlaceholder')"
                class="w-full px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
                style="background: var(--bg-window); border-color: var(--border)"
                @change="
                  patch({
                    externalDiffTool: ($event.target as HTMLInputElement).value.trim() || null,
                  })
                "
              />
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="preset in diffPresets"
                  :key="preset.cmd"
                  class="px-2.5 py-1 rounded-md border text-xs hover:bg-black/5 dark:hover:bg-white/5"
                  style="border-color: var(--border); color: var(--text-secondary)"
                  @click="patch({ externalDiffTool: preset.cmd })"
                >
                  {{ preset.cmd ? preset.label : t("presetAutoDetect") }}
                </button>
              </div>
            </div>

            <div class="pt-3 border-t space-y-2" style="border-color: var(--border)">
              <div>
                <div class="setting-label">{{ t("externalMergeLabel") }}</div>
                <div class="setting-desc">{{ t("externalMergeDesc") }}</div>
              </div>
              <input
                :value="settings.externalMergeTool || ''"
                type="text"
                :placeholder="t('externalMergePlaceholder')"
                class="w-full px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
                style="background: var(--bg-window); border-color: var(--border)"
                @change="
                  patch({
                    externalMergeTool: ($event.target as HTMLInputElement).value.trim() || null,
                  })
                "
              />
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="preset in mergePresets"
                  :key="preset.cmd"
                  class="px-2.5 py-1 rounded-md border text-xs hover:bg-black/5 dark:hover:bg-white/5"
                  style="border-color: var(--border); color: var(--text-secondary)"
                  @click="patch({ externalMergeTool: preset.cmd })"
                >
                  {{ preset.cmd ? preset.label : t("presetAutoDetect") }}
                </button>
              </div>
            </div>

            <div class="pt-3 border-t space-y-2" style="border-color: var(--border)">
              <div>
                <div class="setting-label">{{ t("terminalLabel") }}</div>
                <div class="setting-desc">{{ t("terminalDesc") }}</div>
              </div>
              <input
                :value="settings.terminalApp || ''"
                type="text"
                :placeholder="t('terminalPlaceholder')"
                class="w-full px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
                style="background: var(--bg-window); border-color: var(--border)"
                @change="
                  patch({
                    terminalApp: ($event.target as HTMLInputElement).value.trim() || null,
                  })
                "
              />
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="preset in terminalPresets"
                  :key="preset.cmd || 'auto'"
                  class="px-2.5 py-1 rounded-md border text-xs hover:bg-black/5 dark:hover:bg-white/5"
                  style="border-color: var(--border); color: var(--text-secondary)"
                  @click="patch({ terminalApp: preset.cmd || null })"
                >
                  {{ preset.cmd ? preset.label : t("presetAutoDetect") }}
                </button>
              </div>
            </div>

            <div class="pt-3 border-t space-y-2" style="border-color: var(--border)">
              <div>
                <div class="setting-label">{{ t("editorLabel") }}</div>
                <div class="setting-desc">{{ t("editorDesc") }}</div>
              </div>
              <input
                :value="settings.editorCommand || ''"
                type="text"
                :placeholder="t('editorPlaceholder')"
                class="w-full px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
                style="background: var(--bg-window); border-color: var(--border)"
                @change="
                  patch({
                    editorCommand: ($event.target as HTMLInputElement).value.trim() || null,
                  })
                "
              />
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="ed in ['code -g {file}:{line}:{col}', 'cursor -g {file}:{line}:{col}', 'zed {file}:{line}', 'subl {file}:{line}']"
                  :key="ed"
                  class="px-2.5 py-1 rounded-md border text-xs hover:bg-black/5 dark:hover:bg-white/5"
                  style="border-color: var(--border); color: var(--text-secondary)"
                  @click="patch({ editorCommand: ed })"
                >
                  {{ ed.split(' ')[0] }}
                </button>
              </div>
            </div>
          </template>

          <!-- Git Tab -->
          <template v-else-if="activeTab === 'git'">
            <div class="space-y-2">
              <div>
                <div class="setting-label">{{ t("gitBinaryLabel") }}</div>
                <div class="setting-desc font-mono-code">
                  {{ t("gitBinaryDesc", { path: store.gitBinaryPath || "git" }) }}
                  <span v-if="store.gitVersion" class="ml-1.5 opacity-80">({{ store.gitVersion }})</span>
                </div>
              </div>
              <div class="flex gap-2">
                <input
                  :value="settings.gitBinary || ''"
                  type="text"
                  :placeholder="t('gitBinaryPlaceholder')"
                  class="flex-1 px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
                  style="background: var(--bg-window); border-color: var(--border)"
                  @change="
                    patch({ gitBinary: ($event.target as HTMLInputElement).value.trim() || null })
                  "
                />
                <button
                  class="px-3 py-1.5 rounded-md border text-[13px] flex items-center gap-1.5"
                  style="border-color: var(--border)"
                  @click="pickGitBinary"
                >
                  <FolderOpen class="w-4 h-4" /> {{ t("browse") }}
                </button>
              </div>
            </div>

            <div class="setting-row">
              <div class="pr-4">
                <div class="setting-label">{{ t("gitPullModeLabel") }}</div>
                <div class="setting-desc">{{ t("gitPullModeDesc") }}</div>
              </div>
              <AppSelect
                :model-value="settings.gitPullMode || 'ff-only'"
                :options="[
                  { value: 'ff-only', label: t('gitPullFfOnly') },
                  { value: 'merge', label: t('gitPullMerge') },
                  { value: 'rebase', label: t('gitPullRebase') },
                ]"
                @update:model-value="patch({ gitPullMode: $event as AppSettings['gitPullMode'] })"
              />
            </div>

            <div class="setting-row">
              <div class="pr-4">
                <div class="setting-label">{{ t("gitAutoPruneLabel") }}</div>
                <div class="setting-desc">{{ t("gitAutoPruneDesc") }}</div>
              </div>
              <input
                type="checkbox"
                class="w-4 h-4 shrink-0"
                style="accent-color: var(--accent)"
                :checked="Boolean(settings.gitAutoPrune)"
                @change="patch({ gitAutoPrune: ($event.target as HTMLInputElement).checked })"
              />
            </div>

            <div class="setting-row" data-guide-control="control-git-signing-settings">
              <div class="pr-4">
                <div class="setting-label">{{ t("gitSigningLabel") }}</div>
                <div class="setting-desc">{{ t("gitSigningDesc") }}</div>
              </div>
              <input
                type="checkbox"
                class="w-4 h-4 shrink-0"
                style="accent-color: var(--accent)"
                :checked="Boolean(settings.gitSignCommits)"
                @change="patch({ gitSignCommits: ($event.target as HTMLInputElement).checked })"
              />
            </div>
            <template v-if="settings.gitSignCommits">
              <div class="setting-row">
                <div class="pr-4">
                  <div class="setting-label">{{ t("gitSigningFormatLabel") }}</div>
                </div>
                <AppSelect
                  :model-value="settings.gitSigningFormat || 'gpg'"
                  :options="[
                    { value: 'gpg', label: t('gitSigningFormatGpg') },
                    { value: 'ssh', label: t('gitSigningFormatSsh') },
                  ]"
                  @update:model-value="patch({ gitSigningFormat: $event as AppSettings['gitSigningFormat'] })"
                />
              </div>
              <div class="setting-row">
                <div class="pr-4">
                  <div class="setting-label">{{ t("gitSigningKeyLabel") }}</div>
                </div>
                <input
                  type="text"
                  class="w-64 px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
                  style="background: var(--bg-window); border-color: var(--border)"
                  :value="settings.gitSigningKey || ''"
                  :placeholder="t('gitSigningKeyPlaceholder')"
                  @input="patch({ gitSigningKey: ($event.target as HTMLInputElement).value.trim() || null })"
                />
              </div>
            </template>

            <!-- Global Git Identity (~/.gitconfig) -->
            <div class="pt-3 border-t space-y-3" style="border-color: var(--border)">
              <div>
                <div class="setting-label">{{ t("gitIdentityTitle") }}</div>
                <div class="setting-desc">{{ t("gitIdentityDesc") }}</div>
              </div>
              <div class="grid grid-cols-2 gap-3">
                <label class="space-y-1">
                  <span class="text-xs font-medium" style="color: var(--text-secondary)">
                    {{ t("gitUserNameLabel") }}
                  </span>
                  <input
                    v-model="gitUserName"
                    type="text"
                    :placeholder="t('gitUserNamePlaceholder')"
                    class="w-full px-3 py-1.5 rounded-md border text-[13px] outline-none"
                    style="background: var(--bg-window); border-color: var(--border)"
                    @keydown.enter="saveGitIdentity"
                  />
                </label>
                <label class="space-y-1">
                  <span class="text-xs font-medium" style="color: var(--text-secondary)">
                    {{ t("gitUserEmailLabel") }}
                  </span>
                  <input
                    v-model="gitUserEmail"
                    type="email"
                    :placeholder="t('gitUserEmailPlaceholder')"
                    class="w-full px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
                    style="background: var(--bg-window); border-color: var(--border)"
                    @keydown.enter="saveGitIdentity"
                  />
                </label>
              </div>
              <div class="flex justify-end">
                <button
                  class="px-3.5 py-1.5 rounded-md text-xs font-medium text-white disabled:opacity-45"
                  style="background: var(--accent)"
                  :disabled="gitIdentitySaving || !gitIdentityLoaded"
                  @click="saveGitIdentity"
                >
                  {{ t("save") }}
                </button>
              </div>
            </div>
          </template>

          <!-- Subversion Tab -->
          <template v-else-if="activeTab === 'svn'">
            <div class="space-y-2">
              <div>
                <div class="setting-label">{{ t("svnBinaryLabel") }}</div>
                <div class="setting-desc font-mono-code">
                  {{ t("svnBinaryDesc", { path: store.svnBinaryPath || "svn" }) }}
                </div>
              </div>
              <div class="flex gap-2">
                <input
                  :value="settings.svnBinary || ''"
                  type="text"
                  :placeholder="t('svnBinaryPlaceholder')"
                  class="flex-1 px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
                  style="background: var(--bg-window); border-color: var(--border)"
                  @change="
                    patch({ svnBinary: ($event.target as HTMLInputElement).value.trim() || null })
                  "
                />
                <button
                  class="px-3 py-1.5 rounded-md border text-[13px] flex items-center gap-1.5"
                  style="border-color: var(--border)"
                  @click="pickSvnBinary"
                >
                  <FolderOpen class="w-4 h-4" /> {{ t("browse") }}
                </button>
              </div>
            </div>

            <div class="setting-row">
              <div class="setting-label">{{ t("logLimitLabel") }}</div>
              <AppSelect
                :model-value="settings.defaultLogLimit"
                :mono="true"
                :options="[
                  { value: 50, label: '50' },
                  { value: 100, label: '100' },
                  { value: 200, label: '200' },
                  { value: 500, label: '500' },
                ]"
                @update:model-value="patch({ defaultLogLimit: Number($event) })"
              />
            </div>

            <div class="space-y-1.5">
              <div class="setting-label">{{ t("httpProxyLabel") }}</div>
              <input
                :value="settings.httpProxy || ''"
                type="text"
                :placeholder="t('httpProxyPlaceholder')"
                class="w-full px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
                style="background: var(--bg-window); border-color: var(--border)"
                @change="
                  patch({ httpProxy: ($event.target as HTMLInputElement).value.trim() || null })
                "
              />
            </div>

            <div class="setting-row">
              <div class="pr-4">
                <div class="setting-label">{{ t("trustCertLabel") }}</div>
                <div class="setting-desc">{{ t("trustCertDesc") }}</div>
              </div>
              <input
                type="checkbox"
                class="w-4 h-4 shrink-0"
                style="accent-color: var(--accent)"
                :checked="settings.trustServerCert"
                @change="patch({ trustServerCert: ($event.target as HTMLInputElement).checked })"
              />
            </div>

            <!-- Global Ignores (Cornerstone-style) -->
            <div class="pt-3 border-t space-y-2.5" style="border-color: var(--border)">
              <div class="flex items-center justify-between gap-2">
                <div>
                  <div class="setting-label">{{ t("globalIgnoresLabel") }}</div>
                  <div class="setting-desc">{{ t("globalIgnoresDesc") }}</div>
                </div>
                <button
                  class="px-2.5 py-1 rounded-md border text-xs shrink-0 hover:bg-black/5 dark:hover:bg-white/5"
                  style="border-color: var(--border); color: var(--text-secondary)"
                  @click="resetGlobalIgnores"
                >
                  {{ t("resetDefaults") }}
                </button>
              </div>

              <div class="flex gap-2">
                <input
                  v-model="ignorePatternInput"
                  type="text"
                  :placeholder="t('globalIgnoresPlaceholder')"
                  class="flex-1 px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
                  style="background: var(--bg-window); border-color: var(--border)"
                  @keydown.enter="addGlobalIgnore"
                />
                <button
                  class="px-3 py-1.5 rounded-md text-xs font-medium text-white shrink-0"
                  style="background: var(--accent)"
                  @click="addGlobalIgnore"
                >
                  {{ t("add") }}
                </button>
              </div>

              <div class="flex flex-wrap gap-1.5">
                <span
                  v-for="pat in settings.globalIgnores || []"
                  :key="pat"
                  class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-xs font-mono-code"
                  style="background: var(--bg-window); border-color: var(--border)"
                >
                  <span>{{ pat }}</span>
                  <button
                    class="opacity-60 hover:opacity-100 hover:text-danger"
                    @click="removeGlobalIgnore(pat)"
                  >
                    <X class="w-3 h-3" />
                  </button>
                </span>
              </div>
            </div>
          </template>

          <!-- AI Assistant Tab -->
          <template v-else-if="activeTab === 'ai'">
            <div class="space-y-2" data-guide-control="view-settings-ai">
              <div>
                <div class="setting-label">{{ t("aiEndpointLabel") }}</div>
                <div class="setting-desc">{{ t("aiEndpointDesc") }}</div>
              </div>
              <input
                :value="settings.ai.endpoint"
                type="text"
                class="w-full px-3 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
                style="background: var(--bg-window); border-color: var(--border)"
                @change="patchAi({ endpoint: ($event.target as HTMLInputElement).value.trim() })"
              />
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="p in aiPresets"
                  :key="p.label"
                  class="px-2.5 py-1 rounded-md border text-xs hover:bg-black/5 dark:hover:bg-white/5"
                  style="border-color: var(--border); color: var(--text-secondary)"
                  @click="patchAi({ endpoint: p.endpoint, model: p.model })"
                >
                  {{ p.label }}
                </button>
              </div>
            </div>

            <div class="space-y-1.5">
              <div class="flex items-center justify-between">
                <div class="setting-label">{{ t("aiModelLabel") }}</div>
                <button
                  class="text-xs flex items-center gap-1 font-medium hover:underline disabled:opacity-40"
                  style="color: var(--accent)"
                  :disabled="aiModelsLoading"
                  @click="fetchAiModels"
                >
                  {{ aiModelsLoading ? t("aiFetchingModels") : t("aiFetchModels") }}
                </button>
              </div>
              <div class="relative">
                <input
                  v-model="modelInput"
                  type="text"
                  :placeholder="t('aiModelFilterPlaceholder')"
                  class="w-full pl-3 pr-8 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
                  style="background: var(--bg-window); border-color: var(--border)"
                  @focus="openModelDropdown"
                  @input="modelDropdownOpen = true"
                  @change="commitModelInput"
                  @keydown.enter="modelDropdownOpen = false; commitModelInput()"
                  @keydown.esc="onModelEsc"
                />
                <button
                  type="button"
                  class="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                  @click="modelDropdownOpen ? (modelDropdownOpen = false) : openModelDropdown()"
                >
                  <ChevronDown class="w-4 h-4" style="color: var(--text-muted)" />
                </button>

                <!-- Click outside backdrop -->
                <div
                  v-if="modelDropdownOpen"
                  class="fixed inset-0 z-40"
                  @click="modelDropdownOpen = false; commitModelInput()"
                />

                <!-- Filterable model dropdown -->
                <div
                  v-if="modelDropdownOpen"
                  class="absolute left-0 right-0 mt-1 z-50 max-h-56 overflow-y-auto rounded-lg border shadow-xl py-1"
                  style="background: var(--bg-surface); border-color: var(--border)"
                >
                  <div
                    v-if="aiModelsLoading"
                    class="px-3 py-2 text-xs"
                    style="color: var(--text-muted)"
                  >
                    {{ t("aiFetchingModels") }}
                  </div>
                  <div
                    v-else-if="filteredModels.length === 0"
                    class="px-3 py-2 text-xs"
                    style="color: var(--text-muted)"
                  >
                    {{ aiModels.length === 0 ? t("aiNoModels") : t("noMatchingModels") }}
                  </div>
                  <button
                    v-for="m in filteredModels"
                    :key="m"
                    type="button"
                    class="w-full text-left px-3 py-1.5 text-[12.5px] font-mono-code flex items-center justify-between gap-2"
                    :style="
                      settings.ai.model === m
                        ? 'background: var(--bg-selected); color: var(--accent)'
                        : ''
                    "
                    @click="selectModel(m)"
                  >
                    <span class="truncate">{{ m }}</span>
                    <span v-if="settings.ai.model === m" class="text-xs">✓</span>
                  </button>
                </div>
              </div>
              <div v-if="aiModelsError" class="text-xs text-danger">{{ aiModelsError }}</div>
            </div>

            <div class="space-y-1.5">
              <div class="setting-label">{{ t("aiApiKeyLabel") }}</div>
              <div class="setting-desc">
                {{ store.hasAiKey ? t("aiApiKeySaved") : t("aiApiKeyUnset") }}
              </div>
              <div class="flex gap-2">
                <div class="relative flex-1">
                  <input
                    v-model="aiKeyInput"
                    :type="showAiKey ? 'text' : 'password'"
                    :placeholder="t('aiKeyPlaceholder')"
                    class="w-full pl-3 pr-9 py-1.5 rounded-md border text-[13px] font-mono-code outline-none"
                    style="background: var(--bg-window); border-color: var(--border)"
                  />
                  <button
                    type="button"
                    class="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                    :title="showAiKey ? t('hidePassword') : t('showPassword')"
                    @click="showAiKey = !showAiKey"
                  >
                    <EyeOff v-if="showAiKey" class="w-4 h-4" style="color: var(--text-muted)" />
                    <Eye v-else class="w-4 h-4" style="color: var(--text-muted)" />
                  </button>
                </div>
                <button
                  class="px-3.5 py-1.5 rounded-md text-[13px] font-medium text-white"
                  style="background: var(--accent)"
                  @click="saveAiKey"
                >
                  {{ t("saveKey") }}
                </button>
              </div>
            </div>

            <div class="setting-row">
              <div class="setting-label">{{ t("aiLangLabel") }}</div>
              <AppSelect
                :model-value="settings.ai.language"
                :options="[
                  { value: 'auto', label: t('aiLangAuto') },
                  { value: 'zh-CN', label: t('langZh') },
                  { value: 'en-US', label: t('langEn') },
                ]"
                @update:model-value="patchAi({ language: $event as AppSettings['ai']['language'] })"
              />
            </div>

            <div class="pt-3 border-t space-y-2.5" style="border-color: var(--border)">
              <div>
                <div class="setting-label">{{ t("aiPromptsTitle") }}</div>
                <div class="setting-desc">{{ t("aiPromptsDesc") }}</div>
              </div>
              <div v-for="pr in [
                { key: 'promptCommit', label: t('aiPromptCommit'), val: settings.ai.promptCommit || '', example: 'You are a senior engineer writing a commit message. {lang} Return only the message.' },
                { key: 'promptReview', label: t('aiPromptReview'), val: settings.ai.promptReview || '', example: 'Review this pending SVN diff. {lang} List concrete bugs and risks as bullets.' },
                { key: 'promptSummary', label: t('aiPromptSummary'), val: settings.ai.promptSummary || '', example: 'Summarize these SVN revisions concisely. {lang} 2-4 bullets.' },
                { key: 'promptConflict', label: t('aiPromptConflict'), val: settings.ai.promptConflict || '', example: 'Help resolve this SVN merge conflict. {lang} Explain both sides and propose merged code.' },
              ]" :key="pr.key" class="space-y-1">
                <div class="text-xs font-medium" style="color: var(--text-secondary)">{{ pr.label }}</div>
                <textarea
                  :value="pr.val"
                  rows="2"
                  :placeholder="pr.example"
                  class="w-full px-2.5 py-1.5 rounded-md border text-xs font-mono-code outline-none resize-y"
                  style="background: var(--bg-window); border-color: var(--border)"
                  @change="patchPrompt(pr.key, ($event.target as HTMLTextAreaElement).value)"
                />
              </div>
            </div>

            <div class="pt-1 flex items-center gap-3">
              <button
                class="px-3.5 py-1.5 rounded-md border text-[13px] font-medium hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-40"
                style="border-color: var(--border)"
                :disabled="aiTesting"
                @click="testAi"
              >
                {{ aiTesting ? t("aiTesting") : t("aiTestBtn") }}
              </button>
              <span
                v-if="aiTestResult"
                class="text-xs truncate"
                :class="aiTestResult.ok ? 'text-success' : 'text-danger'"
              >
                {{ aiTestResult.text }}
              </span>
            </div>
          </template>

          <!-- Accounts & Keychain Tab -->
          <template v-else-if="activeTab === 'accounts'">
            <div class="setting-desc">{{ t("accountsDesc") }}</div>

            <div
              v-if="
                store.svnCopies.length === 0 && store.config.repositories.length === 0
              "
              class="py-8 text-center text-[13px]"
              style="color: var(--text-muted)"
            >
              {{ t("noAccountsYet") }}
            </div>

            <div v-else class="space-y-2.5">
              <div
                v-for="wc in store.svnCopies"
                :key="wc.id"
                class="p-3 rounded-lg border flex items-center justify-between gap-3"
                style="background: var(--bg-window); border-color: var(--border)"
              >
                <div class="min-w-0">
                  <div class="text-[13.5px] font-medium truncate">{{ wc.name }}</div>
                  <div class="text-xs font-mono-code truncate" style="color: var(--text-muted)">
                    {{ wc.repoRoot }}
                  </div>
                  <div class="text-xs mt-0.5" style="color: var(--text-secondary)">
                    {{ wc.username ? `@${wc.username}` : t("accountUnset") }}
                  </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button
                    class="px-2.5 py-1 rounded-md border text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5"
                    style="border-color: var(--border)"
                    @click="editAccount({ repoKey: wc.repoRoot, workingCopyId: wc.id })"
                  >
                    {{ t("editCredentials") }}
                  </button>
                  <button
                    v-if="wc.username"
                    class="p-1.5 rounded-md hover:bg-danger/15"
                    :title="t('clearCredentials')"
                    @click="
                      confirmDeleteAuth({
                        repoKey: wc.repoRoot,
                        username: wc.username!,
                        workingCopyId: wc.id,
                      })
                    "
                  >
                    <Trash2 class="w-4 h-4 text-danger" />
                  </button>
                </div>
              </div>

              <div
                v-for="repo in store.config.repositories"
                :key="repo.id"
                class="p-3 rounded-lg border flex items-center justify-between gap-3"
                style="background: var(--bg-window); border-color: var(--border)"
              >
                <div class="min-w-0">
                  <div class="text-[13.5px] font-medium truncate">{{ repo.name }}</div>
                  <div class="text-xs font-mono-code truncate" style="color: var(--text-muted)">
                    {{ repo.url }}
                  </div>
                  <div class="text-xs mt-0.5" style="color: var(--text-secondary)">
                    {{ repo.username ? `@${repo.username}` : t("accountUnset") }}
                  </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button
                    class="px-2.5 py-1 rounded-md border text-xs font-medium hover:bg-black/5 dark:hover:bg-white/5"
                    style="border-color: var(--border)"
                    @click="editAccount({ repoKey: repo.url, repoId: repo.id })"
                  >
                    {{ t("editCredentials") }}
                  </button>
                  <button
                    v-if="repo.username"
                    class="p-1.5 rounded-md hover:bg-danger/15"
                    :title="t('clearCredentials')"
                    @click="
                      confirmDeleteAuth({
                        repoKey: repo.url,
                        username: repo.username!,
                        repoId: repo.id,
                      })
                    "
                  >
                    <Trash2 class="w-4 h-4 text-danger" />
                  </button>
                </div>
              </div>
            </div>
          </template>

          <!-- Shortcuts Tab -->
          <template v-else-if="activeTab === 'shortcuts'">
            <div class="divide-y rounded-lg border overflow-hidden" style="border-color: var(--border)">
              <div
                v-for="sc in shortcuts"
                :key="sc.keys"
                class="px-3.5 py-2.5 flex items-center justify-between text-[13px]"
                style="background: var(--bg-window); border-color: var(--border-subtle)"
              >
                <span>{{ sc.desc }}</span>
                <kbd
                  class="px-2 py-0.5 rounded border font-mono-code text-xs"
                  style="background: var(--bg-surface); border-color: var(--border); color: var(--text-secondary)"
                >
                  {{ sc.keys }}
                </kbd>
              </div>
            </div>
          </template>

          <!-- Backup Tab -->
          <template v-else-if="activeTab === 'backup'">
            <div class="space-y-3">
              <div>
                <div class="setting-label">{{ t("configTransferTitle") }}</div>
                <div class="setting-desc">{{ t("configTransferDesc") }}</div>
              </div>
              <div class="flex gap-2">
                <button
                  class="px-3.5 py-1.5 rounded-md border text-[13px] font-medium flex items-center gap-1.5 hover:bg-black/5 dark:hover:bg-white/5"
                  style="border-color: var(--border)"
                  @click="exportCfg"
                >
                  <Download class="w-4 h-4" /> {{ t("exportConfig") }}
                </button>
                <button
                  class="px-3.5 py-1.5 rounded-md border text-[13px] font-medium flex items-center gap-1.5 hover:bg-black/5 dark:hover:bg-white/5"
                  style="border-color: var(--border)"
                  @click="importCfg"
                >
                  <Upload class="w-4 h-4" /> {{ t("importConfig") }}
                </button>
              </div>
            </div>
          </template>

          <!-- About Tab -->
          <template v-else>
            <div class="space-y-2.5">
              <div class="setting-label">{{ t("aboutTitle") }}</div>
              <div class="text-[13px]" style="color: var(--text-secondary)">
                {{ t("aboutVersion", { version: appUpdateStore.currentVersion || "—" }) }} · Git {{ store.gitVersion || "—" }} · SVN {{ store.svnVersion || "—" }}
              </div>
            </div>

            <div class="pt-4 border-t space-y-3" style="border-color: var(--border)">
              <div class="setting-label">{{ t("appUpdateSectionTitle") }}</div>
              <div class="flex items-center gap-3 flex-wrap">
                <button
                  class="px-3.5 py-1.5 rounded-md border text-[13px] font-medium flex items-center gap-1.5 hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-50"
                  style="border-color: var(--border)"
                  :disabled="appUpdateStore.busy"
                  @click="appUpdateStore.checkForUpdates()"
                >
                  <RefreshCw class="w-4 h-4" :class="{ 'animate-spin': appUpdateStore.status === 'checking' }" />
                  {{ t("appUpdateCheck") }}
                </button>
                <span
                  v-if="appUpdateStore.statusText"
                  class="text-[13px]"
                  :class="
                    appUpdateStore.statusTone === 'error'
                      ? 'text-danger'
                      : appUpdateStore.statusTone === 'success'
                        ? 'text-success'
                        : ''
                  "
                  :style="appUpdateStore.statusTone === 'neutral' ? 'color: var(--text-secondary)' : undefined"
                >
                  {{ appUpdateStore.statusText }}
                </span>
                <button
                  v-if="appUpdateStore.status === 'ready'"
                  class="px-3.5 py-1.5 rounded-md text-[13px] font-medium text-white"
                  style="background: var(--accent)"
                  @click="appUpdateStore.restartNow()"
                >
                  {{ t("appUpdateRestartNow") }}
                </button>
                <button
                  v-if="appUpdateStore.status === 'install-failed' || appUpdateStore.status === 'relaunch-failed'"
                  class="px-3.5 py-1.5 rounded-md text-[13px] font-medium text-white"
                  style="background: var(--accent)"
                  @click="appUpdateStore.retryInstall()"
                >
                  {{ t("appUpdateRetry") }}
                </button>
              </div>
            </div>

            <div v-if="store.configPath" class="pt-4 border-t space-y-1.5" style="border-color: var(--border)">
              <div class="setting-desc">{{ t("configPathLabel") }}</div>
              <div class="flex items-center gap-2">
                <code
                  class="flex-1 px-2.5 py-1.5 rounded border text-xs font-mono-code truncate"
                  style="background: var(--bg-window); border-color: var(--border)"
                >
                  {{ store.configPath }}
                </code>
                <button
                  class="px-3 py-1.5 rounded-md border text-xs font-medium shrink-0 hover:bg-black/5 dark:hover:bg-white/5"
                  style="border-color: var(--border)"
                  @click="api.revealInFinder(store.configPath)"
                >
                  {{ t("openConfigDir") }}
                </button>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.setting-label {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--text-primary);
}
.setting-desc {
  font-size: 12px;
  color: var(--text-muted);
  margin-top: 2px;
  line-height: 1.45;
}
.setting-select {
  height: 30px;
  padding: 0 10px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--bg-window);
  color: var(--text-primary);
  font-size: 13px;
  outline: none;
}
</style>
