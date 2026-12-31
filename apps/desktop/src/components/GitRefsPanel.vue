<script setup lang="ts">
import {
  Archive, ArrowRightLeft, ArrowUp, Check, ChevronDown, ChevronRight, Cloud, Copy, Eye,
  Folder, FolderGit2, FolderOpen, GitBranch, GitBranchPlus, GitMerge, GitPullRequestArrow,
  Globe, History, Pencil, Plus, Search, Tag, TerminalSquare, Trash2,
} from "lucide-vue-next";
import { api } from "@/lib/tauri";
import { useI18n } from "@/lib/i18n";
import { useWorkspaceStore } from "@/stores/workspace";
import ContextMenu from "./ContextMenu.vue";
import ContextMenuItem from "./ContextMenuItem.vue";
import {
  useGitRefsPanel,
  type GitRefsPanelEmits,
  type GitRefsPanelProps,
} from "./useGitRefsPanel";

const props = defineProps<GitRefsPanelProps>();
const emit = defineEmits<GitRefsPanelEmits>();
const store = useWorkspaceStore();
const { t } = useI18n();

const {
  search,
  collapsed,
  hasSearch,
  isCollapsed,
  toggleGroup,
  expandedAll,
  LIMIT,
  switchTo,
  isRemoteCollapsed,
  toggleRemote,
  visibleList,
  localBranches,
  filteredRemotes,
  remoteGroups,
  tags,
  blocked,
  editor,
  branchName,
  branchInput,
  duplicate,
  branchAction,
  editBranch,
  submitBranch,
  deleteBranch,
  saving,
  message,
  includeUntracked,
  canSave,
  saveStash,
  stashActions,
  manageStash,
  creatingTag,
  newTagName,
  newTagMsg,
  submitNewTag,
  confirmDeleteTag,
  remoteEditor,
  startAddRemote,
  startEditRemote,
  submitRemoteEditor,
  confirmRemoveRemote,
  creatingWorktree,
  newWtPath,
  newWtBranch,
  newWtCreateBranch,
  pickWorktreeFolder,
  submitNewWorktree,
  confirmRemoveWorktree,
  shortFolderName,
  ctxMenu,
  dirtyTracked,
  canIntegrate,
  openCtx,
  runCtxAction,
  copyText,
  integrateBranch,
} = useGitRefsPanel(props, emit);
</script>

<template>
  <div
    class="refs h-full w-full flex flex-col overflow-hidden text-xs"
    role="region"
    :aria-label="t('gitRefsRegionAria')"
    data-guide-control="control-git-refs-panel"
  >
    <!-- Unified top search bar -->
    <div class="px-2.5 pt-2 pb-1.5 shrink-0">
      <label class="search-box flex items-center gap-1.5 px-2 py-1 rounded-lg border">
        <Search class="size-3.5 shrink-0 muted" />
        <input
          v-model="search"
          type="search"
          class="w-full min-w-0 bg-transparent outline-none text-[12px]"
          :placeholder="t('gitFilterRefsPlaceholder')"
          :aria-label="t('gitSearchRefsAria')"
        />
      </label>
    </div>

    <div class="flex-1 overflow-y-auto px-2 pb-2.5 space-y-2.5">
      <!-- 1. Local Branches -->
      <section>
        <div class="section-header flex items-center gap-1 px-1.5 py-1 rounded-md">
          <button
            type="button"
            class="flex items-center gap-1.5 min-w-0 flex-1 text-left"
            :aria-expanded="!isCollapsed('heads')"
            @click="toggleGroup('heads')"
          >
            <ChevronRight v-if="isCollapsed('heads')" class="size-3.5 shrink-0 muted" />
            <ChevronDown v-else class="size-3.5 shrink-0 muted" />
            <GitBranch class="size-3.5 shrink-0 muted" />
            <span class="truncate font-semibold text-[11.5px] section-title">{{ t("gitLocalBranches") }}</span>
          </button>
          <span class="count-badge tabular-nums">{{ localBranches.length }}</span>
          <button
            type="button"
            class="icon"
            :disabled="blocked"
            :title="t('gitNewBranch')"
            :aria-label="t('gitNewBranch')"
            @click="collapsed.heads = false; editBranch('heads')"
          >
            <GitBranchPlus class="size-3.5" />
          </button>
        </div>

        <div v-if="!isCollapsed('heads') || editor?.kind === 'heads'" class="tree-children mt-0.5 space-y-0.5">
          <form
            v-if="editor?.kind === 'heads'"
            class="my-1 p-2 rounded-lg border space-y-1.5"
            style="background: var(--bg-surface); border-color: var(--border)"
            @submit.prevent="submitBranch"
            @keydown.esc.stop="editor = null"
          >
            <div v-if="editor.target" class="truncate text-[11px] muted" :title="editor.target">{{ editor.target }}</div>
            <input
              ref="branchInput"
              v-model="branchName"
              type="text"
              required
              :disabled="blocked"
              class="field-input"
              :placeholder="t('gitLocalBranchName')"
              :aria-label="t('gitLocalBranchName')"
            />
            <p v-if="duplicate && editor.target !== branchName.trim()" class="text-[11px] text-warning">
              {{ t("gitBranchExists") }}
            </p>
            <div class="flex gap-1.5">
              <button class="btn primary flex-1 justify-center" :disabled="blocked || !branchName.trim() || duplicate">
                {{ branchAction }}
              </button>
              <button type="button" class="btn bordered" @click="editor = null">{{ t("cancel") }}</button>
            </div>
          </form>

          <p v-if="!localBranches.length" class="px-2 py-1 text-[11.5px] muted">
            {{ hasSearch ? t("gitNoMatches") : t("gitNone") }}
          </p>

          <div
            v-for="name in visibleList('heads', localBranches)"
            :key="name"
            class="ref-row flex items-center gap-0.5 px-1.5 py-0.5 rounded-md transition-colors"
            :class="{
              'ref-selected': activeRef === `refs/heads/${name}`,
              'ref-current': status.branch === name,
            }"
            tabindex="0"
            @contextmenu="openCtx($event, { kind: 'head', name })"
            @keydown="openCtx($event, { kind: 'head', name })"
          >
            <button
              type="button"
              class="flex items-center gap-1.5 min-w-0 flex-1 text-left py-0.5"
              :disabled="disabled"
              :title="t('gitShowHistoryFor', { name })"
              :aria-label="t('gitShowHistoryFor', { name })"
              :aria-current="status.branch === name ? 'true' : undefined"
              :aria-pressed="activeRef === `refs/heads/${name}`"
              @click="emit('selectRef', `refs/heads/${name}`)"
            >
              <Check v-if="status.branch === name" class="size-3.5 shrink-0" style="color: var(--accent)" />
              <GitBranch v-else class="size-3 shrink-0 opacity-50" />
              <span class="truncate text-[12px]">{{ name }}</span>
            </button>
            <div class="row-actions items-center gap-0.5 shrink-0">
              <button
                v-if="name !== status.branch"
                type="button"
                class="icon"
                :disabled="blocked"
                :title="t('gitSwitchBranch')"
                :aria-label="t('gitSwitchToAria', { name })"
                @click="switchTo(name, () => emit('switch', name))"
              >
                <ArrowRightLeft class="size-3.5" />
              </button>
              <button
                type="button"
                class="icon"
                :disabled="blocked"
                :title="t('gitRenameBranch')"
                :aria-label="t('gitRenameAria', { name })"
                @click="editBranch('heads', name)"
              >
                <Pencil class="size-3.5" />
              </button>
              <button
                v-if="name !== status.branch"
                type="button"
                class="icon danger"
                :disabled="blocked"
                :title="t('gitDeleteMergedBranch')"
                :aria-label="t('gitDeleteAria', { name })"
                @click="deleteBranch(name)"
              >
                <Trash2 class="size-3.5" />
              </button>
            </div>
          </div>

          <button
            v-if="!expandedAll.heads && !hasSearch && localBranches.length > LIMIT"
            type="button"
            class="w-full text-center text-[11px] muted py-1 rounded-md hover:bg-black/5 dark:hover:bg-white/5"
            @click="expandedAll = { ...expandedAll, heads: true }"
          >
            {{ t("gitShowAllItems", { n: localBranches.length }) }}
          </button>
        </div>
      </section>

      <!-- 2. Remote Branches (2-level hierarchy: Remote Branches -> origin -> branch) -->
      <section>
        <div class="section-header flex items-center gap-1 px-1.5 py-1 rounded-md">
          <button
            type="button"
            class="flex items-center gap-1.5 min-w-0 flex-1 text-left"
            :aria-expanded="!isCollapsed('remotes')"
            @click="toggleGroup('remotes')"
          >
            <ChevronRight v-if="isCollapsed('remotes')" class="size-3.5 shrink-0 muted" />
            <ChevronDown v-else class="size-3.5 shrink-0 muted" />
            <Cloud class="size-3.5 shrink-0 muted" />
            <span class="truncate font-semibold text-[11.5px] section-title">{{ t("gitRemoteBranches") }}</span>
          </button>
          <span class="count-badge tabular-nums">{{ filteredRemotes.length }}</span>
        </div>

        <div v-if="!isCollapsed('remotes') || editor?.kind === 'remotes'" class="tree-children mt-0.5 space-y-1">
          <form
            v-if="editor?.kind === 'remotes'"
            class="my-1 p-2 rounded-lg border space-y-1.5"
            style="background: var(--bg-surface); border-color: var(--border)"
            @submit.prevent="submitBranch"
            @keydown.esc.stop="editor = null"
          >
            <div v-if="editor.target" class="truncate text-[11px] muted" :title="editor.target">{{ editor.target }}</div>
            <input
              ref="branchInput"
              v-model="branchName"
              type="text"
              required
              :disabled="blocked"
              class="field-input"
              :placeholder="t('gitLocalBranchName')"
              :aria-label="t('gitLocalBranchName')"
            />
            <p v-if="duplicate && editor.target !== branchName.trim()" class="text-[11px] text-warning">
              {{ t("gitBranchExists") }}
            </p>
            <div class="flex gap-1.5">
              <button class="btn primary flex-1 justify-center" :disabled="blocked || !branchName.trim() || duplicate">
                {{ branchAction }}
              </button>
              <button type="button" class="btn bordered" @click="editor = null">{{ t("cancel") }}</button>
            </div>
          </form>

          <p v-if="!remoteGroups.length" class="px-2 py-1 text-[11.5px] muted">
            {{ hasSearch ? t("gitNoMatches") : t("gitNone") }}
          </p>

          <div v-for="rg in remoteGroups" :key="rg.remote">
            <button
              type="button"
              class="remote-header flex items-center gap-1.5 w-full px-1.5 py-1 rounded-md text-left transition-colors"
              :aria-expanded="!isRemoteCollapsed(rg.remote)"
              @click="toggleRemote(rg.remote)"
            >
              <ChevronRight v-if="isRemoteCollapsed(rg.remote)" class="size-3 shrink-0 muted" />
              <ChevronDown v-else class="size-3 shrink-0 muted" />
              <Folder class="size-3.5 shrink-0 opacity-70" />
              <span class="truncate font-medium text-[12px] flex-1">{{ rg.remote }}</span>
              <span class="text-[10.5px] tabular-nums muted">{{ rg.branches.length }}</span>
            </button>

            <div v-if="!isRemoteCollapsed(rg.remote)" class="tree-children-sub mt-0.5 space-y-0.5">
              <div
                v-for="item in visibleList('remote:' + rg.remote, rg.branches)"
                :key="item.full"
                class="ref-row flex items-center gap-0.5 px-1.5 py-0.5 rounded-md transition-colors"
                :class="{ 'ref-selected': activeRef === `refs/remotes/${item.full}` }"
                tabindex="0"
                @contextmenu="openCtx($event, { kind: 'remote', full: item.full, short: item.short })"
                @keydown="openCtx($event, { kind: 'remote', full: item.full, short: item.short })"
              >
                <button
                  type="button"
                  class="flex items-center gap-1.5 min-w-0 flex-1 text-left py-0.5"
                  :disabled="disabled"
                  :title="`${item.full}`"
                  :aria-label="t('gitShowHistoryFor', { name: item.full })"
                  :aria-pressed="activeRef === `refs/remotes/${item.full}`"
                  @click="emit('selectRef', `refs/remotes/${item.full}`)"
                >
                  <GitBranch class="size-3 shrink-0 opacity-45" />
                  <span class="truncate text-[12px]">{{ item.short }}</span>
                </button>
                <div class="row-actions items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    class="icon"
                    :disabled="blocked"
                    :title="t('gitTrackAndSwitch')"
                    :aria-label="t('gitTrackAndSwitchAria', { name: item.full })"
                    @click="editBranch('remotes', item.full)"
                  >
                    <GitBranchPlus class="size-3.5" />
                  </button>
                </div>
              </div>

              <button
                v-if="!expandedAll['remote:' + rg.remote] && !hasSearch && rg.branches.length > LIMIT"
                type="button"
                class="w-full text-center text-[11px] muted py-1 rounded-md hover:bg-black/5 dark:hover:bg-white/5"
                @click="expandedAll = { ...expandedAll, ['remote:' + rg.remote]: true }"
              >
                {{ t("gitShowAllItems", { n: rg.branches.length }) }}
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- 3. Tags -->
      <section>
        <div class="section-header flex items-center gap-1 px-1.5 py-1 rounded-md">
          <button
            type="button"
            class="flex items-center gap-1.5 min-w-0 flex-1 text-left"
            :aria-expanded="!isCollapsed('tags')"
            @click="toggleGroup('tags')"
          >
            <ChevronRight v-if="isCollapsed('tags')" class="size-3.5 shrink-0 muted" />
            <ChevronDown v-else class="size-3.5 shrink-0 muted" />
            <Tag class="size-3.5 shrink-0 muted" />
            <span class="truncate font-semibold text-[11.5px] section-title">{{ t("gitTags") }}</span>
          </button>
          <span class="count-badge tabular-nums">{{ tags.length }}</span>
          <button
            type="button"
            class="icon"
            :disabled="blocked || !status.head"
            :aria-expanded="creatingTag"
            :title="t('gitCreateTag')"
            :aria-label="t('gitCreateTag')"
            @click="collapsed.tags = false; creatingTag = !creatingTag"
          >
            <Plus class="size-3.5" />
          </button>
        </div>

        <div v-if="!isCollapsed('tags') || creatingTag" class="tree-children mt-0.5 space-y-0.5">
          <form
            v-if="creatingTag"
            class="my-1 p-2 rounded-lg border space-y-1.5"
            style="background: var(--bg-surface); border-color: var(--border)"
            @submit.prevent="submitNewTag"
            @keydown.esc.stop="creatingTag = false"
          >
            <input
              v-model="newTagName"
              type="text"
              required
              :disabled="blocked"
              class="field-input font-mono-code"
              :placeholder="t('gitTagNamePlaceholder')"
            />
            <input
              v-model="newTagMsg"
              type="text"
              :disabled="blocked"
              class="field-input"
              :placeholder="t('gitTagMsgPlaceholder')"
            />
            <div class="flex gap-1.5">
              <button class="btn primary flex-1 justify-center" :disabled="blocked || !newTagName.trim()">
                {{ t("gitCreateTag") }}
              </button>
              <button type="button" class="btn bordered" @click="creatingTag = false">{{ t("cancel") }}</button>
            </div>
          </form>
          <p v-if="!tags.length" class="px-2 py-1 text-[11.5px] muted">
            {{ hasSearch ? t("gitNoMatches") : t("gitNone") }}
          </p>

          <div
            v-for="name in visibleList('tags', tags)"
            :key="name"
            class="ref-row flex items-center gap-0.5 px-1.5 py-0.5 rounded-md transition-colors"
            :class="{ 'ref-selected': activeRef === `refs/tags/${name}` }"
            tabindex="0"
            @contextmenu="openCtx($event, { kind: 'tag', name })"
            @keydown="openCtx($event, { kind: 'tag', name })"
          >
            <button
              type="button"
              class="flex items-center gap-1.5 min-w-0 flex-1 text-left py-0.5"
              :disabled="disabled"
              :title="t('gitShowHistoryFor', { name })"
              :aria-label="t('gitShowHistoryFor', { name })"
              :aria-pressed="activeRef === `refs/tags/${name}`"
              @click="emit('selectRef', `refs/tags/${name}`)"
            >
              <Tag class="size-3 shrink-0 opacity-50" />
              <span class="truncate text-[12px]">{{ name }}</span>
            </button>
          </div>

          <button
            v-if="!expandedAll.tags && !hasSearch && tags.length > LIMIT"
            type="button"
            class="w-full text-center text-[11px] muted py-1 rounded-md hover:bg-black/5 dark:hover:bg-white/5"
            @click="expandedAll = { ...expandedAll, tags: true }"
          >
            {{ t("gitShowAllItems", { n: tags.length }) }}
          </button>
        </div>
      </section>

      <!-- 4. Stashes -->
      <section>
        <div class="section-header flex items-center gap-1 px-1.5 py-1 rounded-md">
          <button
            type="button"
            class="flex items-center gap-1.5 min-w-0 flex-1 text-left"
            :aria-expanded="!collapsed.stashes"
            @click="toggleGroup('stashes')"
          >
            <ChevronRight v-if="collapsed.stashes" class="size-3.5 shrink-0 muted" />
            <ChevronDown v-else class="size-3.5 shrink-0 muted" />
            <Archive class="size-3.5 shrink-0 muted" />
            <span class="truncate font-semibold text-[11.5px] section-title">{{ t("gitStashes") }}</span>
          </button>
          <span class="count-badge tabular-nums">{{ refs.stashes.length }}</span>
          <button
            type="button"
            class="icon"
            :disabled="blocked || !status.head || !status.files.length"
            :aria-expanded="saving"
            :title="t('gitStashChanges')"
            :aria-label="t('gitStashChanges')"
            @click="collapsed.stashes = false; saving = !saving"
          >
            <Plus class="size-3.5" />
          </button>
        </div>

        <div v-if="!collapsed.stashes" class="tree-children mt-0.5 space-y-1">
          <form
            v-if="saving"
            class="my-1 p-2 rounded-lg border space-y-2"
            style="background: var(--bg-surface); border-color: var(--border)"
            @submit.prevent="saveStash"
            @keydown.esc.stop="saving = false"
          >
            <input
              v-model="message"
              type="text"
              :disabled="blocked"
              class="field-input"
              :placeholder="t('gitStashMsgPlaceholder')"
              :aria-label="t('gitStashMsgAria')"
            />
            <label class="flex items-center gap-1.5 text-[11.5px] cursor-pointer">
              <input v-model="includeUntracked" type="checkbox" :disabled="blocked" style="accent-color: var(--accent)" />
              <span>{{ t("gitIncludeUntracked") }}</span>
            </label>
            <div class="flex gap-1.5">
              <button class="btn primary flex-1 justify-center" :disabled="!canSave">{{ t("gitStashConfirm") }}</button>
              <button type="button" class="btn bordered" @click="saving = false">{{ t("cancel") }}</button>
            </div>
          </form>

          <p v-if="!refs.stashes.length" class="px-2 py-1 text-[11.5px] muted">{{ t("gitNoStashes") }}</p>

          <div
            v-for="stash in refs.stashes"
            :key="stash.selector"
            class="stash-card rounded-md transition-colors"
            :class="{ 'ref-selected': selectedStash === stash.id }"
            tabindex="0"
            @contextmenu="openCtx($event, { kind: 'stash', stash })"
            @keydown="openCtx($event, { kind: 'stash', stash })"
          >
            <button
              type="button"
              class="w-full text-left px-2 py-1.5"
              :disabled="disabled"
              :aria-pressed="selectedStash === stash.id"
              :title="`${stash.selector} · ${stash.date}\n${stash.subject}`"
              @click="emit('preview', stash)"
            >
              <span class="flex items-center justify-between gap-1">
                <span class="truncate font-mono-code text-[11px] font-medium">{{ stash.selector }}</span>
                <span class="muted text-[10.5px] tabular-nums shrink-0">{{ stash.date.slice(0, 10) }}</span>
              </span>
              <span class="block truncate text-[12px] mt-0.5">{{ stash.subject }}</span>
            </button>
            <div v-if="selectedStash === stash.id" class="flex items-center gap-1 px-2 pb-1.5 pt-0.5">
              <button
                v-for="op in stashActions"
                :key="op.action"
                type="button"
                class="stash-op"
                :class="{ 'stash-op-danger': op.action === 'stashDrop' }"
                :disabled="blocked"
                :title="op.description"
                @click="manageStash(stash, op)"
              >
                {{ op.name }}
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- 5. Worktrees -->
      <section>
        <div class="section-header flex items-center gap-1 px-1.5 py-1 rounded-md">
          <button
            type="button"
            class="flex items-center gap-1.5 min-w-0 flex-1 text-left"
            :aria-expanded="!collapsed.worktrees"
            @click="toggleGroup('worktrees')"
          >
            <ChevronRight v-if="collapsed.worktrees" class="size-3.5 shrink-0 muted" />
            <ChevronDown v-else class="size-3.5 shrink-0 muted" />
            <FolderGit2 class="size-3.5 shrink-0 muted" />
            <span class="truncate font-semibold text-[11.5px] section-title">{{ t("gitWorktrees") }}</span>
          </button>
          <span class="count-badge tabular-nums">{{ worktrees?.length ?? 0 }}</span>
          <button
            type="button"
            class="icon"
            :disabled="blocked || !status.head"
            :aria-expanded="creatingWorktree"
            :title="t('gitAddWorktree')"
            :aria-label="t('gitAddWorktree')"
            @click="collapsed.worktrees = false; creatingWorktree = !creatingWorktree"
          >
            <Plus class="size-3.5" />
          </button>
        </div>

        <div v-if="!collapsed.worktrees || creatingWorktree" class="tree-children mt-0.5 space-y-0.5">
          <form
            v-if="creatingWorktree"
            class="my-1 p-2 rounded-lg border space-y-1.5"
            style="background: var(--bg-surface); border-color: var(--border)"
            @submit.prevent="submitNewWorktree"
            @keydown.esc.stop="creatingWorktree = false"
          >
            <div class="flex gap-1">
              <input
                v-model="newWtPath"
                type="text"
                required
                :disabled="blocked"
                class="field-input flex-1 font-mono-code"
                :placeholder="t('gitWorktreePathPlaceholder')"
              />
              <button type="button" class="btn bordered shrink-0" :title="t('browse')" @click="pickWorktreeFolder">
                <FolderOpen class="size-3.5" />
              </button>
            </div>
            <input
              v-model="newWtBranch"
              type="text"
              :disabled="blocked"
              class="field-input font-mono-code"
              :placeholder="t('gitWorktreeBranchPlaceholder')"
            />
            <label class="flex items-center gap-1.5 text-[11px] cursor-pointer">
              <input v-model="newWtCreateBranch" type="checkbox" :disabled="blocked" style="accent-color: var(--accent)" />
              <span>{{ t("gitWorktreeCreateBranch") }}</span>
            </label>
            <div class="flex gap-1.5">
              <button class="btn primary flex-1 justify-center" :disabled="blocked || !newWtPath.trim()">
                {{ t("add") }}
              </button>
              <button type="button" class="btn bordered" @click="creatingWorktree = false">{{ t("cancel") }}</button>
            </div>
          </form>

          <p v-if="!worktrees?.length" class="px-2 py-1 text-[11.5px] muted">{{ t("gitNone") }}</p>
          <div
            v-for="wt in worktrees"
            :key="wt.path"
            class="ref-row flex items-center gap-1 px-1.5 py-0.5 rounded-md transition-colors"
            :class="{ 'ref-current': wt.path === currentPath }"
            tabindex="0"
            @contextmenu="openCtx($event, { kind: 'worktree', worktree: wt })"
            @keydown="openCtx($event, { kind: 'worktree', worktree: wt })"
          >
            <button
              type="button"
              class="flex items-center gap-1.5 min-w-0 flex-1 text-left py-0.5"
              :title="`${wt.path}${wt.branch ? ' · ' + wt.branch : ''}`"
              @click="wt.path !== currentPath && emit('openWorktree', wt.path)"
            >
              <Check v-if="wt.path === currentPath" class="size-3.5 shrink-0" style="color: var(--accent)" />
              <Folder v-else class="size-3 shrink-0 opacity-50" />
              <span class="min-w-0 flex-1 leading-tight">
                <span class="block truncate text-[12px]">{{ wt.branch || shortFolderName(wt.path) }}</span>
                <span class="block truncate text-[10px] muted font-mono-code">{{ shortFolderName(wt.path) }}</span>
              </span>
              <span v-if="wt.isMain" class="text-[10px] px-1 rounded muted" style="background: var(--bg-hover)">
                {{ t("gitMainWorktree") }}
              </span>
            </button>
            <div v-if="!wt.isMain" class="row-actions items-center gap-0.5 shrink-0">
              <button
                type="button"
                class="icon danger"
                :disabled="blocked"
                :title="t('gitRemoveWorktreeEllipsis')"
                @click="confirmRemoveWorktree(wt)"
              >
                <Trash2 class="size-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- 6. Remotes Config -->
      <section>
        <div class="section-header flex items-center gap-1 px-1.5 py-1 rounded-md">
          <button
            type="button"
            class="flex items-center gap-1.5 min-w-0 flex-1 text-left"
            :aria-expanded="!collapsed.remoteConfigs"
            @click="toggleGroup('remoteConfigs')"
          >
            <ChevronRight v-if="collapsed.remoteConfigs" class="size-3.5 shrink-0 muted" />
            <ChevronDown v-else class="size-3.5 shrink-0 muted" />
            <Globe class="size-3.5 shrink-0 muted" />
            <span class="truncate font-semibold text-[11.5px] section-title">{{ t("gitRemotes") }}</span>
          </button>
          <span class="count-badge tabular-nums">{{ remotes?.length ?? 0 }}</span>
          <button
            type="button"
            class="icon"
            :disabled="blocked"
            :title="t('gitAddRemote')"
            :aria-label="t('gitAddRemote')"
            @click="startAddRemote"
          >
            <Plus class="size-3.5" />
          </button>
        </div>

        <div v-if="!collapsed.remoteConfigs || remoteEditor" class="tree-children mt-0.5 space-y-0.5">
          <form
            v-if="remoteEditor"
            class="my-1 p-2 rounded-lg border space-y-1.5"
            style="background: var(--bg-surface); border-color: var(--border)"
            @submit.prevent="submitRemoteEditor"
            @keydown.esc.stop="remoteEditor = null"
          >
            <input
              v-model="remoteEditor.name"
              type="text"
              required
              :disabled="blocked || remoteEditor.mode === 'setUrl'"
              class="field-input font-mono-code"
              :placeholder="t('gitRemoteNamePlaceholder')"
            />
            <input
              v-model="remoteEditor.url"
              type="text"
              required
              :disabled="blocked"
              class="field-input font-mono-code"
              :placeholder="t('gitRemoteUrlPlaceholder')"
            />
            <div class="flex gap-1.5">
              <button class="btn primary flex-1 justify-center" :disabled="blocked || !remoteEditor.name.trim() || !remoteEditor.url.trim()">
                {{ t("save") }}
              </button>
              <button type="button" class="btn bordered" @click="remoteEditor = null">{{ t("cancel") }}</button>
            </div>
          </form>

          <p v-if="!remotes?.length" class="px-2 py-1 text-[11.5px] muted">{{ t("gitNone") }}</p>
          <div
            v-for="r in remotes"
            :key="r.name"
            class="ref-row flex items-center gap-1 px-1.5 py-0.5 rounded-md transition-colors"
            tabindex="0"
            @contextmenu="openCtx($event, { kind: 'remoteConfig', remote: r })"
            @keydown="openCtx($event, { kind: 'remoteConfig', remote: r })"
          >
            <div class="min-w-0 flex-1 py-0.5 leading-tight" :title="r.fetchUrl">
              <div class="truncate text-[12px] font-medium">{{ r.name }}</div>
              <div class="truncate text-[10px] muted font-mono-code">{{ r.fetchUrl }}</div>
            </div>
            <div class="row-actions items-center gap-0.5 shrink-0">
              <button
                type="button"
                class="icon"
                :disabled="blocked"
                :title="t('gitEditRemoteUrl')"
                @click="startEditRemote(r)"
              >
                <Pencil class="size-3.5" />
              </button>
              <button
                type="button"
                class="icon danger"
                :disabled="blocked"
                :title="t('gitRemoveRemoteEllipsis')"
                @click="confirmRemoveRemote(r.name)"
              >
                <Trash2 class="size-3.5" />
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- Context Menu for Branches / Remotes / Tags / Stashes -->
    <ContextMenu
      :open="!!ctxMenu"
      :anchor="ctxMenu?.anchor ?? null"
      :keyboard="ctxMenu?.keyboard ?? false"
      :label="t('contextMenuLabel')"
      @close="ctxMenu = null"
    >
      <template v-if="ctxMenu">
        <template v-if="ctxMenu.kind === 'head'">
          <div
            class="px-3 py-1 text-[11px] font-mono-code truncate"
            role="presentation"
            style="color: var(--text-muted)"
          >
            {{ ctxMenu.name }}
          </div>
          <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
          <ContextMenuItem
            v-if="ctxMenu.name !== status.branch"
            :disabled="blocked"
            @click="runCtxAction((ctx) => ctx.kind === 'head' && switchTo(ctx.name, () => emit('switch', ctx.name)))"
          >
            <ArrowRightLeft class="size-3.5 shrink-0 muted" />
            <span>{{ t("gitSwitchToBranch") }}</span>
          </ContextMenuItem>
          <ContextMenuItem
            :disabled="disabled"
            @click="runCtxAction((ctx) => ctx.kind === 'head' && emit('selectRef', `refs/heads/${ctx.name}`))"
          >
            <History class="size-3.5 shrink-0 muted" />
            <span>{{ t("gitShowCommitHistory") }}</span>
          </ContextMenuItem>
          <template v-if="ctxMenu.name !== status.branch && status.branch">
            <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
            <ContextMenuItem
              :disabled="!canIntegrate"
              @click="integrateBranch('merge', `refs/heads/${ctxMenu.name}`, ctxMenu.name)"
            >
              <GitMerge class="size-3.5 shrink-0 muted" />
              <span class="truncate">{{ t("gitMergeInto", { branch: status.branch }) }}</span>
            </ContextMenuItem>
            <ContextMenuItem
              :disabled="!canIntegrate"
              @click="integrateBranch('rebase', `refs/heads/${ctxMenu.name}`, ctxMenu.name)"
            >
              <GitPullRequestArrow class="size-3.5 shrink-0 muted" />
              <span class="truncate">{{ t("gitRebaseOntoThis", { branch: status.branch }) }}</span>
            </ContextMenuItem>
          </template>
          <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
          <ContextMenuItem :disabled="blocked" @click="editBranch('heads', ctxMenu.name)">
            <Pencil class="size-3.5 shrink-0 muted" />
            <span>{{ t("gitRenameBranchEllipsis") }}</span>
          </ContextMenuItem>
          <ContextMenuItem @click="copyText(ctxMenu.name)">
            <Copy class="size-3.5 shrink-0 muted" />
            <span>{{ t("gitCopyBranchName") }}</span>
          </ContextMenuItem>
          <ContextMenuItem
            v-if="ctxMenu.name !== status.branch"
            class="text-danger"
            :disabled="blocked"
            @click="deleteBranch(ctxMenu.name)"
          >
            <Trash2 class="size-3.5 shrink-0" />
            <span>{{ t("gitDeleteMergedBranchEllipsis") }}</span>
          </ContextMenuItem>
        </template>

        <template v-else-if="ctxMenu.kind === 'remote'">
          <div
            class="px-3 py-1 text-[11px] font-mono-code truncate"
            role="presentation"
            style="color: var(--text-muted)"
          >
            {{ ctxMenu.full }}
          </div>
          <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
          <ContextMenuItem
            :disabled="blocked"
            @click="collapsed.remotes = false; editBranch('remotes', ctxMenu.full)"
          >
            <GitBranchPlus class="size-3.5 shrink-0 muted" />
            <span>{{ t("gitCheckoutTrackLocally") }}</span>
          </ContextMenuItem>
          <ContextMenuItem
            :disabled="disabled"
            @click="emit('selectRef', `refs/remotes/${ctxMenu.full}`)"
          >
            <History class="size-3.5 shrink-0 muted" />
            <span>{{ t("gitShowCommitHistory") }}</span>
          </ContextMenuItem>
          <template v-if="status.branch">
            <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
            <ContextMenuItem
              :disabled="!canIntegrate"
              @click="integrateBranch('merge', `refs/remotes/${ctxMenu.full}`, ctxMenu.full)"
            >
              <GitMerge class="size-3.5 shrink-0 muted" />
              <span class="truncate">{{ t("gitMergeInto", { branch: status.branch }) }}</span>
            </ContextMenuItem>
            <ContextMenuItem
              :disabled="!canIntegrate"
              @click="integrateBranch('rebase', `refs/remotes/${ctxMenu.full}`, ctxMenu.full)"
            >
              <GitPullRequestArrow class="size-3.5 shrink-0 muted" />
              <span class="truncate">{{ t("gitRebaseOntoThis", { branch: status.branch }) }}</span>
            </ContextMenuItem>
          </template>
          <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
          <ContextMenuItem @click="copyText(ctxMenu.full)">
            <Copy class="size-3.5 shrink-0 muted" />
            <span>{{ t("gitCopyRemoteBranchName") }}</span>
          </ContextMenuItem>
        </template>

        <template v-else-if="ctxMenu.kind === 'tag'">
          <div
            class="px-3 py-1 text-[11px] font-mono-code truncate"
            role="presentation"
            style="color: var(--text-muted)"
          >
            {{ ctxMenu.name }}
          </div>
          <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
          <ContextMenuItem
            :disabled="disabled"
            @click="emit('selectRef', `refs/tags/${ctxMenu.name}`)"
          >
            <History class="size-3.5 shrink-0 muted" />
            <span>{{ t("gitShowCommitHistory") }}</span>
          </ContextMenuItem>
          <ContextMenuItem
            :disabled="blocked"
            @click="emit('tagOp', { op: 'push', name: ctxMenu.name })"
          >
            <ArrowUp class="size-3.5 shrink-0 muted" />
            <span>{{ t("gitPushTag") }}</span>
          </ContextMenuItem>
          <ContextMenuItem @click="copyText(ctxMenu.name)">
            <Copy class="size-3.5 shrink-0 muted" />
            <span>{{ t("gitCopyTagName") }}</span>
          </ContextMenuItem>
          <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
          <ContextMenuItem class="text-danger" :disabled="blocked" @click="confirmDeleteTag(ctxMenu.name)">
            <Trash2 class="size-3.5 shrink-0" />
            <span>{{ t("gitDeleteTagEllipsis") }}</span>
          </ContextMenuItem>
        </template>

        <template v-else-if="ctxMenu.kind === 'remoteConfig'">
          <div
            class="px-3 py-1 text-[11px] font-mono-code truncate"
            role="presentation"
            style="color: var(--text-muted)"
          >
            {{ ctxMenu.remote.name }}
          </div>
          <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
          <ContextMenuItem :disabled="blocked" @click="startEditRemote(ctxMenu.remote)">
            <Pencil class="size-3.5 shrink-0 muted" />
            <span>{{ t("gitEditRemoteUrl") }}</span>
          </ContextMenuItem>
          <ContextMenuItem @click="copyText(ctxMenu.remote.fetchUrl)">
            <Copy class="size-3.5 shrink-0 muted" />
            <span>{{ t("copyUrl") }}</span>
          </ContextMenuItem>
          <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
          <ContextMenuItem
            class="text-danger"
            :disabled="blocked"
            @click="confirmRemoveRemote(ctxMenu.remote.name)"
          >
            <Trash2 class="size-3.5 shrink-0" />
            <span>{{ t("gitRemoveRemoteEllipsis") }}</span>
          </ContextMenuItem>
        </template>

        <template v-else-if="ctxMenu.kind === 'worktree'">
          <div
            class="px-3 py-1 text-[11px] font-mono-code truncate"
            role="presentation"
            style="color: var(--text-muted)"
          >
            {{ shortFolderName(ctxMenu.worktree.path) }}
          </div>
          <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
          <ContextMenuItem
            v-if="ctxMenu.worktree.path !== currentPath"
            @click="emit('openWorktree', ctxMenu.worktree.path)"
          >
            <FolderGit2 class="size-3.5 shrink-0 muted" />
            <span>{{ t("gitOpenInWhimbrel") }}</span>
          </ContextMenuItem>
          <ContextMenuItem @click="api.revealInFinder(ctxMenu.worktree.path).catch(store.handleError)">
            <FolderOpen class="size-3.5 shrink-0 muted" />
            <span>{{ t("revealInFinder") }}</span>
          </ContextMenuItem>
          <ContextMenuItem @click="api.openInTerminal(ctxMenu.worktree.path).catch(store.handleError)">
            <TerminalSquare class="size-3.5 shrink-0 muted" />
            <span>{{ t("openInTerminal") }}</span>
          </ContextMenuItem>
          <template v-if="!ctxMenu.worktree.isMain">
            <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
            <ContextMenuItem
              class="text-danger"
              :disabled="blocked"
              @click="confirmRemoveWorktree(ctxMenu.worktree)"
            >
              <Trash2 class="size-3.5 shrink-0" />
              <span>{{ t("gitRemoveWorktreeEllipsis") }}</span>
            </ContextMenuItem>
          </template>
        </template>

        <template v-else-if="ctxMenu.kind === 'stash'">
          <div
            class="px-3 py-1 text-[11px] font-mono-code truncate"
            role="presentation"
            style="color: var(--text-muted)"
          >
            {{ ctxMenu.stash.selector }}
          </div>
          <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
          <ContextMenuItem :disabled="disabled" @click="emit('preview', ctxMenu.stash)">
            <Eye class="size-3.5 shrink-0 muted" />
            <span>{{ t("gitPreviewStashDiff") }}</span>
          </ContextMenuItem>
          <div class="my-1 border-t" role="separator" style="border-color: var(--border-subtle)" />
          <ContextMenuItem
            v-for="op in stashActions"
            :key="op.action"
            :class="{ 'text-danger': op.action === 'stashDrop' }"
            :disabled="blocked"
            @click="manageStash(ctxMenu.stash, op)"
          >
            <Trash2 v-if="op.action === 'stashDrop'" class="size-3.5 shrink-0" />
            <Archive v-else class="size-3.5 shrink-0 muted" />
            <span>{{ op.name }}…</span>
          </ContextMenuItem>
        </template>
      </template>
    </ContextMenu>
  </div>
</template>

<style scoped>
.refs { background: transparent; color: var(--text-secondary); }
.muted { color: var(--text-muted); font-weight: 400; }
.search-box {
  background: var(--bg-surface);
  border-color: var(--border);
}
.search-box:focus-within {
  border-color: var(--accent);
}
.section-header:hover,
.remote-header:hover {
  background: var(--bg-hover);
}
.section-title {
  color: var(--text-primary);
  letter-spacing: 0.01em;
}
.count-badge {
  font-size: 10.5px;
  color: var(--text-muted);
  padding: 0 5px;
  border-radius: 999px;
  background: var(--bg-hover);
}
.tree-children {
  margin-left: 11px;
  padding-left: 8px;
  border-left: 1px solid var(--border);
}
.tree-children-sub {
  margin-left: 10px;
  padding-left: 8px;
  border-left: 1px solid var(--border-subtle);
}
.ref-row:hover, .stash-card:hover {
  background: var(--bg-hover);
}
.ref-current {
  color: var(--text-primary);
  font-weight: 600;
}
.ref-selected, .ref-selected:hover {
  background: var(--bg-selected);
  color: var(--accent);
}
.row-actions {
  display: none;
}
.ref-row:hover .row-actions,
.ref-row:focus-within .row-actions {
  display: flex;
}
.icon {
  flex-shrink: 0;
  padding: 3px;
  border-radius: 5px;
  color: var(--text-muted);
}
.icon:enabled:hover {
  background: rgba(0, 0, 0, 0.08);
  color: var(--text-primary);
}
:global(.dark) .icon:enabled:hover {
  background: rgba(255, 255, 255, 0.1);
}
.icon.danger:enabled:hover {
  background: rgba(239, 68, 68, 0.14);
  color: var(--danger);
}
.field-input {
  width: 100%;
  padding: 4px 7px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--bg-window);
  color: var(--text-primary);
  outline: none;
}
.field-input:focus {
  border-color: var(--accent);
}
.btn {
  display: inline-flex;
  align-items: center;
  padding: 4px 8px;
  border-radius: 6px;
  font-weight: 500;
}
.btn.bordered {
  border: 1px solid var(--border);
}
.btn.primary {
  background: var(--accent);
  color: var(--accent-fg);
}
.stash-op {
  padding: 2px 7px;
  border-radius: 5px;
  font-size: 11px;
  font-weight: 500;
  border: 1px solid var(--border);
  background: var(--bg-surface);
  color: var(--text-primary);
}
.stash-op:enabled:hover {
  border-color: var(--accent);
  color: var(--accent);
}
.stash-op-danger:enabled:hover {
  border-color: var(--danger);
  color: var(--danger);
}
button:disabled { opacity: 0.45; }
</style>