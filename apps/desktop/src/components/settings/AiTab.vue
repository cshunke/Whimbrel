<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import AppSelect from "../AppSelect.vue";
import { ChevronDown, Eye, EyeOff } from "lucide-vue-next";
import { api } from "@/lib/tauri";
import { useSettingsForm } from "./useSettingsForm";
import type { AppSettings } from "@/types/svn";

const { store, t, settings, patchAi, patchPrompt } = useSettingsForm();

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

const aiPresets = [
  { label: "Magpie", endpoint: "http://127.0.0.1:3425/v1", model: "" },
  { label: "OpenAI", endpoint: "https://api.openai.com/v1", model: "" },
  { label: "DeepSeek", endpoint: "https://api.deepseek.com/v1", model: "" },
  { label: "Ollama", endpoint: "http://localhost:11434/v1", model: "" },
];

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

onMounted(() => {
  void store.refreshAiKeyState();
});
</script>

<template>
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
