<script setup lang="ts">
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import { shortBranch, shortLocalPath } from "@/lib/sidebarDisplay";
import WorkspaceIcon from "./WorkspaceIcon.vue";
import type { CSSProperties } from "vue";
import type { WorkingCopy } from "@/types/svn";

defineProps<{
  wc: WorkingCopy;
  dragging: boolean;
  dropStyle: CSSProperties | null;
}>();

const emit = defineEmits<{
  dragStart: [event: PointerEvent, kind: "wc", id: string, label: string];
  openMenu: [event: MouseEvent | KeyboardEvent, kind: "wc", id: string, group?: string | null];
  reveal: [path: string];
  remove: [id: string, name: string];
}>();

const store = useWorkspaceStore();
const { t } = useI18n();
</script>

<template>
  <li
    class="sidebar-item group flex items-center gap-2.5 px-2 py-1.5 rounded-lg cursor-pointer transition-all"
    :class="{
      'sidebar-item-active': store.activeWcId === wc.id && store.activeTab !== 'repo',
      'opacity-40': dragging,
    }"
    :style="dropStyle"
    data-drop-item-kind="wc"
    :data-drop-item-id="wc.id"
    :data-drop-item-group="wc.group || ''"
    tabindex="0"
    @pointerdown="emit('dragStart', $event, 'wc', wc.id, wc.name)"
    @click="store.selectWorkingCopy(wc.id)"
    @contextmenu="emit('openMenu', $event, 'wc', wc.id, wc.group)"
    @keydown="emit('openMenu', $event, 'wc', wc.id, wc.group)"
  >
    <WorkspaceIcon :kind="wc.kind" class="size-[22px] shrink-0" />
    <div class="min-w-0 flex-1 leading-tight">
      <div class="flex items-center justify-between gap-1.5">
        <span
          class="text-[12.5px] truncate"
          :class="store.activeWcId === wc.id && store.activeTab !== 'repo' ? 'font-semibold' : 'font-medium'"
        >{{ wc.name }}</span>
        <span class="flex group-hover:hidden group-focus-within:hidden items-center gap-1.5 shrink-0">
          <span
            v-if="wc.kind === 'git' && store.workspaceSummaries[wc.id] && (store.workspaceSummaries[wc.id].ahead > 0 || store.workspaceSummaries[wc.id].behind > 0)"
            class="text-[10.5px] font-mono-code tabular-nums tracking-tight"
            style="color: var(--text-muted)"
          >
            <template v-if="store.workspaceSummaries[wc.id].ahead > 0">↑{{ store.workspaceSummaries[wc.id].ahead }}</template>
            <template v-if="store.workspaceSummaries[wc.id].behind > 0">↓{{ store.workspaceSummaries[wc.id].behind }}</template>
          </span>
          <span
            v-if="(store.workspaceSummaries[wc.id]?.conflicted ?? (store.activeWcId === wc.id ? store.conflictCount : 0)) > 0"
            class="wc-badge wc-badge-danger tabular-nums"
          >
            {{ store.workspaceSummaries[wc.id]?.conflicted ?? store.conflictCount }}
          </span>
          <span
            v-else-if="(store.workspaceSummaries[wc.id]?.changed ?? (store.activeWcId === wc.id ? store.changedCount : 0)) > 0"
            class="wc-badge tabular-nums"
          >
            {{ store.workspaceSummaries[wc.id]?.changed ?? store.changedCount }}
          </span>
        </span>
      </div>
      <div class="flex items-center gap-1.5 text-[11px] truncate mt-0.5" style="color: var(--text-muted)">
        <span class="truncate" :title="wc.path">{{ wc.kind === "git" ? shortLocalPath(wc.path) : "r" + wc.revision + " · " + shortBranch(wc.url) }}</span>
      </div>
    </div>
    <div class="hidden group-hover:flex group-focus-within:flex items-center gap-0.5 shrink-0">
      <button
        class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
        :title="t('openInEditor')"
        @click.stop="store.openInEditor(wc.path)"
      >
        <ExternalLink class="w-3.5 h-3.5" style="color: var(--text-secondary)" />
      </button>
      <button
        class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
        :title="t('revealInFinder')"
        @click.stop="emit('reveal', wc.path)"
      >
        <FolderOpen class="w-3.5 h-3.5" style="color: var(--text-secondary)" />
      </button>
      <button
        class="p-1 rounded hover:bg-danger/15"
        :title="t('removeFromApp')"
        @click.stop="emit('remove', wc.id, wc.name)"
      >
        <Trash2 class="w-3.5 h-3.5 text-danger" />
      </button>
    </div>
  </li>
</template>
