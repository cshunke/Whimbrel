<script setup lang="ts">
import { ref } from "vue";
import { Archive, RotateCcw, Trash2, X } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";

const store = useWorkspaceStore();
const { t } = useI18n();

const shelfName = ref("");
function shelfPaths(): string[] {
  if (store.checkedPaths.size > 0) return Array.from(store.checkedPaths);
  return store.statusEntries
    .filter((e) => e.itemStatus !== "unversioned" && e.itemStatus !== "normal" && e.itemStatus !== "ignored")
    .map((e) => e.path);
}

async function saveCurrent() {
  const paths = shelfPaths();
  if (paths.length === 0) return;
  await store.saveShelf(paths, shelfName.value.trim());
  shelfName.value = "";
}

function confirmRestore(id: string) {
  store.askConfirm({
    title: t("shelfRestoreTitle"),
    description: t("shelfRestoreDesc"),
    confirmLabel: t("shelfRestore"),
    danger: true,
    onConfirm: () => store.restoreShelf(id),
  });
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

function confirmDelete(id: string) {
  store.askConfirm({
    title: t("shelfDeleteTitle"),
    description: t("shelfDeleteDesc"),
    confirmLabel: t("confirmDelete"),
    danger: true,
    onConfirm: () => store.deleteShelf(id),
  });
}
</script>

<template>
  <div
    v-if="store.showShelvesModal"
    class="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="store.showShelvesModal = false"
  >
    <div
      class="w-[520px] max-w-[92vw] max-h-[80vh] rounded-xl border shadow-2xl overflow-hidden flex flex-col"
      style="background: var(--bg-surface); border-color: var(--border)"
    >
      <div
        class="px-4 py-3 border-b flex items-center justify-between"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <span class="text-sm font-semibold flex items-center gap-2">
          <Archive class="w-4 h-4" style="color: var(--accent)" />
          {{ t("shelvesTitle") }}
        </span>
        <button class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10" @click="store.showShelvesModal = false">
          <X class="w-4 h-4" />
        </button>
      </div>

      <div class="p-3 border-b space-y-2" style="border-color: var(--border)">
        <div class="text-xs" style="color: var(--text-secondary)">
          {{ t("shelvesHint", { n: shelfPaths().length }) }}
        </div>
        <div class="flex items-center gap-2">
          <input
            v-model="shelfName"
            type="text"
            :placeholder="t('shelfNamePlaceholder')"
            class="flex-1 px-2.5 py-1.5 rounded-md border text-xs outline-none"
            style="background: var(--bg-window); border-color: var(--border)"
          />
          <button
            class="px-3 py-1.5 rounded-md text-xs font-medium text-white disabled:opacity-40 shrink-0"
            style="background: var(--accent)"
            :disabled="shelfPaths().length === 0"
            @click="saveCurrent"
          >
            {{ t("shelfSave") }}
          </button>
        </div>
      </div>

      <div class="flex-1 overflow-y-auto p-3 space-y-2">
        <div
          v-if="store.shelves.length === 0"
          class="py-10 text-center text-xs"
          style="color: var(--text-muted)"
        >
          {{ t("shelvesEmpty") }}
        </div>
        <div
          v-for="shelf in store.shelves"
          :key="shelf.id"
          class="p-3 rounded-lg border flex items-center justify-between gap-3"
          style="background: var(--bg-window); border-color: var(--border)"
        >
          <div class="min-w-0">
            <div class="text-xs font-medium truncate">{{ shelf.name }}</div>
            <div class="text-[11px] mt-0.5" style="color: var(--text-muted)">
              {{ formatDate(shelf.createdAt) }} · {{ t("filesCount", { n: shelf.paths.length }) }}
            </div>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <button
              class="px-2 py-1 rounded-md border text-[11px] font-medium flex items-center gap-1 hover:bg-black/5 dark:hover:bg-white/5"
              style="border-color: var(--border); color: var(--accent)"
              @click="confirmRestore(shelf.id)"
            >
              <RotateCcw class="w-3 h-3" />
              {{ t("shelfRestore") }}
            </button>
            <button
              class="p-1.5 rounded-md hover:bg-danger/15"
              :title="t('confirmDelete')"
              @click="confirmDelete(shelf.id)"
            >
              <Trash2 class="w-3.5 h-3.5 text-danger" />
            </button>
          </div>
        </div>
      </div>

      <div
        class="px-4 py-2.5 border-t flex justify-end"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <button
          class="px-3 py-1.5 rounded-md text-xs font-medium border"
          style="border-color: var(--border)"
          @click="store.showShelvesModal = false"
        >
          {{ t("close") }}
        </button>
      </div>
    </div>
  </div>
</template>
