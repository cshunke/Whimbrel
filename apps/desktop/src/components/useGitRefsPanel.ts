import { computed, nextTick, onUnmounted, ref, type ComputedRef, type Ref } from "vue";
import { open } from "@tauri-apps/plugin-dialog";
import type { GitManageRequest, GitRefs, GitRemote, GitStash, GitStatus, GitWorktree } from "@/lib/git";
import { groupRemoteBranches } from "@/lib/gitRefs";
import {
  contextMenuOpenSource,
  isContextMenuKeyEvent,
  type ContextMenuOpenSource,
} from "@/lib/contextMenu";
import { api } from "@/lib/tauri";
import { useI18n } from "@/lib/i18n";
import { useWorkspaceStore } from "@/stores/workspace";

export interface GitRefsPanelProps {
  refs: GitRefs;
  status: GitStatus;
  remotes?: GitRemote[];
  worktrees?: GitWorktree[];
  currentPath?: string;
  disabled: boolean;
  selectedStash: string | null;
  activeRef?: string;
}

export interface GitRefsPanelEmits {
  manage: [request: GitManageRequest];
  switch: [branch: string];
  create: [branch: string];
  preview: [stash: GitStash];
  selectRef: [refName: string];
  tagOp: [payload: { op: "create" | "delete" | "push"; name: string; commit?: string; message?: string }];
  remoteOp: [payload: { op: "add" | "remove" | "setUrl"; name: string; url?: string }];
  worktreeOp: [payload: { op: "add" | "remove"; worktreePath: string; branch?: string; createBranch?: boolean }];
  openWorktree: [worktreePath: string];
}

export type GitRefsPanelEmit = <K extends keyof GitRefsPanelEmits>(
  event: K,
  ...args: GitRefsPanelEmits[K]
) => void;

type RefCtxItem =
  | { kind: "head"; name: string }
  | { kind: "remote"; full: string; short: string }
  | { kind: "tag"; name: string }
  | { kind: "stash"; stash: GitStash }
  | { kind: "remoteConfig"; remote: GitRemote }
  | { kind: "worktree"; worktree: GitWorktree };
export type RefCtx = RefCtxItem & ContextMenuOpenSource;

export function useGitRefsPanel(props: GitRefsPanelProps, emit: GitRefsPanelEmit) {
  const store = useWorkspaceStore();
  const { t } = useI18n();

  const search = ref("");
  const collapsed = ref<Record<string, boolean>>({
    heads: false,
    remotes: true,
    tags: true,
    stashes: false,
    remoteConfigs: true,
    worktrees: true,
  });
  const collapsedRemotes = ref<Record<string, boolean>>({});
  const expandedAll = ref<Record<string, boolean>>({});
  const LIMIT = 60;

  const hasSearch = computed(() => search.value.trim().length > 0);
  const isCollapsed = (kind: string) => !hasSearch.value && Boolean(collapsed.value[kind]);
  function toggleGroup(kind: string) {
    collapsed.value = { ...collapsed.value, [kind]: !collapsed.value[kind] };
  }
  const isRemoteCollapsed = (remote: string) => !hasSearch.value && Boolean(collapsedRemotes.value[remote]);
  function toggleRemote(remote: string) {
    collapsedRemotes.value = { ...collapsedRemotes.value, [remote]: !collapsedRemotes.value[remote] };
  }
  const visibleList = <T>(key: string, list: readonly T[]) =>
    expandedAll.value[key] ? list : list.slice(0, hasSearch.value ? 120 : LIMIT);

  const matches = (name: string) => name.toLowerCase().includes(search.value.trim().toLowerCase());

  const localBranches = computed(() => props.refs.local.filter(matches));
  const filteredRemotes = computed(() => props.refs.remote.filter(matches));
  const remoteGroups = computed(() => groupRemoteBranches(filteredRemotes.value));
  const tags = computed(() => props.refs.tags.filter(matches));

  const blocked = computed(() => props.disabled || !!props.refs.operation || props.status.files.some((file) => file.conflicted));
  let disposed = false;
  onUnmounted(() => { disposed = true; });

  function confirm(title: string, description: string, confirmLabel: string, run: () => void, danger = false) {
    const { refs, status } = props;
    store.askConfirm({
      title,
      description,
      confirmLabel,
      danger,
      onConfirm: () => {
        if (disposed) return;
        if (props.disabled || refs !== props.refs || status !== props.status) {
          store.notify("error", t("gitRepoChangedReview"));
          return;
        }
        run();
      },
    });
  }

  function switchTo(name: string, run: () => void) {
    if (!props.status.files.length) return run();
    confirm(
      t("gitSwitchToTitle", { name }),
      t("gitSwitchToDesc"),
      t("gitSwitchConfirm"),
      run
    );
  }

  const editor = ref<{ kind: "heads" | "remotes"; target: string } | null>(null);
  const branchName = ref("");
  const branchInput = ref<HTMLInputElement | null>(null);
  const duplicate = computed(() => props.refs.local.includes(branchName.value.trim()));
  const branchAction = computed(() =>
    editor.value?.kind === "remotes"
      ? t("gitTrackAndSwitch")
      : editor.value?.target
        ? t("gitRename")
        : t("gitCreateAndSwitch")
  );

  function editBranch(kind: "heads" | "remotes", target = "") {
    editor.value = { kind, target };
    branchName.value = kind === "remotes" ? target.slice(target.indexOf("/") + 1) : target;
    nextTick(() => branchInput.value?.select());
  }

  function submitBranch() {
    const value = branchName.value.trim();
    if (!editor.value || !value || duplicate.value || blocked.value) return;
    const { kind, target } = editor.value;
    if (kind === "heads" && target) {
      emit("manage", { action: "renameBranch", target, value });
      editor.value = null;
      return;
    }
    switchTo(value, () => {
      if (target) emit("manage", { action: "trackBranch", target, value });
      else emit("create", value);
      editor.value = null;
      search.value = "";
    });
  }

  function deleteBranch(target: string) {
    if (target === props.status.branch || blocked.value) return;
    confirm(
      t("gitDeleteBranchTitle"),
      t("gitDeleteBranchDesc", { name: target }),
      t("gitDeleteConfirm"),
      () => emit("manage", { action: "deleteBranch", target }),
      true
    );
  }

  const saving = ref(false);
  const message = ref("");
  const includeUntracked = ref(false);
  const canSave = computed(
    () =>
      !blocked.value &&
      !!props.status.head &&
      props.status.files.some((file) => includeUntracked.value || (file.index !== "?" && file.worktree !== "?"))
  );
  function saveStash() {
    if (!canSave.value) return;
    const target = includeUntracked.value ? "all" : "tracked";
    const value = message.value.trim();
    confirm(
      t("gitStashChangesTitle"),
      target === "all" ? t("gitStashAllDesc") : t("gitStashTrackedDesc"),
      t("gitStashConfirm"),
      () => {
        emit("manage", { action: "stashSave", target, value });
        saving.value = false;
        message.value = "";
        includeUntracked.value = false;
      }
    );
  }

  const stashActions = computed(() => [
    { action: "stashApply", name: t("gitStashApply"), description: t("gitStashApplyDesc") },
    { action: "stashPop", name: t("gitStashPop"), description: t("gitStashPopDesc") },
    { action: "stashDrop", name: t("gitStashDrop"), description: t("gitStashDropDesc") },
  ] as const);

  function manageStash(stash: GitStash, op: (typeof stashActions.value)[number]) {
    confirm(
      t("gitStashOpTitle", { op: op.name, selector: stash.selector }),
      `${stash.subject}\n\n${op.description}`,
      op.name,
      () => emit("manage", { action: op.action, target: stash.id, value: stash.selector }),
      op.action !== "stashApply"
    );
  }

  // Inline forms for Tag, Remote, Worktree
  const creatingTag = ref(false);
  const newTagName = ref("");
  const newTagMsg = ref("");
  function submitNewTag() {
    const name = newTagName.value.trim();
    if (!name || blocked.value) return;
    emit("tagOp", { op: "create", name, message: newTagMsg.value.trim() || undefined });
    creatingTag.value = false;
    newTagName.value = "";
    newTagMsg.value = "";
  }
  function confirmDeleteTag(name: string) {
    confirm(
      t("gitDeleteTagTitle"),
      t("gitDeleteTagDesc", { name }),
      t("gitDeleteConfirm"),
      () => emit("tagOp", { op: "delete", name }),
      true
    );
  }

  const remoteEditor = ref<{ mode: "add" | "setUrl"; name: string; url: string } | null>(null);
  function startAddRemote() {
    collapsed.value = { ...collapsed.value, remoteConfigs: false };
    remoteEditor.value = { mode: "add", name: "", url: "" };
  }
  function startEditRemote(r: GitRemote) {
    collapsed.value = { ...collapsed.value, remoteConfigs: false };
    remoteEditor.value = { mode: "setUrl", name: r.name, url: r.fetchUrl };
  }
  function submitRemoteEditor() {
    const ed = remoteEditor.value;
    if (!ed || !ed.name.trim() || !ed.url.trim() || blocked.value) return;
    emit("remoteOp", { op: ed.mode, name: ed.name.trim(), url: ed.url.trim() });
    remoteEditor.value = null;
  }
  function confirmRemoveRemote(name: string) {
    confirm(
      t("gitRemoveRemoteTitle"),
      t("gitRemoveRemoteDesc", { name }),
      t("gitDeleteConfirm"),
      () => emit("remoteOp", { op: "remove", name }),
      true
    );
  }

  const creatingWorktree = ref(false);
  const newWtPath = ref("");
  const newWtBranch = ref("");
  const newWtCreateBranch = ref(true);
  async function pickWorktreeFolder() {
    const selected = await open({ directory: true, multiple: false, title: t("selectFolder") });
    if (typeof selected === "string" && selected) {
      newWtPath.value = selected;
    }
  }
  function submitNewWorktree() {
    const worktreePath = newWtPath.value.trim();
    if (!worktreePath || blocked.value) return;
    emit("worktreeOp", {
      op: "add",
      worktreePath,
      branch: newWtBranch.value.trim() || undefined,
      createBranch: newWtCreateBranch.value,
    });
    creatingWorktree.value = false;
    newWtPath.value = "";
    newWtBranch.value = "";
  }
  function confirmRemoveWorktree(wt: GitWorktree) {
    if (wt.isMain) return;
    confirm(
      t("gitRemoveWorktreeTitle"),
      t("gitRemoveWorktreeDesc", { path: wt.path }),
      t("gitDeleteConfirm"),
      () => emit("worktreeOp", { op: "remove", worktreePath: wt.path }),
      true
    );
  }
  function shortFolderName(fullPath: string): string {
    const clean = fullPath.replace(/\/+$/, "");
    const idx = clean.lastIndexOf("/");
    return idx >= 0 ? clean.slice(idx + 1) : fullPath;
  }

  const ctxMenu = ref<RefCtx | null>(null);
  const dirtyTracked = computed(() => props.status.files.some((file) => file.index !== "?"));
  const canIntegrate = computed(
    () => !blocked.value && !dirtyTracked.value && Boolean(props.status.head) && Boolean(props.status.branch)
  );

  function openCtx(event: MouseEvent | KeyboardEvent, item: RefCtxItem) {
    if (event instanceof KeyboardEvent && !isContextMenuKeyEvent(event)) return;
    event.preventDefault();
    event.stopPropagation();
    ctxMenu.value = { ...item, ...contextMenuOpenSource(event) };
  }

  function runCtxAction(fn: (ctx: RefCtx) => void) {
    const ctx = ctxMenu.value;
    if (!ctx) return;
    fn(ctx);
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      store.notify("success", t("copiedToClipboard"));
    } catch (error) {
      store.handleError(error);
    }
  }

  function integrateBranch(action: "merge" | "rebase", refFull: string, displayName: string) {
    const { head, branch } = props.status;
    if (!head || !branch || !canIntegrate.value) return;
    const isMerge = action === "merge";
    confirm(
      isMerge
        ? t("gitMergeConfirmTitle", { source: displayName, branch })
        : t("gitRebaseConfirmTitle", { branch, source: displayName }),
      isMerge ? t("gitMergeFfDesc") : t("gitRebaseDesc", { branch, source: displayName }),
      isMerge ? t("gitMerge") : t("gitRebase"),
      () => emit("manage", { action, target: refFull, expectedHead: head }),
      !isMerge
    );
  }

  return {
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
  };
}

export const GIT_REFS_PANEL_KEY = Symbol("git-refs-panel");

export interface GitRefsPanelContext {
  ctxMenu: Ref<RefCtx | null>;
  collapsed: Ref<Record<string, boolean>>;
  status: ComputedRef<GitStatus>;
  disabled: ComputedRef<boolean>;
  blocked: ComputedRef<boolean>;
  canIntegrate: ComputedRef<boolean>;
  currentPath: ComputedRef<string | undefined>;
  stashActions: ComputedRef<readonly { action: string; name: string; description: string }[]>;
  switchTo: (name: string, run: () => void) => void;
  editBranch: (kind: "heads" | "remotes", target?: string) => void;
  deleteBranch: (target: string) => void;
  copyText: (text: string) => Promise<void>;
  integrateBranch: (action: "merge" | "rebase", refFull: string, displayName: string) => void;
  confirmDeleteTag: (name: string) => void;
  startEditRemote: (r: GitRemote) => void;
  confirmRemoveRemote: (name: string) => void;
  confirmRemoveWorktree: (wt: GitWorktree) => void;
  manageStash: (stash: GitStash, op: { action: string; name: string; description: string }) => void;
  shortFolderName: (fullPath: string) => string;
  runCtxAction: (fn: (ctx: RefCtx) => void) => void;
}
