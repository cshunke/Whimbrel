<script setup lang="ts">
import { useSettingsForm } from "./useSettingsForm";
import AppSelect from "../AppSelect.vue";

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

const { t, settings, patch } = useSettingsForm();
</script>

<template>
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
