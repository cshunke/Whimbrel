<script setup lang="ts">
import { computed } from "vue";
import { AlertCircle, CheckCircle2, DownloadCloud, Loader2 } from "lucide-vue-next";
import { useAppUpdateStore } from "@/stores/appUpdate";
import { useI18n } from "@/lib/i18n";

const store = useAppUpdateStore();
const { t } = useI18n();

const isWindows = typeof navigator !== "undefined" && /Win/.test(navigator.userAgent);

const ready = computed(() => store.status === "ready");
const failed = computed(
  () => store.status === "install-failed" || store.status === "relaunch-failed"
);
const installing = computed(() => store.status === "installing");
const inProgress = computed(
  () => store.status === "downloading" || store.status === "installing"
);
const notes = computed(() => store.releaseNotes.trim());
const percentText = computed(() =>
  store.hasContentLength ? store.progressPercent + "%" : ""
);
const indeterminate = computed(
  () => store.status === "downloading" && !store.hasContentLength
);
const progressWidth = computed(() =>
  store.hasContentLength ? store.progressPercent + "%" : "100%"
);
</script>

<template>
  <div
    v-if="store.modalOpen"
    class="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="store.closeModal()"
  >
    <div
      class="w-[460px] max-w-[92vw] rounded-xl border shadow-2xl overflow-hidden"
      style="background: var(--bg-surface); border-color: var(--border)"
    >
      <div class="p-5 space-y-4">
        <div class="flex items-start gap-3.5">
          <div
            class="w-9 h-9 rounded-full shrink-0 flex items-center justify-center"
            :class="
              ready
                ? 'bg-success/15 text-success'
                : failed
                  ? 'bg-danger/15 text-danger'
                  : ''
            "
            :style="
              !ready && !failed
                ? 'background: var(--bg-subtle); color: var(--accent)'
                : undefined
            "
          >
            <CheckCircle2 v-if="ready" class="w-5 h-5" />
            <AlertCircle v-else-if="failed" class="w-5 h-5" />
            <DownloadCloud v-else class="w-5 h-5" />
          </div>
          <div class="min-w-0 flex-1 space-y-1.5">
            <div class="text-sm font-semibold leading-snug">
              {{ t("appUpdateModalTitle") }}
            </div>
            <p class="text-xs leading-relaxed" style="color: var(--text-secondary)">
              {{ t("appUpdateAvailable", { version: store.availableVersion }) }}
            </p>
          </div>
        </div>

        <div v-if="notes" class="space-y-1.5">
          <div class="text-[11px] font-medium uppercase tracking-wide" style="color: var(--text-muted)">
            {{ t("appUpdateNotes") }}
          </div>
          <div
            class="max-h-36 overflow-y-auto rounded-lg border p-3 text-xs leading-relaxed whitespace-pre-wrap"
            style="background: var(--bg-subtle); border-color: var(--border-subtle); color: var(--text-secondary)"
          >
            {{ notes }}
          </div>
        </div>

        <div v-if="inProgress" class="space-y-2">
          <div class="flex items-center justify-between text-xs" style="color: var(--text-secondary)">
            <span class="flex items-center gap-1.5">
              <Loader2 class="w-3.5 h-3.5 animate-spin" style="color: var(--accent)" />
              {{ installing ? t("appUpdateInstalling") : t("appUpdateDownloading") }}
            </span>
            <span v-if="percentText">{{ percentText }}</span>
          </div>
          <div class="h-1.5 rounded-full overflow-hidden" style="background: var(--bg-subtle)">
            <div
              class="h-full transition-all"
              :class="{ 'animate-pulse opacity-60': indeterminate }"
              :style="{ width: progressWidth, background: 'var(--accent)' }"
            />
          </div>
        </div>

        <p v-if="ready" class="text-xs leading-relaxed" style="color: var(--text-secondary)">
          {{ t("appUpdateReady") }}
        </p>

        <p v-if="failed" class="text-xs leading-relaxed text-danger">
          {{
            store.status === "relaunch-failed"
              ? t("appUpdateRelaunchFailed")
              : t("appUpdateInstallFailed")
          }}
          {{ store.errorMessage }}
        </p>
      </div>

      <div
        v-if="ready || failed"
        class="px-4 py-3 border-t flex items-center justify-end gap-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <template v-if="ready">
          <button
            v-if="!isWindows"
            class="px-3 py-1.5 rounded-md text-xs font-medium border"
            style="border-color: var(--border)"
            @click="store.closeModal()"
          >
            {{ t("appUpdateRestartLater") }}
          </button>
          <button
            class="px-3.5 py-1.5 rounded-md text-xs font-medium text-white"
            style="background: var(--accent)"
            @click="store.restartNow()"
          >
            {{ t("appUpdateRestartNow") }}
          </button>
        </template>
        <template v-else>
          <button
            class="px-3 py-1.5 rounded-md text-xs font-medium border"
            style="border-color: var(--border)"
            @click="store.closeModal()"
          >
            {{ t("close") }}
          </button>
          <button
            class="px-3.5 py-1.5 rounded-md text-xs font-medium text-white"
            style="background: var(--accent)"
            @click="store.retryInstall()"
          >
            {{ t("appUpdateRetry") }}
          </button>
        </template>
      </div>
    </div>
  </div>
</template>
