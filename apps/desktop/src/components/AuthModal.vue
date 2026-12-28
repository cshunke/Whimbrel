<script setup lang="ts">
import { ref, watch } from "vue";
import { KeyRound, X, Eye, EyeOff } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";

const store = useWorkspaceStore();
const { t } = useI18n();
const username = ref("");
const password = ref("");
const showPassword = ref(false);

watch(
  () => store.authPrompt,
  (prompt) => {
    if (prompt) {
      const wc = prompt.workingCopyId
        ? store.config.workingCopies.find((w) => w.id === prompt.workingCopyId)
        : store.config.workingCopies.find(
            (w) => w.repoRoot === prompt.repoKey || w.url === prompt.repoKey
          );
      const repo = prompt.repoId
        ? store.config.repositories.find((r) => r.id === prompt.repoId)
        : store.config.repositories.find((r) => r.url === prompt.repoKey);
      username.value = wc?.username || repo?.username || "";
      password.value = "";
    }
  }
);

async function submit() {
  if (!username.value.trim()) return;
  await store.saveAuth(username.value.trim(), password.value);
}
</script>

<template>
  <div
    v-if="store.authPrompt"
    class="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="store.authPrompt = null"
  >
    <div
      class="w-[420px] max-w-[92vw] rounded-xl border shadow-2xl overflow-hidden"
      style="background: var(--bg-surface); border-color: var(--border)"
    >
      <div
        class="px-4 py-3 border-b flex items-center justify-between"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <span class="text-sm font-semibold flex items-center gap-1.5">
          <KeyRound class="w-4 h-4" style="color: var(--accent)" />
          {{ t("authModalTitle") }}
        </span>
        <button class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10" @click="store.authPrompt = null">
          <X class="w-4 h-4" />
        </button>
      </div>

      <div class="p-4 space-y-3">
        <div class="text-[11px] font-mono-code break-all" style="color: var(--text-muted)">
          {{ store.authPrompt.repoKey }}
        </div>
        <div v-if="store.authPrompt.message" class="text-xs" style="color: var(--text-secondary)">
          {{ store.authPrompt.message }}
        </div>

        <div class="space-y-1">
          <label class="text-xs font-medium" style="color: var(--text-secondary)">{{ t("username") }}</label>
          <input
            v-model="username"
              autofocus
            type="text"
            class="w-full px-2.5 py-1.5 rounded-md border text-xs outline-none"
            style="background: var(--bg-window); border-color: var(--border)"
          />
        </div>

        <div class="space-y-1">
          <label class="text-xs font-medium" style="color: var(--text-secondary)">{{ t("password") }}</label>
          <div class="relative">
            <input
              v-model="password"
              :type="showPassword ? 'text' : 'password'"
              class="w-full pl-2.5 pr-8 py-1.5 rounded-md border text-xs outline-none"
              style="background: var(--bg-window); border-color: var(--border)"
              @keydown.enter="submit"
            />
            <button
              type="button"
              class="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
              @click="showPassword = !showPassword"
            >
              <EyeOff v-if="showPassword" class="w-3.5 h-3.5" style="color: var(--text-muted)" />
              <Eye v-else class="w-3.5 h-3.5" style="color: var(--text-muted)" />
            </button>
          </div>
        </div>
      </div>

      <div
        class="px-4 py-3 border-t flex items-center justify-end gap-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <button
          class="px-3 py-1.5 rounded-md text-xs font-medium border"
          style="border-color: var(--border)"
          @click="store.authPrompt = null"
        >
          {{ t("cancel") }}
        </button>
        <button
          class="px-3.5 py-1.5 rounded-md text-xs font-medium text-white"
          style="background: var(--accent)"
          @click="submit"
        >
          {{ t("saveToKeychain") }}
        </button>
      </div>
    </div>
  </div>
</template>
