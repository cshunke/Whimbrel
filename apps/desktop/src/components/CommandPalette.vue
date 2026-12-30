<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { Search, Command } from "lucide-vue-next";
import { useWorkspaceStore, type MainTab } from "@/stores/workspace";
import { useAppUpdateStore } from "@/stores/appUpdate";
import { api } from "@/lib/tauri";
import { useI18n } from "@/lib/i18n";

const store = useWorkspaceStore();
const appUpdateStore = useAppUpdateStore();
const { t } = useI18n();
const query = ref("");
const index = ref(0);
const inputRef = ref<HTMLInputElement | null>(null);

interface PaletteItem {
  id: string;
  label: string;
  hint: string;
  run: () => unknown;
}

const items = computed<PaletteItem[]>(() => {
  const list: PaletteItem[] = [];

  for (const wc of store.config.workingCopies) {
    list.push({
      id: `wc-${wc.id}`,
      label: wc.name,
      hint: wc.kind === "git" ? "Git" : "SVN",
      run: () => store.selectWorkingCopy(wc.id),
    });
  }
  for (const repo of store.config.repositories) {
    list.push({
      id: `repo-${repo.id}`,
      label: repo.name,
      hint: t("cpSwitchRepo"),
      run: () => store.selectRepository(repo.id),
    });
  }

  const tabs: { id: MainTab; label: string }[] = [
    { id: "changes", label: t("tabChanges") },
    { id: "log", label: t("tabLog") },
    { id: "blame", label: t("tabBlame") },
    { id: "repo", label: t("tabRepo") },
  ];
  for (const tab of store.isGit ? [] : tabs) {
    list.push({
      id: `tab-${tab.id}`,
      label: tab.label,
      hint: t("cpSwitchTab"),
      run: async () => {
        store.activeTab = tab.id;
        if (tab.id === "log") await store.loadLog();
        if (tab.id === "repo") {
          const url = store.activeRepo?.url ?? store.activeWc?.url;
          if (url) await store.browseRepo(url);
        }
      },
    });
  }

  if (store.activeWc && !store.isGit) {
    if (store.conflictCount > 0) {
      list.push({
        id: "resolve-conflicts",
        label: t("resolveConflictsTitle"),
        hint: t("cpAction"),
        run: () => store.openResolveConflicts(store.selectedFilePath),
      });
    }
    list.push(
      { id: "update", label: t("update"), hint: t("cpAction"), run: () => store.updateWc() },
      {
        id: "update-revision",
        label: t("updateToRevisionTitle"),
        hint: t("cpAction"),
        run: () => store.openUpdateRevisionDialog(),
      },
      {
        id: "commit",
        label: t("commit"),
        hint: t("cpAction"),
        run: () => {
          if (store.checkedPaths.size === 0) store.checkAllVisible();
          store.showCommitModal = true;
        },
      },
      {
        id: "branch",
        label: t("branchTip"),
        hint: t("cpAction"),
        run: () => {
          store.showBranchModal = true;
        },
      },
      {
        id: "shelves",
        label: t("shelvesTitle"),
        hint: t("cpAction"),
        run: () => store.openShelves(),
      },
      {
        id: "health",
        label: t("healthTitle"),
        hint: t("cpAction"),
        run: () => store.checkHealth(),
      },
    );
  }
  if (store.activeWc) {
    list.push(
      {
        id: "browse-local",
        label: t("cpRevealWc"),
        hint: t("cpAction"),
        run: () => {
          if (store.activeWc) {
            void api.revealInFinder(store.activeWc.path).catch(store.handleError);
          }
        },
      },
      {
        id: "open-terminal",
        label: t("openInTerminal"),
        hint: t("cpAction"),
        run: () => store.openWcInTerminal(),
      }
    );
  }

  if (store.svnCopies.length) list.push(
    {
      id: "update-all",
      label: t("updateAll"),
      hint: t("cpAction"),
      run: () => store.updateAllWorkingCopies(),
    },
    {
      id: "cleanup-all",
      label: t("cleanupAll"),
      hint: t("cpAction"),
      run: () => store.cleanupAllWorkingCopies(),
    },
    {
      id: "check-all",
      label: t("checkAll"),
      hint: t("cpAction"),
      run: () => store.checkAllWorkingCopies(),
    },
  );
  if (!store.isGit) list.push(
    {
      id: "graph",
      label: t("revisionGraph"),
      hint: t("cpAction"),
      run: async () => {
        store.activeTab = "log";
        await store.loadLog();
        store.showRevisionGraph = true;
      },
    },
  );
  list.push(
    {
      id: "add-wc",
      label: t("cpAddWc"),
      hint: t("cpAction"),
      run: () => store.openAddModal(),
    },
    {
      id: "add-repo",
      label: t("cpAddRepo"),
      hint: t("cpAction"),
      run: () => store.openAddModal({ mode: "repo" }),
    },
    {
      id: "check-updates",
      label: t("appUpdateCheck"),
      hint: t("cpAction"),
      run: () => {
        store.openSettings("about");
        void appUpdateStore.checkForUpdates();
      },
    },
    {
      id: "settings",
      label: t("cpSettings"),
      hint: t("cpAction"),
      run: () => store.openSettings("general"),
    },
    {
      id: "ai-settings",
      label: t("cpAiSettings"),
      hint: t("cpAction"),
      run: () => store.openSettings("ai"),
    },
    {
      id: "toggle-sidebar",
      label: store.sidebarCollapsed ? t("showSidebarCmd") : t("hideSidebarCmd"),
      hint: t("cpAction"),
      run: () => store.toggleSidebar(),
    },
    {
      id: "refresh",
      label: t("refreshTip"),
      hint: t("cpAction"),
      run: () => store.refreshActiveView(),
    }
  );

  return list;
});

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return items.value;
  return items.value.filter(
    (i) => i.label.toLowerCase().includes(q) || i.hint.toLowerCase().includes(q)
  );
});

watch(
  () => store.showCommandPalette,
  (open) => {
    if (open) {
      query.value = "";
      index.value = 0;
      nextTick(() => inputRef.value?.focus());
    }
  }
);

watch(filtered, () => {
  if (index.value >= filtered.value.length) index.value = 0;
});

async function runItem(item: PaletteItem) {
  store.showCommandPalette = false;
  await item.run();
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === "Escape") {
    store.showCommandPalette = false;
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    if (filtered.value.length > 0) {
      index.value = (index.value + 1) % filtered.value.length;
    }
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    if (filtered.value.length > 0) {
      index.value = (index.value - 1 + filtered.value.length) % filtered.value.length;
    }
  } else if (e.key === "Enter" && !e.isComposing) {
    e.preventDefault();
    const item = filtered.value[index.value];
    if (item) runItem(item);
  }
}
</script>

<template>
  <div
    v-if="store.showCommandPalette"
    class="fixed inset-0 z-[80] flex items-start justify-center bg-black/45 backdrop-blur-[2px] pt-[12vh]"
    @click.self="store.showCommandPalette = false"
  >
    <div
      class="w-[580px] max-w-[92vw] rounded-2xl border overflow-hidden"
      style="background: var(--bg-elevated); border-color: var(--border); box-shadow: var(--shadow-lg)"
      @keydown="onKeydown"
    >
      <div
        class="flex items-center gap-2.5 px-4 h-12 border-b"
        style="border-color: var(--border-subtle)"
      >
        <Search class="w-4 h-4 shrink-0" style="color: var(--accent)" />
        <input
          ref="inputRef"
          v-model="query"
          type="text"
          :placeholder="t('cpPlaceholder')"
          class="flex-1 bg-transparent outline-none text-[13.5px]"
        />
        <kbd class="kbd-chip">ESC</kbd>
      </div>

      <div class="max-h-[50vh] overflow-y-auto py-1.5 px-1.5 space-y-0.5">
        <div
          v-if="filtered.length === 0"
          class="py-10 text-center text-xs"
          style="color: var(--text-muted)"
        >
          {{ t("cpEmpty") }}
        </div>
        <button
          v-for="(item, i) in filtered"
          :key="item.id"
          class="w-full px-3 py-2 rounded-lg flex items-center justify-between gap-3 text-left text-[12.5px] transition-colors"
          :style="
            i === index
              ? 'background: var(--bg-selected); color: var(--accent); box-shadow: inset 0 0 0 1px var(--border-accent)'
              : ''
          "
          @mouseenter="index = i"
          @click="runItem(item)"
        >
          <span class="truncate font-medium">{{ item.label }}</span>
          <span
            v-if="item.hint"
            class="text-[11px] font-mono-code shrink-0 px-1.5 py-0.5 rounded"
            :style="i === index ? 'color: var(--accent); opacity: 0.85' : 'color: var(--text-muted)'"
          >{{ item.hint }}</span>
        </button>
      </div>

      <div
        class="px-3.5 py-2 border-t flex items-center justify-between text-[10.5px]"
        style="background: var(--bg-subtle); border-color: var(--border-subtle); color: var(--text-muted)"
      >
        <div class="flex items-center gap-3">
          <span class="flex items-center gap-1"><kbd class="kbd-chip">↑</kbd><kbd class="kbd-chip">↓</kbd></span>
          <span class="flex items-center gap-1"><kbd class="kbd-chip">↵</kbd></span>
        </div>
        <span class="flex items-center gap-1 opacity-75">
          <Command class="w-3 h-3" />K
        </span>
      </div>
    </div>
  </div>
</template>
