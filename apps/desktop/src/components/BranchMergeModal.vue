<script setup lang="ts">
import { ref, watch } from "vue";
import { X } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import { api } from "@/lib/tauri";

const store = useWorkspaceStore();
const { t } = useI18n();
const mode = ref<"switch" | "merge" | "branch">("switch");

const targetUrl = ref("");
const revisionRange = ref("");
const branchDestUrl = ref("");
const branchMessage = ref("");
const outputPreview = ref("");
const running = ref(false);

watch(
  () => store.showBranchModal,
  (open) => {
    if (open && store.activeWc) {
      targetUrl.value = "";
      branchDestUrl.value = `${store.activeWc.repoRoot}/branches/`;
      outputPreview.value = "";
      if (store.branchPreset) {
        if (store.branchPreset.mode) mode.value = store.branchPreset.mode;
        if (store.branchPreset.targetUrl) targetUrl.value = store.branchPreset.targetUrl;
        store.branchPreset = null;
      }
    }
  }
);

function confirmRun() {
  const modeLabel =
    mode.value === "switch"
      ? t("modeSwitchLabel")
      : mode.value === "merge"
        ? t("modeMergeLabel")
        : t("modeBranchLabel");
  const desc =
    mode.value === "switch"
      ? t("branchConfirmSwitchDesc")
      : mode.value === "merge"
        ? t("branchConfirmMergeDesc")
        : t("branchConfirmBranchDesc");
  store.askConfirm({
    title: t("branchConfirmTitle", { mode: modeLabel }),
    description: desc,
    confirmLabel: t("confirmRun"),
    danger: true,
    onConfirm: () => runAction(false),
  });
}

async function runAction(dryRun = false) {
  const wc = store.activeWc;
  if (!wc) return;
  running.value = true;
  outputPreview.value = "";
  try {
    if (mode.value === "switch") {
      outputPreview.value = await api.svnSwitch(wc.path, targetUrl.value.trim(), wc.repoRoot, wc.username);
      await store.refreshStatus();
      store.notify("success", t("switchedWc"));
      store.showBranchModal = false;
    } else if (mode.value === "merge") {
      const taskId = `merge-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      outputPreview.value = await api.svnMergeTask(
        taskId,
        wc.path,
        targetUrl.value.trim(),
        revisionRange.value.trim() || null,
        dryRun,
        wc.repoRoot,
        wc.username
      );
      if (!dryRun) {
        await store.refreshStatus();
        store.notify("success", t("mergeCompleted"));
        store.showBranchModal = false;
      }
    } else {
      outputPreview.value = await api.svnCopyBranch(
        wc.url,
        branchDestUrl.value.trim(),
        branchMessage.value.trim() || t("branchDefaultMsg"),
        wc.repoRoot,
        wc.username
      );
      store.notify("success", t("branchCreated"));
      store.showBranchModal = false;
    }
  } catch (e: unknown) {
    const msg = typeof e === "object" && e && "message" in e ? String((e as { message: string }).message) : String(e);
    outputPreview.value = t("errorPrefix", { message: msg });
    store.handleError(e, wc.repoRoot, () => runAction(dryRun));
  } finally {
    running.value = false;
    await store.refreshTranscript();
  }
}
</script>

<template>
  <div
    v-if="store.showBranchModal"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="store.showBranchModal = false"
  >
    <div
      class="w-[560px] max-w-[92vw] rounded-xl border shadow-2xl overflow-hidden"
      style="background: var(--bg-surface); border-color: var(--border)"
    >
      <div
        class="px-4 py-3 border-b flex items-center justify-between"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <span class="text-sm font-semibold">{{ t("branchModalTitle") }}</span>
        <button class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10" @click="store.showBranchModal = false">
          <X class="w-4 h-4" />
        </button>
      </div>

      <div class="p-4 space-y-3">
        <div
          class="grid grid-cols-3 p-0.5 rounded-lg border text-xs font-medium"
          style="background: var(--bg-subtle); border-color: var(--border-subtle)"
        >
          <button
            class="py-1.5 rounded-md"
            :style="mode === 'switch' ? 'background: var(--bg-surface)' : 'color: var(--text-muted)'"
            @click="mode = 'switch'"
          >
            {{ t("modeSwitch") }}
          </button>
          <button
            class="py-1.5 rounded-md"
            :style="mode === 'merge' ? 'background: var(--bg-surface)' : 'color: var(--text-muted)'"
            @click="mode = 'merge'"
          >
            {{ t("modeMerge") }}
          </button>
          <button
            class="py-1.5 rounded-md"
            :style="mode === 'branch' ? 'background: var(--bg-surface)' : 'color: var(--text-muted)'"
            @click="mode = 'branch'"
          >
            {{ t("modeBranchTag") }}
          </button>
        </div>

        <template v-if="mode === 'switch'">
          <div class="space-y-1">
            <label class="text-xs font-medium" style="color: var(--text-secondary)">{{ t("targetBranchUrl") }}</label>
            <input
              v-model="targetUrl"
              type="text"
              class="w-full px-2.5 py-1.5 rounded-md border text-xs font-mono-code outline-none"
              style="background: var(--bg-window); border-color: var(--border)"
            />
          </div>
        </template>

        <template v-else-if="mode === 'merge'">
          <div class="space-y-1">
            <label class="text-xs font-medium" style="color: var(--text-secondary)">{{ t("sourceBranchUrl") }}</label>
            <input
              v-model="targetUrl"
              type="text"
              class="w-full px-2.5 py-1.5 rounded-md border text-xs font-mono-code outline-none"
              style="background: var(--bg-window); border-color: var(--border)"
            />
          </div>
          <div class="space-y-1">
            <label class="text-xs font-medium" style="color: var(--text-secondary)">
              {{ t("revRangeLabel") }}
            </label>
            <input
              v-model="revisionRange"
              type="text"
              :placeholder="t('revRangePlaceholder')"
              class="w-full px-2.5 py-1.5 rounded-md border text-xs font-mono-code outline-none"
              style="background: var(--bg-window); border-color: var(--border)"
            />
          </div>
        </template>

        <template v-else>
          <div class="space-y-1">
            <label class="text-xs font-medium" style="color: var(--text-secondary)">{{ t("newBranchUrl") }}</label>
            <input
              v-model="branchDestUrl"
              type="text"
              class="w-full px-2.5 py-1.5 rounded-md border text-xs font-mono-code outline-none"
              style="background: var(--bg-window); border-color: var(--border)"
            />
          </div>
          <div class="space-y-1">
            <label class="text-xs font-medium" style="color: var(--text-secondary)">{{ t("commitMessage") }}</label>
            <input
              v-model="branchMessage"
              type="text"
              :placeholder="t('branchMsgPlaceholder')"
              class="w-full px-2.5 py-1.5 rounded-md border text-xs outline-none"
              style="background: var(--bg-window); border-color: var(--border)"
            />
          </div>
        </template>

        <pre
          v-if="outputPreview"
          class="max-h-36 overflow-auto rounded-lg border p-2.5 text-[11px] font-mono-code whitespace-pre-wrap select-text"
          style="background: var(--bg-window); border-color: var(--border)"
        >{{ outputPreview }}</pre>
      </div>

      <div
        class="px-4 py-3 border-t flex items-center justify-end gap-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <button
          class="px-3 py-1.5 rounded-md text-xs font-medium border"
          style="border-color: var(--border)"
          @click="store.showBranchModal = false"
        >
          {{ t("close") }}
        </button>
        <button
          v-if="mode === 'merge'"
          class="px-3 py-1.5 rounded-md text-xs font-medium border"
          style="border-color: var(--border)"
          :disabled="running"
          @click="runAction(true)"
        >
          {{ t("dryRun") }}
        </button>
        <button
          class="px-3.5 py-1.5 rounded-md text-xs font-medium text-white disabled:opacity-40"
          style="background: var(--accent)"
          :disabled="running"
          @click="confirmRun"
        >
          {{ running ? t("running") : mode === "switch" ? t("modeSwitch") : mode === "merge" ? t("modeMerge") : t("create") }}
        </button>
      </div>
    </div>
  </div>
</template>
