<script setup lang="ts">
import { useSettingsForm } from "./useSettingsForm";
import AppSelect from "../AppSelect.vue";
import whimbrelLightIcon from "@/assets/whimbrel-light.png";
import whimbrelDarkIcon from "@/assets/whimbrel-dark.png";
import type { AccentColor, AppSettings, IconStyle } from "@/types/svn";

const accentSwatches: { id: AccentColor; color: string }[] = [
  { id: "blue", color: "#2563eb" },
  { id: "amber", color: "#f59e0b" },
  { id: "emerald", color: "#10b981" },
  { id: "violet", color: "#8b5cf6" },
  { id: "rose", color: "#f43f5e" },
  { id: "slate", color: "#64748b" },
];

const { store, t, settings, patch } = useSettingsForm();
</script>

<template>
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
