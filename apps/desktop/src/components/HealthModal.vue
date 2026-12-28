<script setup lang="ts">
import { Activity, RefreshCw, X, AlertTriangle, CheckCircle2 } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";

const store = useWorkspaceStore();
const { t } = useI18n();

function fmtDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}
</script>

<template>
  <div
    v-if="store.showHealthModal"
    class="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="store.showHealthModal = false"
  >
    <div
      class="w-[540px] max-w-[92vw] max-h-[84vh] rounded-xl border shadow-2xl overflow-hidden flex flex-col"
      style="background: var(--bg-surface); border-color: var(--border)"
    >
      <div
        class="px-4 py-3 border-b flex items-center justify-between"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <span class="text-sm font-semibold flex items-center gap-2">
          <Activity class="w-4 h-4" style="color: var(--accent)" />
          {{ t("healthTitle") }}
        </span>
        <div class="flex items-center gap-1">
          <button
            class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
            :title="t('refreshTip')"
            @click="store.checkHealth()"
          >
            <RefreshCw class="w-4 h-4" :class="{ 'animate-spin': store.healthLoading }" />
          </button>
          <button class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10" @click="store.showHealthModal = false">
            <X class="w-4 h-4" />
          </button>
        </div>
      </div>

      <div class="flex-1 overflow-y-auto p-4 space-y-4">
        <div
          v-if="store.healthLoading"
          class="py-10 text-center text-xs"
          style="color: var(--text-muted)"
        >
          {{ t("running") }}
        </div>
        <template v-else-if="store.health">
          <div class="flex items-center gap-2 text-sm font-semibold">
            <CheckCircle2 v-if="!store.health.mixedRevisions" class="w-4 h-4 text-emerald-500" />
            <AlertTriangle v-else class="w-4 h-4 text-amber-500" />
            <span>{{ store.health.mixedRevisions ? t("healthMixed") : t("healthConsistent") }}</span>
            <span class="ml-auto text-xs font-mono-code" style="color: var(--text-muted)">
              svnversion: {{ store.health.svnversion || "—" }}
            </span>
          </div>

          <div class="grid grid-cols-2 gap-2 text-xs">
            <div class="p-2.5 rounded-lg border" style="border-color: var(--border); background: var(--bg-window)">
              <div style="color: var(--text-muted)">{{ t("healthRevision") }}</div>
              <div class="font-mono-code text-sm mt-0.5">r{{ store.health.revision }}</div>
            </div>
            <div class="p-2.5 rounded-lg border" style="border-color: var(--border); background: var(--bg-window)">
              <div style="color: var(--text-muted)">{{ t("healthLastChanged") }}</div>
              <div class="font-mono-code text-sm mt-0.5">r{{ store.health.lastChangedRev }}</div>
            </div>
            <div class="p-2.5 rounded-lg border" style="border-color: var(--border); background: var(--bg-window)">
              <div style="color: var(--text-muted)">{{ t("colAuthor") }}</div>
              <div class="mt-0.5 truncate">{{ store.health.lastChangedAuthor || "—" }}</div>
            </div>
            <div class="p-2.5 rounded-lg border" style="border-color: var(--border); background: var(--bg-window)">
              <div style="color: var(--text-muted)">{{ t("healthLastDate") }}</div>
              <div class="mt-0.5">{{ fmtDate(store.health.lastChangedDate) }}</div>
            </div>
          </div>

          <div class="text-xs font-mono-code break-all" style="color: var(--text-secondary)">
            {{ store.health.url }}
          </div>

          <div class="grid grid-cols-4 gap-2 text-center text-xs">
            <div
              v-for="item in [
                { label: t('healthModified'), value: store.health.modified, cls: 'text-amber-500' },
                { label: t('healthAdded'), value: store.health.added, cls: 'text-emerald-500' },
                { label: t('healthDeleted'), value: store.health.deleted, cls: 'text-rose-500' },
                { label: t('healthConflicted'), value: store.health.conflicted, cls: 'text-red-500' },
                { label: t('healthMissing'), value: store.health.missing, cls: 'text-orange-500' },
                { label: t('healthUnversioned'), value: store.health.unversioned, cls: 'text-zinc-500' },
                { label: t('healthLocked'), value: store.health.locked, cls: 'text-amber-600' },
                {
                  label: t('healthMixedCol'),
                  value: store.health.mixedRevisions ? 1 : 0,
                  cls: store.health.mixedRevisions ? 'text-red-500' : 'text-emerald-500',
                },
              ]"
              :key="item.label"
              class="p-2.5 rounded-lg border"
              style="border-color: var(--border); background: var(--bg-window)"
            >
              <div class="text-base font-semibold tabular-nums" :class="item.cls">
                {{ item.value }}
              </div>
              <div class="text-[11px] mt-0.5" style="color: var(--text-muted)">
                {{ item.label }}
              </div>
            </div>
          </div>
        </template>
      </div>

      <div
        class="px-4 py-2.5 border-t flex justify-end"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <button
          class="px-3 py-1.5 rounded-md text-xs font-medium border"
          style="border-color: var(--border)"
          @click="store.showHealthModal = false"
        >
          {{ t("close") }}
        </button>
      </div>
    </div>
  </div>
</template>
