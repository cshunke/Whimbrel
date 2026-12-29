<script setup lang="ts">
import { computed, ref } from "vue";
import { Network, RefreshCw, X } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import type { LogEntry } from "@/types/svn";

const store = useWorkspaceStore();
const { t } = useI18n();
const hovered = ref<number | null>(null);

const ROW_H = 46;
const LEFT_W = 320;
const LANE_W = 72;

function normalizeLane(p: string): string {
  const clean = p.replace(/^\/+/, "");
  const parts = clean.split("/").filter(Boolean);
  if (parts.length === 0) return "root";
  if (parts[0] === "trunk") return "trunk";
  if (parts[0] === "branches" && parts[1]) return `branches/${parts[1]}`;
  if (parts[0] === "tags" && parts[1]) return `tags/${parts[1]}`;
  return parts[0];
}

function entryLane(entry: LogEntry): { lane: string; copyFromLane?: string; copyFromRev?: number } {
  const copy = entry.paths.find((p) => p.copyfromPath);
  if (copy?.copyfromPath) {
    return {
      lane: normalizeLane(copy.path),
      copyFromLane: normalizeLane(copy.copyfromPath),
      copyFromRev: copy.copyfromRev ?? undefined,
    };
  }
  const first = entry.paths[0]?.path ?? "";
  return { lane: normalizeLane(first) };
}

const laneNames = computed(() => {
  const set = new Set<string>();
  for (const e of store.logEntries) {
    const info = entryLane(e);
    set.add(info.lane);
    if (info.copyFromLane) set.add(info.copyFromLane);
  }
  const order = (n: string) =>
    n === "trunk" ? 0 : n.startsWith("branches/") ? 1 : n.startsWith("tags/") ? 2 : 3;
  return Array.from(set).sort((a, b) => order(a) - order(b) || a.localeCompare(b));
});

const rows = computed(() => {
  const lanes = laneNames.value;
  const laneIndex = new Map(lanes.map((n, i) => [n, i]));
  const revIndex = new Map<number, number>();
  store.logEntries.forEach((e, i) => revIndex.set(e.revision, i));
  return store.logEntries.map((entry, i) => {
    const info = entryLane(entry);
    const lane = laneIndex.get(info.lane) ?? 0;
    const copyLane =
      info.copyFromLane != null ? laneIndex.get(info.copyFromLane) ?? lane : undefined;
    const copyRow = info.copyFromRev != null ? revIndex.get(info.copyFromRev) : undefined;
    return {
      entry,
      i,
      lane,
      copyLane,
      copyRow,
    };
  });
});

const svgWidth = computed(() => LEFT_W + Math.max(1, laneNames.value.length) * LANE_W + 24);
const svgHeight = computed(() => 44 + store.logEntries.length * ROW_H + 12);

function charWidth(ch: string): number {
  return /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/.test(ch)
    ? 12.4
    : 6.8;
}

function fitText(s: string, maxPx: number): string {
  const clean = s.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  let width = 0;
  let out = "";
  for (const ch of clean) {
    const w = charWidth(ch);
    if (width + w > maxPx) return out + "…";
    out += ch;
    width += w;
  }
  return out;
}

function authorX(rev: number): number {
  return 14 + fitText(`r${rev}`, 200).length * 6.8 + 10;
}

function laneX(i: number): number {
  return LEFT_W + i * LANE_W + 24;
}

function rowY(i: number): number {
  return 44 + i * ROW_H + ROW_H / 2;
}



function pick(entry: LogEntry) {
  store.activeTab = "log";
  if (store.selectedLogRev !== entry.revision) {
    store.selectLogRevision(entry.revision);
  }
  store.showRevisionGraph = false;
}
</script>

<template>
  <div
    v-if="store.showRevisionGraph"
    class="fixed inset-0 z-[70] flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="store.showRevisionGraph = false"
  >
    <div
      class="w-[900px] max-w-[92vw] max-h-[86vh] rounded-xl border shadow-2xl overflow-hidden flex flex-col"
      style="background: var(--bg-surface); border-color: var(--border)"
    >
      <div
        class="px-4 py-3 border-b flex items-center justify-between"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <span class="text-sm font-semibold flex items-center gap-2">
          <Network class="w-4 h-4" style="color: var(--accent)" />
          {{ t("revisionGraph") }}
          <span class="text-xs font-normal" style="color: var(--text-muted)">
            ({{ store.logEntries.length }})
          </span>
        </span>
        <div class="flex items-center gap-1">
          <button
            class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
            :title="t('refreshTip')"
            @click="store.loadLog()"
          >
            <RefreshCw class="w-4 h-4" :class="{ 'animate-spin': store.logLoading }" />
          </button>
          <button class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10" @click="store.showRevisionGraph = false">
            <X class="w-4 h-4" />
          </button>
        </div>
      </div>

      <div class="flex-1 overflow-auto">
        <div
          v-if="store.logEntries.length === 0"
          class="py-12 text-center text-xs"
          style="color: var(--text-muted)"
        >
          {{ t("noLogEntries") }}
        </div>
        <svg v-else :width="svgWidth" :height="svgHeight" class="block">
          <!-- lane headers -->
          <g v-for="(name, li) in laneNames" :key="name">
            <text
              :x="laneX(li)"
              y="24"
              text-anchor="middle"
              font-size="10"
              fill="var(--text-muted)"
              font-family="ui-monospace, SFMono-Regular, monospace"
            >
              {{ name.length > 12 ? name.slice(0, 11) + "…" : name }}
            </text>
            <line
              :x1="laneX(li)"
              y1="32"
              :x2="laneX(li)"
              :y2="svgHeight - 8"
              stroke="var(--border-subtle)"
              stroke-width="1"
              stroke-dasharray="2 4"
            />
          </g>

          <!-- vertical links in same lane -->
          <template v-for="row in rows" :key="'v-' + row.entry.revision">
            <line
              v-if="rows[row.i + 1] && rows[row.i + 1].lane === row.lane"
              :x1="laneX(row.lane)"
              :y1="rowY(row.i)"
              :x2="laneX(row.lane)"
              :y2="rowY(row.i + 1)"
              stroke="var(--accent)"
              stroke-width="1.5"
              opacity="0.5"
            />
            <!-- copy branch edge -->
            <path
              v-if="row.copyLane != null && row.copyRow != null"
              :d="`M ${laneX(row.copyLane)} ${rowY(row.copyRow)} C ${laneX(row.copyLane)} ${rowY(row.i)}, ${laneX(row.lane)} ${rowY(row.copyRow)}, ${laneX(row.lane)} ${rowY(row.i)}`"
              fill="none"
              stroke="var(--warning)"
              stroke-width="1.5"
              opacity="0.8"
            />
          </template>

          <!-- rows -->
          <g
            v-for="row in rows"
            :key="row.entry.revision"
            class="cursor-pointer"
            @mouseenter="hovered = row.entry.revision"
            @mouseleave="hovered = null"
            @click="pick(row.entry)"
          >
            <rect
              :x="4"
              :y="rowY(row.i) - ROW_H / 2 + 2"
              :width="svgWidth - 8"
              :height="ROW_H - 4"
              rx="6"
              :fill="
                store.selectedLogRev === row.entry.revision || hovered === row.entry.revision
                  ? 'var(--bg-selected)'
                  : 'transparent'
              "
            />
            <text
              x="14"
              :y="rowY(row.i) - 4"
              font-size="11"
              font-family="ui-monospace, SFMono-Regular, monospace"
              fill="var(--accent)"
            >
              r{{ row.entry.revision }}
            </text>
            <text
              :x="authorX(row.entry.revision)"
              :y="rowY(row.i) - 4"
              font-size="10.5"
              fill="var(--text-secondary)"
            >
              {{ fitText(`${row.entry.author || t("unknownLabel")} · ${row.entry.date.slice(0, 10)}`, LEFT_W - authorX(row.entry.revision) - 12) }}
            </text>
            <text x="14" :y="rowY(row.i) + 12" font-size="11.5" fill="var(--text-primary)">
              {{ fitText(row.entry.message || t("noCommitMessage"), LEFT_W - 26) }}
            </text>
            <circle
              :cx="laneX(row.lane)"
              :cy="rowY(row.i)"
              :r="store.selectedLogRev === row.entry.revision ? 6 : 4.5"
              fill="var(--accent)"
              stroke="var(--bg-surface)"
              stroke-width="2"
            />
            <circle
              v-if="row.copyLane != null"
              :cx="laneX(row.copyLane)"
              :cy="rowY(row.i)"
              r="3.5"
              fill="var(--warning)"
              stroke="var(--bg-surface)"
              stroke-width="1.5"
            />
            <title>
              r{{ row.entry.revision }} · {{ row.entry.author }} {{ row.entry.date }} —
              {{ row.entry.message }}
            </title>
          </g>
        </svg>
      </div>

      <div
        class="px-4 py-2 border-t text-[11px] flex items-center gap-4"
        style="background: var(--bg-window); border-color: var(--border); color: var(--text-muted)"
      >
        <span class="flex items-center gap-1.5">
          <span class="inline-block w-2.5 h-2.5 rounded-full" style="background: var(--accent)" />
          {{ t("revision") }}
        </span>
        <span class="flex items-center gap-1.5">
          <span class="inline-block w-2.5 h-2.5 rounded-full" style="background: var(--warning)" />
          {{ t("graphCopyBranch") }}
        </span>
      </div>
    </div>
  </div>
</template>
