<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { KeyRound, X, Eye, EyeOff } from "lucide-vue-next";
import { api } from "@/lib/tauri";
import { git, type GitAuthProviderInfo } from "@/lib/git";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";

const store = useWorkspaceStore();
const { t } = useI18n();
const username = ref("");
const password = ref("");
const showPassword = ref(false);

const providerInfo = ref<GitAuthProviderInfo | null>(null);
const oauthBusy = ref(false);
const oauthCode = ref<string | null>(null);
const oauthError = ref<string | null>(null);
let oauthSession = 0;
let activeHostKey: string | null = null;

const providerName = computed(() => {
  switch (providerInfo.value?.provider) {
    case "github":
      return "GitHub";
    case "gitlab":
      return "GitLab";
    case "gitee":
      return "Gitee";
    default:
      return "";
  }
});

function cancelOAuth() {
  oauthSession++;
  oauthBusy.value = false;
  oauthCode.value = null;
  oauthError.value = null;
  if (activeHostKey) {
    const host = activeHostKey;
    activeHostKey = null;
    void git.oauthCancel(host).catch(() => {});
  }
}

watch(
  () => store.authPrompt,
  (prompt) => {
    cancelOAuth();
    providerInfo.value = null;
    if (!prompt) return;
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
    if (prompt.vcs === "git") {
      const hostKey = prompt.repoKey;
      void git
        .authProvider(hostKey)
        .then((info) => {
          if (store.authPrompt?.vcs === "git" && store.authPrompt.repoKey === hostKey) {
            providerInfo.value = info;
          }
        })
        .catch(() => {
          providerInfo.value = null;
        });
    }
  }
);

onBeforeUnmount(cancelOAuth);

async function submit() {
  if (!username.value.trim()) return;
  await store.saveAuth(username.value.trim(), password.value);
}

async function openTokenPage() {
  const url = providerInfo.value?.tokenUrl;
  if (!url) return;
  oauthError.value = null;
  try {
    await api.openExternalUrl(url);
  } catch {
    oauthError.value = t("gitOpenLinkFailed");
  }
}

async function signIn() {
  const prompt = store.authPrompt;
  if (!prompt || prompt.vcs !== "git" || oauthBusy.value) return;
  const session = ++oauthSession;
  const hostKey = prompt.repoKey;
  activeHostKey = hostKey;
  oauthBusy.value = true;
  oauthError.value = null;
  oauthCode.value = null;
  try {
    const start = await git.oauthStart(hostKey);
    if (session !== oauthSession) return;
    oauthCode.value = start.userCode;
    try {
      await api.openExternalUrl(start.verificationUri);
    } catch {
      if (session === oauthSession) {
        oauthError.value = t("gitOpenLinkFailed");
        oauthBusy.value = false;
        void git.oauthCancel(hostKey).catch(() => {});
      }
      return;
    }
    const deadline = Date.now() + Math.max(1, start.expiresInSeconds) * 1000;
    let intervalMs = Math.max(1, start.intervalSeconds) * 1000;
    while (session === oauthSession && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
      if (session !== oauthSession) return;
      const result = await git.oauthPoll(hostKey);
      if (session !== oauthSession) return;
      if (result.status === "authorized" && result.username) {
        oauthBusy.value = false;
        oauthCode.value = null;
        await store.finishGitAuth(result.username);
        return;
      }
      if (result.status === "slow_down") {
        intervalMs += 5000;
        continue;
      }
      if (result.status === "expired") {
        oauthCode.value = null;
        oauthError.value = t("gitOAuthExpired");
        break;
      }
      if (result.status === "denied") {
        oauthCode.value = null;
        oauthError.value = t("gitOAuthDenied");
        break;
      }
    }
    if (session === oauthSession && Date.now() >= deadline) {
      oauthCode.value = null;
      oauthError.value = t("gitOAuthExpired");
      void git.oauthCancel(hostKey).catch(() => {});
    }
  } catch {
    if (session === oauthSession) {
      oauthCode.value = null;
      oauthError.value = t("gitOAuthFailed");
      void git.oauthCancel(hostKey).catch(() => {});
    }
  } finally {
    if (session === oauthSession) {
      oauthBusy.value = false;
      activeHostKey = null;
    }
  }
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
        <div
          v-if="store.authPrompt.vcs === 'git'"
          class="text-xs leading-relaxed"
          style="color: var(--text-secondary)"
        >
          {{ t("gitAuthLoginHint") }}
        </div>

        <div v-if="store.authPrompt.vcs === 'git'" class="space-y-2">
          <button
            v-if="providerInfo?.oauthAvailable"
            type="button"
            :disabled="oauthBusy"
            class="w-full px-3 py-1.5 rounded-md text-xs font-medium border flex items-center justify-center gap-1.5 disabled:opacity-60"
            style="border-color: var(--border); background: var(--bg-window)"
            @click="signIn"
          >
            {{ oauthBusy ? t("gitSigningIn") : t("gitSignInWith", { provider: providerName }) }}
          </button>
          <div v-if="oauthCode" class="text-xs leading-relaxed" style="color: var(--text-secondary)">
            {{ t("gitDeviceCodeHint") }}
            <span class="font-mono-code font-semibold select-all" style="color: var(--text-primary)">{{ oauthCode }}</span>
          </div>
          <div v-else-if="oauthBusy" class="text-xs" style="color: var(--text-secondary)">
            {{ t("gitBrowserWaiting") }}
          </div>
          <button
            v-if="providerInfo?.tokenUrl"
            type="button"
            class="text-xs underline text-left"
            style="color: var(--accent)"
            @click="openTokenPage"
          >
            {{ t("gitCreateTokenLink", { provider: providerName }) }}
          </button>
          <div v-if="oauthError" class="text-xs" style="color: var(--danger)">{{ oauthError }}</div>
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
