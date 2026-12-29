<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { X, Trash2, Plus, FileCog, ChevronDown } from "lucide-vue-next";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";

const store = useWorkspaceStore();
const { t } = useI18n();

const drafts = ref<Record<string, string>>({});
const localAdded = ref<Set<string>>(new Set());
const showTemplates = ref(false);

interface ExternalRow {
  rev: string;
  url: string;
  path: string;
}
const externalRows = ref<ExternalRow[]>([]);

function parseExternals(text: string): ExternalRow[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      let rest = line;
      let rev = "";
      const m = rest.match(/^(-r\s*\d+)\s+/);
      if (m) {
        rev = m[1];
        rest = rest.slice(m[0].length);
      }
      const parts = rest.split(/\s+/);
      const url = parts.shift() ?? "";
      const path = parts.join(" ");
      return { rev, url, path };
    });
}

function serializeExternals(rows: ExternalRow[]): string {
  return rows
    .filter((r) => r.url.trim())
    .map((r) => {
      const rev = r.rev.trim() ? `${r.rev.trim()} ` : "";
      return `${rev}${r.url.trim()}${r.path.trim() ? " " + r.path.trim() : ""}`;
    })
    .join("\n");
}

function syncExternals() {
  drafts.value["svn:externals"] = serializeExternals(externalRows.value);
}

function addExternalRow() {
  externalRows.value.push({ rev: "", url: "", path: "" });
}

function removeExternalRow(idx: number) {
  externalRows.value.splice(idx, 1);
  syncExternals();
}

watch(
  () => store.propsModal?.path ?? null,
  (path) => {
    const map: Record<string, string> = {};
    if (path) {
      for (const p of store.propsModal?.props ?? []) {
        map[p.name] = p.value;
      }
    }
    drafts.value = map;
    localAdded.value = new Set();
    externalRows.value = parseExternals(map["svn:externals"] ?? "");
    showTemplates.value = false;
  },
  { immediate: true }
);

const templates = [
  { name: "svn:eol-style", value: "native", label: "eol-style: native" },
  { name: "svn:eol-style", value: "LF", label: "eol-style: LF" },
  { name: "svn:eol-style", value: "CRLF", label: "eol-style: CRLF" },
  { name: "svn:mime-type", value: "text/plain", label: "mime: text/plain" },
  { name: "svn:mime-type", value: "application/octet-stream", label: "mime: binary" },
  { name: "svn:keywords", value: "Author Date Id Revision", label: "keywords" },
  { name: "svn:executable", value: "*", label: "executable" },
  { name: "svn:needs-lock", value: "*", label: "needs-lock" },
  { name: "svn:externals", value: "", label: "externals" },
];

function applyTemplate(name: string, value: string) {
  showTemplates.value = false;
  if (!store.propsModal) return;
  if (!(name in drafts.value)) {
    drafts.value[name] = value;
    localAdded.value = new Set([...localAdded.value, name]);
  } else if (value) {
    drafts.value[name] = value;
  } else {
    drafts.value[name] = drafts.value[name] ?? "";
  }
  if (name === "svn:externals") {
    externalRows.value = parseExternals(drafts.value["svn:externals"] ?? "");
  }
}

async function saveProp(name: string) {
  if (!store.propsModal) return;
  await store.setProp(store.propsModal.path, name, drafts.value[name] ?? "");
}

function removeProp(name: string) {
  if (!store.propsModal) return;
  const path = store.propsModal.path;
  store.askConfirm({
    title: t("confirmDeletePropTitle", { name }),
    description: t("confirmDeletePropDesc"),
    confirmLabel: t("confirmDelete"),
    danger: true,
    onConfirm: async () => {
      const removed = await store.delProp(path, name);
      if (!removed) return;
      localAdded.value = new Set([...localAdded.value].filter((key) => key !== name));
      const nextDrafts = { ...drafts.value };
      delete nextDrafts[name];
      drafts.value = nextDrafts;
    },
  });
}

const customPropName = ref("");
function addCustomProp() {
  const name = customPropName.value.trim();
  if (!name || !store.propsModal) return;
  if (!(name in drafts.value)) {
    drafts.value[name] = "";
    localAdded.value = new Set([...localAdded.value, name]);
  }
  customPropName.value = "";
}

const visibleProps = computed(() => {
  const server = store.propsModal?.props ?? [];
  const existing = new Set(server.map((p) => p.name));
  const extras = [...localAdded.value]
    .filter((name) => !existing.has(name))
    .map((name) => ({ name, value: drafts.value[name] ?? "" }));
  return [...server, ...extras];
});

const hasMergeInfo = computed(() => "svn:mergeinfo" in drafts.value);
</script>

<template>
  <div
    v-if="store.propsModal"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[1px]"
    @click.self="store.closeProps()"
  >
    <div
      class="w-[600px] max-w-[94vw] max-h-[84vh] rounded-xl border shadow-2xl overflow-hidden flex flex-col"
      style="background: var(--bg-surface); border-color: var(--border)"
    >
      <div
        class="px-4 py-3 border-b flex items-center justify-between gap-2"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <span class="text-sm font-semibold truncate">
          {{ t("propsTitle", { path: store.propsModal.path }) }}
        </span>
        <div class="flex items-center gap-2 shrink-0">
          <div class="relative">
            <button
              class="px-2 py-1 rounded-md border text-xs flex items-center gap-1 hover:bg-black/5 dark:hover:bg-white/5"
              style="border-color: var(--border)"
              @click="showTemplates = !showTemplates"
            >
              <FileCog class="w-3.5 h-3.5" /> {{ t("propTemplates") }}
              <ChevronDown class="w-3 h-3" />
            </button>
            <div v-if="showTemplates" class="fixed inset-0 z-40" @click="showTemplates = false" />
            <div
              v-if="showTemplates"
              class="absolute right-0 mt-1 z-50 w-52 rounded-lg border shadow-xl py-1 text-xs max-h-72 overflow-y-auto"
              style="background: var(--bg-surface); border-color: var(--border)"
            >
              <button
                v-for="tpl in templates"
                :key="tpl.label"
                class="w-full px-3 py-1.5 text-left hover:bg-black/5 dark:hover:bg-white/5 font-mono-code"
                @click="applyTemplate(tpl.name, tpl.value)"
              >
                {{ tpl.label }}
              </button>
            </div>
          </div>
          <button
            class="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
            @click="store.closeProps()"
          >
            <X class="w-4 h-4" />
          </button>
        </div>
      </div>

      <div class="flex-1 overflow-y-auto p-4 space-y-3">
        <div
          v-if="visibleProps.length === 0"
          class="py-8 text-center text-xs"
          style="color: var(--text-muted)"
        >
          {{ t("noProps") }}
        </div>
        <div
          v-for="p in visibleProps"
          :key="p.name"
          class="rounded-lg border overflow-hidden"
          style="border-color: var(--border)"
        >
          <div
            class="px-3 py-1.5 text-xs font-semibold font-mono-code border-b flex items-center justify-between"
            style="background: var(--bg-subtle); border-color: var(--border-subtle); color: var(--accent)"
          >
            <span>{{ p.name }}</span>
            <div class="flex items-center gap-1.5">
              <button
                v-if="p.name !== 'svn:mergeinfo'"
                class="px-2 py-0.5 rounded text-[11px] font-sans font-medium text-white"
                style="background: var(--accent)"
                @click="saveProp(p.name)"
              >
                {{ t("save") }}
              </button>
              <button
                class="p-1 rounded hover:bg-danger/15"
                :title="t('confirmDelete')"
                @click="removeProp(p.name)"
              >
                <Trash2 class="w-3.5 h-3.5 text-danger" />
              </button>
            </div>
          </div>

          <!-- Structured externals editor -->
          <div v-if="p.name === 'svn:externals'" class="p-3 space-y-2" style="background: var(--bg-window)">
            <div class="text-[11px]" style="color: var(--text-muted)">
              {{ t("externalsHint") }}
            </div>
            <div v-for="(row, idx) in externalRows" :key="idx" class="flex items-center gap-1.5">
              <input
                v-model="row.rev"
                type="text"
                placeholder="-r1"
                class="w-16 px-2 py-1 rounded border text-[11px] font-mono-code outline-none"
                style="background: var(--bg-surface); border-color: var(--border)"
                @input="syncExternals"
              />
              <input
                v-model="row.url"
                type="text"
                placeholder="https://…/svn/repo/trunk"
                class="flex-1 px-2 py-1 rounded border text-[11px] font-mono-code outline-none"
                style="background: var(--bg-surface); border-color: var(--border)"
                @input="syncExternals"
              />
              <input
                v-model="row.path"
                type="text"
                placeholder="vendor/lib"
                class="w-32 px-2 py-1 rounded border text-[11px] font-mono-code outline-none"
                style="background: var(--bg-surface); border-color: var(--border)"
                @input="syncExternals"
              />
              <button class="p-1 rounded hover:bg-danger/15" @click="removeExternalRow(idx)">
                <Trash2 class="w-3.5 h-3.5 text-danger" />
              </button>
            </div>
            <button
              class="px-2 py-1 rounded-md border text-[11px] flex items-center gap-1 hover:bg-black/5 dark:hover:bg-white/5"
              style="border-color: var(--border)"
              @click="addExternalRow"
            >
              <Plus class="w-3 h-3" /> {{ t("externalAddRow") }}
            </button>
            <textarea
              v-model="drafts[p.name]"
              rows="3"
              readonly
              class="w-full p-2 text-[11px] font-mono-code outline-none resize-y block rounded border opacity-80"
              style="background: var(--bg-subtle); border-color: var(--border)"
            />
          </div>

          <!-- Mergeinfo read-only -->
          <div v-else-if="p.name === 'svn:mergeinfo'" class="p-3 space-y-1" style="background: var(--bg-window)">
            <div class="text-[11px]" style="color: var(--text-muted)">
              {{ t("mergeinfoReadonly") }}
            </div>
            <textarea
              v-model="drafts[p.name]"
              rows="5"
              readonly
              class="w-full p-2 text-xs font-mono-code outline-none block rounded border opacity-85"
              style="background: var(--bg-subtle); border-color: var(--border)"
            />
          </div>

          <textarea
            v-else
            v-model="drafts[p.name]"
            rows="4"
            class="w-full p-3 text-xs font-mono-code outline-none resize-y block"
            style="background: var(--bg-window)"
          />
        </div>

        <div class="flex items-center gap-2 pt-1">
          <input
            v-model="customPropName"
            type="text"
            :placeholder="t('customPropName')"
            class="flex-1 px-2.5 py-1.5 rounded-md border text-xs font-mono-code outline-none"
            style="background: var(--bg-window); border-color: var(--border)"
            @keydown.enter="addCustomProp"
          />
          <button
            class="px-2.5 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1 hover:bg-black/5 dark:hover:bg-white/5"
            style="border-color: var(--border)"
            @click="addCustomProp"
          >
            <Plus class="w-3.5 h-3.5" /> {{ t("customPropAdd") }}
          </button>
        </div>
      </div>

      <div
        class="px-4 py-2.5 border-t flex justify-end"
        style="background: var(--bg-window); border-color: var(--border)"
      >
        <button
          class="px-3 py-1.5 rounded-md text-xs font-medium border"
          style="border-color: var(--border)"
          @click="store.closeProps()"
        >
          {{ t("close") }}
        </button>
      </div>
    </div>
  </div>
</template>
