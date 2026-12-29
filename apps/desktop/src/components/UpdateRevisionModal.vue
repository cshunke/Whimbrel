<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { ArrowDownToLine, Loader2, X } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import { parseUpdateRevision, type UpdateRevisionChoice } from "@/lib/updateRevision";
import GuideButton from "./GuideButton.vue";

const store = useWorkspaceStore();
const { t } = useI18n();

const choice = ref<UpdateRevisionChoice>("head");
const revisionInput = ref("");
const inputRef = ref<HTMLInputElement | null>(null);
const error = ref("");

watch(
  () => store.showUpdateRevisionModal,
  (open) => {
    if (!open) return;
    choice.value = "head";
    revisionInput.value = "";
    error.value = "";
  }
);

function selectChoice(next: UpdateRevisionChoice) {
  if (store.updateInProgress) return;
  choice.value = next;
  error.value = "";
  if (next === "revision") {
    nextTick(() => inputRef.value?.focus());
  }
}

const parsed = computed(() => parseUpdateRevision(choice.value, revisionInput.value));

function close() {
  store.closeUpdateRevisionDialog();
}

async function submit() {
  if (store.updateInProgress) return;
  if (!parsed.value.valid) {
    error.value = t("updateToRevisionInvalid");
    return;
  }
  error.value = "";
  const ok = await store.updateWcToRevision(parsed.value.revision);
  if (ok) store.closeUpdateRevisionDialog();
}
</script>

<template>
  <div
    v-if="store.showUpdateRevisionModal"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="close"
  >
    <div
      class="w-[460px] max-w-[92vw] rounded-xl border shadow-2xl overflow-hidden"
      style="background: var(--bg-surface); border-color: var(--border)"
    >
      <div
        class="px-4 py-3 border-b flex items-center justify-between"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <span class="text-sm font-semibold">{{ t("updateToRevisionTitle") }}</span>
        <div class="flex items-center gap-1.5">
          <GuideButton
            :question="t('guideQuestionOperation', { name: t('updateToRevisionTitle') })"
            :context="{ dialog: 'update-revision', control: 'op-update-to-revision' }"
          />
          <button
            class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-40 disabled:cursor-default"
            :disabled="store.updateInProgress"
            @click="close"
          >
            <X class="w-4 h-4" />
          </button>
        </div>
      </div>

      <div class="p-4 space-y-3 text-xs">
        <div
          class="grid grid-cols-2 p-0.5 rounded-lg border text-xs font-medium"
          style="background: var(--bg-subtle); border-color: var(--border-subtle)"
        >
          <button
            class="py-1.5 rounded-md disabled:opacity-50"
            :disabled="store.updateInProgress"
            :style="choice === 'head' ? 'background: var(--bg-surface)' : 'color: var(--text-muted)'"
            @click="selectChoice('head')"
          >
            {{ t("updateToRevisionHead") }}
          </button>
          <button
            class="py-1.5 rounded-md disabled:opacity-50"
            :disabled="store.updateInProgress"
            :style="
              choice === 'revision' ? 'background: var(--bg-surface)' : 'color: var(--text-muted)'
            "
            @click="selectChoice('revision')"
          >
            {{ t("updateToRevisionSpecific") }}
          </button>
        </div>

        <div v-if="choice === 'revision'" class="space-y-1">
          <label class="text-xs font-medium" style="color: var(--text-secondary)">
            {{ t("updateToRevisionLabel") }}
          </label>
          <input
            ref="inputRef"
            v-model="revisionInput"
            type="text"
            inputmode="numeric"
            :placeholder="t('updateToRevisionPlaceholder')"
            :disabled="store.updateInProgress"
            class="w-full px-2.5 py-1.5 rounded-md border text-xs font-mono-code outline-none disabled:opacity-60"
            style="background: var(--bg-window); border-color: var(--border)"
            @keydown.enter="submit"
            @input="error = ''"
          />
        </div>

        <div style="color: var(--text-secondary)">{{ t("updateToRevisionHint") }}</div>
        <div v-if="error" class="text-danger" role="alert">{{ error }}</div>
      </div>

      <div
        class="px-4 py-2.5 border-t flex justify-end gap-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <button
          class="px-3 py-1.5 rounded-md text-xs font-medium border disabled:opacity-50"
          style="border-color: var(--border)"
          :disabled="store.updateInProgress"
          @click="close"
        >
          {{ t("cancel") }}
        </button>
        <button
          class="px-3.5 py-1.5 rounded-md text-xs font-medium text-white flex items-center gap-1.5 disabled:opacity-60"
          style="background: var(--accent)"
          :disabled="store.updateInProgress"
          @click="submit"
        >
          <Loader2 v-if="store.updateInProgress" class="w-3.5 h-3.5 animate-spin" />
          <ArrowDownToLine v-else class="w-3.5 h-3.5" />
          {{ store.updateInProgress ? t("taskUpdate") : t("update") }}
        </button>
      </div>
    </div>
  </div>
</template>
