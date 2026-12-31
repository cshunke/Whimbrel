<script setup lang="ts">
import { computed } from "vue";
import { modifierSymbols } from "@/lib/platform";
import { useI18n } from "@/lib/i18n";

const { t } = useI18n();

const shortcuts = computed(() => {
  const { mod, shift } = modifierSymbols();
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
</script>

<template>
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
