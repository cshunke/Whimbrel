<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { X, FolderOpen, ChevronDown, ChevronRight, Loader2 } from "lucide-vue-next";
import { open } from "@tauri-apps/plugin-dialog";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import AppSelect from "./AppSelect.vue";

const store = useWorkspaceStore();
const { t } = useI18n();
const mode = ref<"local" | "checkout" | "clone" | "repo">("local");
const restricted = ref<"wc" | "repo" | null>(null);

const localPath = ref("");
const checkoutUrl = ref("");
const cloneUrl = ref("");
const detailsOpen = ref(false);
const cloning = computed(() => store.gitCloning || Boolean(store.busyAction));
const checkoutDest = ref("");
const repoName = ref("");
const repoUrl = ref("");
const username = ref("");
const groupName = ref("");
const groupSelect = ref("");
const newGroupName = ref("");
const NEW_GROUP = "__new__";

const availableGroups = computed(() =>
  mode.value === "repo" ? store.config.repoGroups || [] : store.config.wcGroups || []
);

watch(
  () => store.showAddModal,
  (isOpen) => {
    if (isOpen) {
      restricted.value =
        store.addModalPreset.mode === "repo"
          ? "repo"
          : store.addModalPreset.mode
            ? "wc"
            : null;
      mode.value = store.addModalPreset.mode ?? "local";
      detailsOpen.value = false;
      store.resetCloneProgress();
      groupName.value = store.addModalPreset.group || "";
      const preset = store.addModalPreset.group || "";
      if (preset && !availableGroups.value.includes(preset)) {
        groupSelect.value = NEW_GROUP;
        newGroupName.value = preset;
      } else {
        groupSelect.value = preset;
        newGroupName.value = "";
      }
    }
  }
);

watch(mode, () => {
  if (groupSelect.value !== NEW_GROUP && !availableGroups.value.includes(groupSelect.value)) {
    groupSelect.value = "";
  }
});
watch(
  () => store.gitCloneProgress.active,
  (active) => {
    if (active) detailsOpen.value = false;
  }
);

async function cancelOrClose() {
  if (mode.value === "clone" && store.gitCloning) {
    await store.cancelGitClone();
    return;
  }
  if (!cloning.value) store.showAddModal = false;
}

function resolvedGroup(): string | undefined {
  if (groupSelect.value === NEW_GROUP) return newGroupName.value.trim() || undefined;
  return groupSelect.value || undefined;
}

async function pickFolder(target: "local" | "checkout") {
  const selected = await open({ directory: true, multiple: false, title: t("selectFolder") });
  if (typeof selected === "string" && selected) {
    if (target === "local") localPath.value = selected;
    else checkoutDest.value = selected;
  }
}

const canSubmit = computed(() => {
  if (cloning.value || store.busyAction) return false;
  if (mode.value === "clone") return !!cloneUrl.value.trim() && !!checkoutDest.value.trim();
  if (mode.value === "local") return localPath.value.trim().length > 0;
  if (mode.value === "checkout") {
    return checkoutUrl.value.trim().length > 0 && checkoutDest.value.trim().length > 0;
  }
  return repoUrl.value.trim().length > 0;
});

async function submit() {
  if (!canSubmit.value) return;
  const grp = resolvedGroup();
  if (mode.value === "local") {
    const ok = await store.addWorkingCopy(
      localPath.value.trim(),
      username.value.trim() || undefined,
      grp
    );
    if (!ok) return;
    localPath.value = "";
    groupName.value = "";
  } else if (mode.value === "clone") {
    if (await store.addWorkingCopy(checkoutDest.value.trim(), undefined, grp, cloneUrl.value.trim())) {
      cloneUrl.value = "";
      checkoutDest.value = "";
    }
  } else if (mode.value === "checkout") {
    const ok = await store.checkoutRepo(
      checkoutUrl.value.trim(),
      checkoutDest.value.trim(),
      username.value.trim() || undefined,
      grp
    );
    if (!ok) return;
    checkoutUrl.value = "";
    checkoutDest.value = "";
    groupName.value = "";
  } else {
    const name =
      repoName.value.trim() ||
      repoUrl.value.trim().split("/").filter(Boolean).pop() ||
      "Repository";
    const ok = await store.addRepository(
      name,
      repoUrl.value.trim(),
      username.value.trim() || undefined,
      grp
    );
    if (!ok) return;
    repoName.value = "";
    repoUrl.value = "";
    groupName.value = "";
  }
}
</script>

<template>
  <div
    v-if="store.showAddModal"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="!cloning && !store.busyAction && (store.showAddModal = false)"
  >
    <div
      class="w-[500px] max-w-[92vw] rounded-xl border shadow-2xl overflow-hidden"
      style="background: var(--bg-surface); border-color: var(--border)"
    >
      <div
        class="px-4 py-3 border-b flex items-center justify-between"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <span class="text-sm font-semibold">
          {{
            restricted === "repo"
              ? t("addRepoTitle")
              : restricted === "wc"
                ? t("addWcTitle")
                : t("addModalTitle")
          }}
        </span>
        <button
          :disabled="cloning && !(mode === 'clone' && store.gitCloning && !store.gitCloneCancelling)"
          :aria-label="t('cancel')"
          class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-40"
          @click="cancelOrClose"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <fieldset class="p-4 space-y-4" :disabled="cloning">
        <div
          v-if="restricted !== 'repo'"
          class="grid p-0.5 rounded-lg border text-xs font-medium"
          :class="restricted === 'wc' ? 'grid-cols-3' : 'grid-cols-4'"
          style="background: var(--bg-subtle); border-color: var(--border-subtle)"
        >
          <button
            class="py-1.5 rounded-md"
            :style="mode === 'local' ? 'background: var(--bg-surface)' : 'color: var(--text-muted)'"
            :aria-pressed="mode === 'local'"
            @click="mode = 'local'"
          >
            {{ t("tabLocalFolder") }}
          </button>
          <button
            class="py-1.5 rounded-md"
            :style="mode === 'clone' ? 'background: var(--bg-surface)' : 'color: var(--text-muted)'"
            :aria-pressed="mode === 'clone'"
            @click="mode = 'clone'"
          >
            {{ t("gitClone") }}
          </button>
          <button
            class="py-1.5 rounded-md"
            :style="mode === 'checkout' ? 'background: var(--bg-surface)' : 'color: var(--text-muted)'"
            :aria-pressed="mode === 'checkout'"
            @click="mode = 'checkout'"
          >
            {{ t("tabCheckoutUrl") }}
          </button>
          <button
            v-if="restricted !== 'wc'"
            class="py-1.5 rounded-md"
            :style="mode === 'repo' ? 'background: var(--bg-surface)' : 'color: var(--text-muted)'"
            :aria-pressed="mode === 'repo'"
            @click="mode = 'repo'"
          >
            {{ t("tabRepoBookmark") }}
          </button>
        </div>

        <template v-if="mode === 'local'">
          <div class="space-y-1">
            <label class="text-xs font-medium" style="color: var(--text-secondary)">{{ t("wcPathLabel") }}</label>
            <div class="flex gap-2">
              <input
                v-model="localPath"
                :aria-label="t('wcPathLabel')"
                type="text"
                placeholder="/Users/you/Projects/my-project"
                class="flex-1 px-2.5 py-1.5 rounded-md border text-xs font-mono-code outline-none"
                style="background: var(--bg-window); border-color: var(--border)"
              />
              <button
                class="px-2.5 py-1.5 rounded-md border text-xs flex items-center gap-1"
                style="border-color: var(--border)"
                @click="pickFolder('local')"
              >
                <FolderOpen class="w-3.5 h-3.5" /> {{ t("browse") }}
              </button>
            </div>
          </div>
        </template>

        <template v-else-if="mode === 'checkout' || mode === 'clone'">
          <div class="space-y-1">
            <label class="text-xs font-medium" style="color: var(--text-secondary)">{{ t("repoUrlLabel") }}</label>
            <input
              v-if="mode === 'clone'"
              v-model="cloneUrl"
              :aria-label="t('repoUrlLabel')"
              placeholder="git@example.com:team/project.git"
              class="w-full px-2.5 py-1.5 rounded-md border text-xs font-mono-code"
              style="background: var(--bg-window); border-color: var(--border)"
            />
            <input
              v-else
              v-model="checkoutUrl"
              type="text"
              placeholder="https://svn.example.com/repo/trunk"
              class="w-full px-2.5 py-1.5 rounded-md border text-xs font-mono-code outline-none"
              style="background: var(--bg-window); border-color: var(--border)"
            />
          </div>
          <div class="space-y-1">
            <label class="text-xs font-medium" style="color: var(--text-secondary)">{{ t("destFolderLabel") }}</label>
            <div class="flex gap-2">
              <input
                v-model="checkoutDest"
                :aria-label="t('destFolderLabel')"
                type="text"
                placeholder="/Users/you/Projects/project"
                class="flex-1 px-2.5 py-1.5 rounded-md border text-xs font-mono-code outline-none"
                style="background: var(--bg-window); border-color: var(--border)"
              />
              <button
                class="px-2.5 py-1.5 rounded-md border text-xs flex items-center gap-1"
                style="border-color: var(--border)"
                @click="pickFolder('checkout')"
              >
                <FolderOpen class="w-3.5 h-3.5" /> {{ t("browse") }}
              </button>
            </div>
          </div>
        </template>

        <template v-else>
          <div class="space-y-1">
            <label class="text-xs font-medium" style="color: var(--text-secondary)">{{ t("bookmarkNameLabel") }}</label>
            <input
              v-model="repoName"
              type="text"
              :placeholder="t('bookmarkNamePlaceholder')"
              class="w-full px-2.5 py-1.5 rounded-md border text-xs outline-none"
              style="background: var(--bg-window); border-color: var(--border)"
            />
          </div>
          <div class="space-y-1">
            <label class="text-xs font-medium" style="color: var(--text-secondary)">{{ t("repoUrlLabel") }}</label>
            <input
              v-model="repoUrl"
              type="text"
              placeholder="https://svn.example.com/repo"
              class="w-full px-2.5 py-1.5 rounded-md border text-xs font-mono-code outline-none"
              style="background: var(--bg-window); border-color: var(--border)"
            />
          </div>
        </template>

        <div class="grid grid-cols-2 gap-3">
          <p v-if="mode === 'clone'" class="text-xs leading-relaxed" style="color: var(--text-secondary)">{{ t("gitAuthHint") }}</p>
          <div v-else class="space-y-1">
            <label class="text-xs font-medium" style="color: var(--text-secondary)">{{ t("usernameOptional") }}</label>
            <input
              v-model="username"
              type="text"
              :placeholder="t('usernamePlaceholder')"
              class="w-full px-2.5 py-1.5 rounded-md border text-xs outline-none"
              style="background: var(--bg-window); border-color: var(--border)"
            />
          </div>
          <div class="space-y-1">
            <label class="text-xs font-medium" style="color: var(--text-secondary)">{{ t("groupOptional") }}</label>
            <AppSelect
              v-model="groupSelect"
              :full-width="true"
              :options="[
                { value: '', label: t('ungrouped') },
                ...availableGroups.map((g) => ({ value: g, label: g })),
                { value: NEW_GROUP, label: `＋ ${t('newGroup')}…` },
              ]"
            />
            <input
              v-if="groupSelect === NEW_GROUP"
              v-model="newGroupName"
              type="text"
              :placeholder="t('newGroupPlaceholder')"
              class="w-full px-2.5 py-1.5 rounded-md border text-xs outline-none mt-1"
              style="background: var(--bg-window); border-color: var(--border)"
            />
          </div>
        </div>
      </fieldset>

      <div
        v-if="mode === 'clone' && (store.gitCloneProgress.active || store.gitCloneProgress.lines.length > 0)"
        class="mx-4 mb-4 space-y-2 rounded-lg border p-3"
        style="border-color: var(--border); background: var(--bg-window)"
        data-guide-control="control-git-clone-progress"
      >
        <div class="flex items-center justify-between gap-2 text-xs">
          <span class="font-medium flex items-center gap-1.5">
            <Loader2 v-if="store.gitCloneProgress.active" class="w-3.5 h-3.5 animate-spin" style="color: var(--accent)" />
            {{ store.gitCloneProgress.active ? t("cloning") : t("cloneDetailsTitle") }}
          </span>
          <span v-if="store.gitCloneProgress.percent !== null" class="font-mono-code tabular-nums" style="color: var(--accent)">
            {{ store.gitCloneProgress.percent }}%
          </span>
        </div>
        <div class="h-1.5 rounded-full overflow-hidden" style="background: var(--bg-subtle)">
          <div
            class="h-full transition-all"
            :style="{
              width: (store.gitCloneProgress.percent ?? 0) + '%',
              background: 'var(--accent)',
            }"
          />
        </div>
        <button
          type="button"
          class="text-[11px] flex items-center gap-1 hover:underline"
          style="color: var(--text-secondary)"
          :aria-expanded="detailsOpen"
          @click="detailsOpen = !detailsOpen"
        >
          <ChevronDown v-if="detailsOpen" class="w-3.5 h-3.5" />
          <ChevronRight v-else class="w-3.5 h-3.5" />
          <span>{{ detailsOpen ? t("cloneDetailsHide") : t("cloneDetailsShow") }}</span>
        </button>
        <pre
          v-if="detailsOpen"
          class="m-0 max-h-40 overflow-auto rounded border p-2 font-mono-code text-[10.5px] leading-[1.5] whitespace-pre-wrap select-text"
          style="border-color: var(--border-subtle); background: var(--bg-surface); color: var(--text-secondary)"
        >{{ store.gitCloneProgress.lines.join("\n") }}</pre>
      </div>

      <div
        class="px-4 py-3 border-t flex items-center justify-end gap-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <button
          class="px-3 py-1.5 rounded-md text-xs font-medium border disabled:opacity-40 disabled:cursor-default"
          :disabled="cloning && !(mode === 'clone' && store.gitCloning && !store.gitCloneCancelling)"
          style="border-color: var(--border)"
          @click="cancelOrClose"
        >
          {{ mode === "clone" && store.gitCloning && store.gitCloneCancelling ? t("cancelling") : t("cancel") }}
        </button>
        <button
          class="px-3.5 py-1.5 rounded-md text-xs font-medium text-white disabled:opacity-40"
          style="background: var(--accent)"
          :disabled="!canSubmit"
          @click="submit"
        >
          {{ cloning ? t("cloning") : mode === "clone" ? t("gitClone") : mode === "checkout" ? t("checkout") : t("add") }}
        </button>
      </div>
    </div>
  </div>
</template>
