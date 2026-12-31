<script setup lang="ts">
import { inject } from "vue";
import {
  Archive, ArrowRightLeft, ArrowUp, Copy, Eye, FolderGit2, FolderOpen, GitBranchPlus, GitMerge,
  GitPullRequestArrow, History, Pencil, TerminalSquare, Trash2,
} from "lucide-vue-next";
import { api } from "@/lib/tauri";
import { useI18n } from "@/lib/i18n";
import { useWorkspaceStore } from "@/stores/workspace";
import ContextMenu from "./ContextMenu.vue";
import ContextMenuItem from "./ContextMenuItem.vue";
import { GIT_REFS_PANEL_KEY, type GitRefsPanelContext } from "./useGitRefsPanel";

const emit = defineEmits<{
  close: [];
  switch: [branch: string];
  selectRef: [refName: string];
  tagOp: [payload: { op: "create" | "delete" | "push"; name: string; commit?: string; message?: string }];
  openWorktree: [worktreePath: string];
  preview: [stash: import("@/lib/git").GitStash];
}>();

const store = useWorkspaceStore();
const { t } = useI18n();
const {
  ctxMenu,
  collapsed,
  status,
  disabled,
  blocked,
  canIntegrate,
  currentPath,
  stashActions,
  switchTo,
  editBranch,
  deleteBranch,
  copyText,
  integrateBranch,
  confirmDeleteTag,
  startEditRemote,
  confirmRemoveRemote,
  confirmRemoveWorktree,
  manageStash,
  shortFolderName,
  runCtxAction,
} = inject(GIT_REFS_PANEL_KEY) as GitRefsPanelContext;
</script>

<template>
  <!-- Context Menu for Branches / Remotes / Tags / Stashes -->
  <ContextMenu
    :open="!!ctxMenu"
    :anchor="ctxMenu?.anchor ?? null"
    :keyboard="ctxMenu?.keyboard ?? false"
    :label="t('contextMenuLabel')"
    @close="emit('close')"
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
</template>
