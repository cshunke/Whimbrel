<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  Sparkles,
  X,
  Trash2,
  SquarePen,
  History,
  Maximize2,
  Minimize2,
  Send,
  Square,
  Loader2,
  Check,
  AlertCircle,
  ArrowDown,
} from "lucide-vue-next";
import { useAssistantStore } from "@/stores/assistant";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import { renderAssistantMarkdown } from "@/lib/aiMarkdown";
import { splitAiAnswer } from "@/lib/aiAnswerDetail";
import { isNearBottom } from "@/lib/assistantScroll";

const assistant = useAssistantStore();
const ws = useWorkspaceStore();
const { t } = useI18n();

const input = ref("");
const showHistory = ref(false);
const expandedDetails = ref<Record<string, boolean>>({});

watch(
  () => assistant.showPanel,
  (open) => {
    if (!open) showHistory.value = false;
  }
);

function openConversation(id: string) {
  assistant.loadConversation(id);
  showHistory.value = false;
}

function formatConversationTime(ts: number): string {
  return new Date(ts).toLocaleDateString();
}
const answerPartsById = computed(() => {
  const map: Record<string, { summary: string; detail: string }> = {};
  for (const message of assistant.messages) {
    if (message.role === "assistant" && message.content) {
      map[message.id] = splitAiAnswer(message.content);
    }
  }
  return map;
});
const streamingMessageId = computed(() =>
  assistant.busy ? assistant.messages[assistant.messages.length - 1]?.id ?? null : null
);

function answerParts(id: string) {
  if (id === streamingMessageId.value) {
    const message = assistant.messages.find((m) => m.id === id);
    return { summary: message?.content ?? "", detail: "" };
  }
  return answerPartsById.value[id] ?? { summary: "", detail: "" };
}

function isDetailExpanded(id: string): boolean {
  return Boolean(expandedDetails.value[id]);
}

function toggleDetail(id: string) {
  expandedDetails.value = {
    ...expandedDetails.value,
    [id]: !expandedDetails.value[id],
  };
}

watch(
  () => assistant.messages.length,
  (length) => {
    if (length === 0) expandedDetails.value = {};
  }
);
const scrollRef = ref<HTMLElement | null>(null);
const showJumpToLatest = computed(() => !assistant.nearBottom);

let followFrame: number | null = null;
let followQueued = false;
let scrollFrame: number | null = null;
let followAnchorTop: number | null = null;

const quickPrompts = computed(() => [
  { label: t("aiQuickSummarize"), prompt: t("aiQuickSummarize") },
  { label: t("aiQuickReview"), prompt: t("aiQuickReview") },
  { label: t("aiQuickExplain"), prompt: t("aiQuickExplain") },
  { label: t("aiQuickConflict"), prompt: t("aiQuickConflict") },
  { label: t("aiQuickCommit"), prompt: t("aiQuickCommit") },
  { label: t("aiQuickHealth"), prompt: t("aiQuickHealth") },
]);

const contextChips = computed(() => {
  const chips: string[] = [];
  if (ws.activeWc) {
    if (ws.isGit) {
      const summary = ws.workspaceSummaries[ws.activeWc.id];
      chips.push(summary?.branch ? `${ws.activeWc.name} · ${summary.branch}` : ws.activeWc.name);
      if ((summary?.changed ?? 0) > 0) {
        chips.push(t("aiContextChanged", { n: summary!.changed }));
      }
    } else {
      chips.push(`${ws.activeWc.name} · r${ws.activeWc.revision}`);
      if (ws.changedCount > 0) {
        chips.push(t("aiContextChanged", { n: ws.changedCount }));
      }
      if (ws.selectedFilePath) chips.push(ws.selectedFilePath);
      if (ws.checkedPaths.size > 0) chips.push(t("aiContextChecked", { n: ws.checkedPaths.size }));
    }
  } else {
    chips.push(t("aiAssistantNoWc"));
  }
  return chips;
});

function renderRich(text: string): string {
  return renderAssistantMarkdown(text);
}

function applyFollowScroll() {
  const el = scrollRef.value;
  if (!el || !assistant.nearBottom) return;
  el.scrollTop = el.scrollHeight;
  followAnchorTop = el.scrollTop;
}

function cancelFollowFrame() {
  if (followFrame !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(followFrame);
  }
  followFrame = null;
  followQueued = false;
}

function scheduleFollowScroll() {
  if (followQueued) return;
  followQueued = true;
  if (typeof requestAnimationFrame === "function") {
    followFrame = requestAnimationFrame(() => {
      followFrame = null;
      followQueued = false;
      applyFollowScroll();
    });
  } else {
    void nextTick(() => {
      followQueued = false;
      applyFollowScroll();
    });
  }
}

function observeScrollPosition() {
  const el = scrollRef.value;
  if (!el) return;
  assistant.noteScrollPosition(
    isNearBottom({
      scrollTop: el.scrollTop,
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
    })
  );
}

function cancelScrollObservation() {
  if (scrollFrame !== null && typeof cancelAnimationFrame === "function") {
    cancelAnimationFrame(scrollFrame);
  }
  scrollFrame = null;
}

function scheduleScrollObservation() {
  if (scrollFrame !== null) return;
  if (typeof requestAnimationFrame === "function") {
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = null;
      observeScrollPosition();
    });
  } else {
    observeScrollPosition();
  }
}

function onScroll() {
  const el = scrollRef.value;
  if (!el) return;
  // Ignore scroll events produced by our own follow scroll.
  if (followAnchorTop !== null && Math.abs(el.scrollTop - followAnchorTop) <= 1) {
    return;
  }
  // The user moved the viewport: stop any queued follow before it can drag
  // them back, then observe the new position once per frame.
  followAnchorTop = null;
  cancelFollowFrame();
  scheduleScrollObservation();
}

function jumpToLatest() {
  assistant.resumeFollow();
  cancelScrollObservation();
  cancelFollowFrame();
  const el = scrollRef.value;
  if (el) {
    el.scrollTop = el.scrollHeight;
    followAnchorTop = el.scrollTop;
  }
  scheduleFollowScroll();
}

watch(
  () => [
    assistant.messages.length,
    assistant.messages[assistant.messages.length - 1]?.content.length ?? 0,
    assistant.busy,
    assistant.pendingAction,
    assistant.error,
  ],
  () => {
    if (!assistant.nearBottom) return;
    scheduleFollowScroll();
  }
);

async function syncPanelScroll() {
  await nextTick();
  if (assistant.nearBottom) {
    scheduleFollowScroll();
  } else {
    observeScrollPosition();
  }
}

watch(
  () => assistant.showPanel,
  (open) => {
    if (open) void syncPanelScroll();
  }
);

onMounted(() => {
  if (assistant.showPanel) void syncPanelScroll();
});

onBeforeUnmount(() => {
  cancelFollowFrame();
  cancelScrollObservation();
});

function submit() {
  const text = input.value;
  if (!text.trim() || assistant.busy || assistant.pendingAction) return;
  if (assistant.send(text)) {
    input.value = "";
  }
}

function quick(prompt: string) {
  if (assistant.busy || assistant.pendingAction) return;
  assistant.send(prompt);
}

function onKeydown(e: KeyboardEvent) {
  if (e.isComposing) return;
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    submit();
  }
}


function visibleTextForAssistant(m: {
  role: string;
  content: string;
  toolCalls?: unknown[];
}): boolean {
  if (m.role === "assistant") return Boolean(m.content);
  return m.role === "user";
}
</script>

<template>
  <Transition name="ai-panel">
  <aside
    v-if="assistant.showPanel"
    class="ai-panel shrink-0 h-full border-l flex flex-col overflow-hidden"
    :style="{
      width: assistant.panelWidth + 'px',
      background: 'var(--bg-window)',
      borderColor: 'var(--border)',
    }"
  >
    <!-- Header -->
    <div
      class="relative h-10 shrink-0 px-3 border-b flex items-center justify-between gap-2"
      style="border-color: var(--border); background: var(--bg-window)"
    >
      <span class="text-xs font-semibold flex items-center gap-1.5 min-w-0">
        <Sparkles class="w-3.5 h-3.5 shrink-0" style="color: var(--accent)" />
        <span class="truncate" :title="assistant.conversationTitle || t('aiNewChat')">
          {{ assistant.conversationTitle || t("aiNewChat") }}
        </span>
      </span>
      <div class="flex items-center gap-0.5 shrink-0">
        <button
          class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
          :title="t('aiNewChat')"
          @click="assistant.newChat()"
        >
          <SquarePen class="w-3.5 h-3.5" style="color: var(--text-muted)" />
        </button>
        <button
          class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
          :title="t('aiConversationHistory')"
          :aria-expanded="showHistory"
          @click="showHistory = !showHistory"
        >
          <History class="w-3.5 h-3.5" style="color: var(--text-muted)" />
        </button>
        <button
          class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
          :title="t('aiAssistantClear')"
          @click="assistant.clearChat()"
        >
          <Trash2 class="w-3.5 h-3.5" style="color: var(--text-muted)" />
        </button>
        <button
          class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
          :title="t(assistant.panelExpanded ? 'aiCollapsePanel' : 'aiExpandPanel')"
          @click="assistant.togglePanelWidth()"
        >
          <Minimize2 v-if="assistant.panelExpanded" class="w-3.5 h-3.5" style="color: var(--text-muted)" />
          <Maximize2 v-else class="w-3.5 h-3.5" style="color: var(--text-muted)" />
        </button>
        <button
          class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
          @click="assistant.showPanel = false"
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <div v-if="showHistory" class="fixed inset-0 z-40" @click="showHistory = false" />
      <div
        v-if="showHistory"
        class="absolute right-2 top-full mt-1 z-50 w-72 max-h-80 overflow-y-auto rounded-lg border shadow-xl p-1"
        style="background: var(--bg-surface); border-color: var(--border)"
      >
        <div
          v-if="assistant.conversations.length === 0"
          class="px-2 py-4 text-center text-[11px]"
          style="color: var(--text-muted)"
        >
          {{ t("aiConversationHistoryEmpty") }}
        </div>
        <div
          v-for="conv in assistant.conversations"
          :key="conv.id"
          class="flex items-center gap-1 rounded-md px-1"
          :style="conv.id === assistant.activeConversationId ? 'background: var(--bg-selected)' : ''"
        >
          <button
            type="button"
            class="flex-1 min-w-0 text-left px-1.5 py-1.5 text-[11.5px]"
            @click="openConversation(conv.id)"
          >
            <div class="truncate font-medium">{{ conv.title || t("aiNewChat") }}</div>
            <div class="text-[10px] tabular-nums" style="color: var(--text-muted)">
              {{ formatConversationTime(conv.updatedAt) }}
            </div>
          </button>
          <button
            type="button"
            class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
            :title="t('aiDeleteConversation')"
            @click.stop="assistant.deleteConversation(conv.id)"
          >
            <Trash2 class="w-3 h-3" style="color: var(--text-muted)" />
          </button>
        </div>
      </div>
    </div>

    <!-- Context chips -->
    <div
      class="px-3 py-1.5 border-b flex items-center gap-1.5 overflow-x-auto shrink-0"
      style="border-color: var(--border-subtle); background: var(--bg-subtle)"
    >
      <span
        v-for="(chip, i) in contextChips"
        :key="i"
        class="px-1.5 py-0.5 rounded text-[10px] font-mono-code whitespace-nowrap"
        style="background: var(--bg-surface); color: var(--text-secondary); border: 1px solid var(--border-subtle)"
      >
        {{ chip }}
      </span>
    </div>

    <!-- Messages -->
    <div class="relative flex-1 min-h-0">
      <div
        ref="scrollRef"
        class="h-full overflow-y-auto px-3 py-3 space-y-3"
        @scroll.passive="onScroll"
      >
        <div
          v-if="assistant.messages.length === 0"
          class="h-full flex flex-col items-center justify-center gap-2 text-center px-4"
          style="color: var(--text-muted)"
        >
          <Sparkles class="w-7 h-7 opacity-40" style="color: var(--accent)" />
          <div class="text-xs leading-relaxed">{{ t("aiAssistantEmpty") }}</div>
        </div>

        <template v-for="m in assistant.messages" :key="m.id">
          <!-- Hidden tool request assistant bubble with no text omitted -->
          <template v-if="visibleTextForAssistant(m)">
            <div
              v-if="m.role === 'user'"
              class="ml-8 px-3 py-2 rounded-2xl rounded-br-md border text-xs leading-relaxed whitespace-pre-wrap break-words"
              style="background: var(--bg-selected); border-color: var(--border-accent); color: var(--text-primary)"
            >
              {{ m.content }}
            </div>
            <div
              v-else
              class="ai-markdown text-xs leading-relaxed break-words"
              style="color: var(--text-primary)"
            >
              <div v-html="renderRich(answerParts(m.id).summary)" />
              <template v-if="answerParts(m.id).detail">
                <button
                  type="button"
                  class="mt-1 px-2 py-0.5 rounded-md border text-[10.5px] font-medium hover:bg-black/5 dark:hover:bg-white/5"
                  style="border-color: var(--border); color: var(--accent)"
                  @click="toggleDetail(m.id)"
                >
                  {{ isDetailExpanded(m.id) ? t("aiHideDetail") : t("aiShowDetail") }}
                </button>
                <div
                  v-if="isDetailExpanded(m.id)"
                  class="mt-1"
                  v-html="renderRich(answerParts(m.id).detail)"
                />
              </template>
            </div>
          </template>

          <template v-if="m.role === 'tool'">
            <div
              class="flex items-start gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] leading-snug"
              :style="
                m.toolOk
                  ? 'background: var(--bg-elevated); border-color: var(--border-subtle); color: var(--text-secondary)'
                  : 'background: rgba(239,68,68,0.08); border-color: rgba(239,68,68,0.28); color: inherit'
              "
            >
              <Check v-if="m.toolOk" class="w-3.5 h-3.5 mt-0.5 shrink-0 text-success" />
              <AlertCircle v-else class="w-3.5 h-3.5 mt-0.5 shrink-0 text-danger" />
              <span class="break-words font-mono-code text-[10.5px]" :class="m.toolOk ? '' : 'text-danger'">
                {{ m.toolSummary || m.name }}
              </span>
            </div>
          </template>
        </template>

        <!-- Thinking indicator -->
        <div
          v-if="assistant.busy"
          class="flex items-center gap-2 text-xs px-2 py-1"
          style="color: var(--text-muted)"
        >
          <Loader2 class="w-3.5 h-3.5 animate-spin" style="color: var(--accent)" />
          <span>{{ t("aiAssistantThinking") }}</span>
        </div>

        <!-- Error -->
        <div
          v-if="assistant.error"
          class="px-2.5 py-2 rounded-lg border text-[11px] text-danger whitespace-pre-wrap break-words"
          style="border-color: rgba(239, 68, 68, 0.3); background: rgba(239, 68, 68, 0.06)"
        >
          {{ assistant.error }}
        </div>
      </div>

      <button
        v-if="showJumpToLatest"
        type="button"
        class="absolute bottom-3 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full border text-[11px] font-medium shadow-sm flex items-center gap-1 whitespace-nowrap transition-colors hover:bg-black/5 dark:hover:bg-white/5"
        style="background: var(--bg-surface); border-color: var(--border); color: var(--text-secondary)"
        @click="jumpToLatest"
      >
        <ArrowDown class="w-3 h-3" />
        {{ t("aiAssistantJumpToLatest") }}
      </button>
    </div>

    <!-- Quick prompts -->
    <div
      v-if="!assistant.pendingAction"
      class="px-3 pb-2 flex flex-wrap gap-1.5 shrink-0"
    >
      <button
        v-for="q in quickPrompts"
        :key="q.label"
        class="px-2 py-1 rounded-full border text-[10.5px] transition-colors hover:bg-black/5 dark:hover:bg-white/5 disabled:opacity-40"
        style="border-color: var(--border); color: var(--text-secondary)"
        :disabled="assistant.busy"
        @click="quick(q.prompt)"
      >
        {{ q.label }}
      </button>
    </div>

    <!-- Waiting for confirmation (confirm dialog is global) -->
    <div
      v-if="assistant.pendingAction"
      class="mx-3 mb-2 px-3 py-2 rounded-xl border text-[11px] flex items-center gap-2 shrink-0"
      style="border-color: var(--border); background: var(--bg-surface); color: var(--text-secondary)"
    >
      <Loader2 class="w-3.5 h-3.5 animate-spin" style="color: var(--accent)" />
      <span>{{ t("aiConfirmWaiting") }} · {{ assistant.toolLabel(assistant.pendingAction.name) }}</span>
    </div>

    <!-- Input -->
    <div class="p-3 border-t shrink-0" style="border-color: var(--border-subtle)">
      <div
        class="rounded-xl border flex flex-col overflow-hidden transition-shadow focus-within:shadow-sm"
        style="border-color: var(--border); background: var(--bg-surface)"
      >
        <textarea
          v-model="input"
          rows="2"
          :placeholder="t('aiAssistantPlaceholder')"
          :disabled="assistant.busy || Boolean(assistant.pendingAction)"
          class="w-full px-3 pt-2.5 pb-1 text-xs outline-none resize-none bg-transparent disabled:opacity-60"
          @keydown="onKeydown"
        />
        <div class="px-2 pb-2 flex justify-end">
          <button
            v-if="assistant.busy"
            class="px-2.5 py-1 rounded-lg text-[11px] font-medium text-white flex items-center gap-1 transition-all hover:brightness-105 active:scale-[0.97]"
            style="background: var(--danger)"
            @click="assistant.stop()"
          >
            <Square class="w-3 h-3" />
            {{ t("aiAssistantStop") }}
          </button>
          <button
            v-else
            class="px-2.5 py-1 rounded-lg text-[11px] font-medium text-white flex items-center gap-1 transition-all hover:brightness-105 active:scale-[0.97] disabled:opacity-40"
            style="background: var(--accent); box-shadow: inset 0 1px 0 rgba(255,255,255,0.18)"
            :disabled="!input.trim() || Boolean(assistant.pendingAction)"
            @click="submit"
          >
            <Send class="w-3 h-3" />
            {{ t("aiAssistantSend") }}
          </button>
        </div>
      </div>
    </div>
  </aside>
  </Transition>
</template>

<style scoped>
.ai-panel {
  width: 360px;
  max-width: 42vw;
  transition: width 260ms cubic-bezier(0.22, 1, 0.36, 1);
}
.ai-panel-enter-active,
.ai-panel-leave-active {
  transition: margin-right 360ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease;
  will-change: margin-right, opacity;
}
.ai-panel-enter-from,
.ai-panel-leave-to {
  margin-right: -360px;
  opacity: 0;
}
@media (prefers-reduced-motion: reduce) {
  .ai-panel,
  .ai-panel-enter-active,
  .ai-panel-leave-active {
    transition: none;
  }
}
.ai-markdown :deep(.ai-inline) {
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--bg-subtle);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.92em;
}
.ai-markdown :deep(.ai-code) {
  margin: 6px 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--bg-subtle);
  border: 1px solid var(--border-subtle);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  line-height: 1.5;
  overflow-x: auto;
  white-space: pre;
}
</style>
