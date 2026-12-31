<script setup lang="ts">
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import { Globe, Trash2 } from "lucide-vue-next";
import type { CSSProperties } from "vue";
import type { RepoBookmark } from "@/types/svn";

defineProps<{
  repo: RepoBookmark;
  dragging: boolean;
  dropStyle: CSSProperties | null;
}>();

const emit = defineEmits<{
  dragStart: [event: PointerEvent, kind: "repo", id: string, label: string];
  openMenu: [event: MouseEvent | KeyboardEvent, kind: "repo", id: string, group?: string | null];
  remove: [id: string, name: string];
}>();

const store = useWorkspaceStore();
const { t } = useI18n();
</script>

<template>
  <li
        class="group flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer transition-colors"
    :class="{ 'opacity-40': dragging }"
    :style="[
    store.activeRepoId === repo.id && store.activeTab === 'repo'
      ? 'background: var(--bg-selected)'
      : '',
    dropStyle,
  ]"
    data-drop-item-kind="repo"
    :data-drop-item-id="repo.id"
    :data-drop-item-group="repo.group || ''"
    tabindex="0"
    @pointerdown="emit('dragStart', $event, 'repo', repo.id, repo.name)"
    @click="store.selectRepository(repo.id)"
    @contextmenu="emit('openMenu', $event, 'repo', repo.id, repo.group)"
    @keydown="emit('openMenu', $event, 'repo', repo.id, repo.group)"
  >
    <Globe class="w-4 h-4 shrink-0" style="color: var(--text-secondary)" />
    <div class="min-w-0 flex-1">
      <div class="text-[13px] font-medium truncate">{{ repo.name }}</div>
      <div class="text-[11px] truncate" style="color: var(--text-muted)">{{ repo.url }}</div>
    </div>
    <button
      class="hidden group-hover:flex group-focus-within:flex p-1 rounded hover:bg-danger/15 shrink-0"
      :title="t('removeBookmark')"
      @click.stop="emit('remove', repo.id, repo.name)"
    >
      <Trash2 class="w-3.5 h-3.5 text-danger" />
    </button>
  </li>
</template>
