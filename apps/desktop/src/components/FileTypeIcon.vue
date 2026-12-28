<script setup lang="ts">
import { computed } from "vue";
import { FileText } from "lucide-vue-next";

const props = defineProps<{ name: string; size?: number }>();

interface Badge {
  label: string;
  color: string;
}

const EXT_MAP: Record<string, Badge> = {
  js: { label: "JS", color: "#d4a017" },
  mjs: { label: "JS", color: "#d4a017" },
  cjs: { label: "JS", color: "#d4a017" },
  jsx: { label: "JSX", color: "#38bdf8" },
  ts: { label: "TS", color: "#3b82f6" },
  tsx: { label: "TSX", color: "#3b82f6" },
  json: { label: "{}", color: "#f59e0b" },
  jsonc: { label: "{}", color: "#f59e0b" },
  java: { label: "JV", color: "#ef4444" },
  kt: { label: "KT", color: "#a855f7" },
  kts: { label: "KT", color: "#a855f7" },
  groovy: { label: "GR", color: "#0ea5e9" },
  gradle: { label: "GR", color: "#0ea5e9" },
  php: { label: "PHP", color: "#8b5cf6" },
  py: { label: "PY", color: "#06b6d4" },
  pyw: { label: "PY", color: "#06b6d4" },
  rb: { label: "RB", color: "#dc2626" },
  go: { label: "GO", color: "#0ea5e9" },
  rs: { label: "RS", color: "#f97316" },
  c: { label: "C", color: "#2563eb" },
  h: { label: "H", color: "#2563eb" },
  cpp: { label: "C++", color: "#2563eb" },
  cc: { label: "C++", color: "#2563eb" },
  cxx: { label: "C++", color: "#2563eb" },
  hpp: { label: "C++", color: "#2563eb" },
  hh: { label: "C++", color: "#2563eb" },
  cs: { label: "C#", color: "#7c3aed" },
  swift: { label: "SW", color: "#f97316" },
  m: { label: "OC", color: "#0ea5e9" },
  mm: { label: "OC", color: "#0ea5e9" },
  dart: { label: "DART", color: "#0ea5e9" },
  lua: { label: "LUA", color: "#2563eb" },
  r: { label: "R", color: "#2563eb" },
  html: { label: "<>", color: "#f97316" },
  htm: { label: "<>", color: "#f97316" },
  css: { label: "CSS", color: "#6366f1" },
  scss: { label: "CSS", color: "#ec4899" },
  sass: { label: "CSS", color: "#ec4899" },
  less: { label: "CSS", color: "#6366f1" },
  vue: { label: "VUE", color: "#10b981" },
  svelte: { label: "SVE", color: "#f97316" },
  sh: { label: "SH", color: "#16a34a" },
  bash: { label: "SH", color: "#16a34a" },
  zsh: { label: "SH", color: "#16a34a" },
  fish: { label: "SH", color: "#16a34a" },
  ps1: { label: "PS", color: "#2563eb" },
  bat: { label: "BAT", color: "#6b7280" },
  cmd: { label: "BAT", color: "#6b7280" },
  sql: { label: "SQL", color: "#2563eb" },
  graphql: { label: "GQL", color: "#ec4899" },
  gql: { label: "GQL", color: "#ec4899" },
  md: { label: "MD", color: "#0ea5e9" },
  mdx: { label: "MD", color: "#0ea5e9" },
  markdown: { label: "MD", color: "#0ea5e9" },
  txt: { label: "TXT", color: "#6b7280" },
  rst: { label: "RST", color: "#6b7280" },
  yml: { label: "YML", color: "#db2777" },
  yaml: { label: "YML", color: "#db2777" },
  toml: { label: "TOM", color: "#9a3412" },
  ini: { label: "CFG", color: "#6b7280" },
  conf: { label: "CFG", color: "#6b7280" },
  cfg: { label: "CFG", color: "#6b7280" },
  properties: { label: "CFG", color: "#6b7280" },
  env: { label: "ENV", color: "#65a30d" },
  xml: { label: "XML", color: "#f97316" },
  plist: { label: "XML", color: "#f97316" },
  png: { label: "IMG", color: "#d946ef" },
  jpg: { label: "IMG", color: "#d946ef" },
  jpeg: { label: "IMG", color: "#d946ef" },
  gif: { label: "IMG", color: "#d946ef" },
  webp: { label: "IMG", color: "#d946ef" },
  bmp: { label: "IMG", color: "#d946ef" },
  ico: { label: "IMG", color: "#d946ef" },
  svg: { label: "SVG", color: "#f59e0b" },
  pdf: { label: "PDF", color: "#dc2626" },
  zip: { label: "ZIP", color: "#d97706" },
  tar: { label: "ZIP", color: "#d97706" },
  gz: { label: "ZIP", color: "#d97706" },
  rar: { label: "ZIP", color: "#d97706" },
  "7z": { label: "ZIP", color: "#d97706" },
  bz2: { label: "ZIP", color: "#d97706" },
  xz: { label: "ZIP", color: "#d97706" },
  lock: { label: "LCK", color: "#6b7280" },
};

const SPECIAL_NAMES: Record<string, Badge> = {
  dockerfile: { label: "DKR", color: "#2496ed" },
  makefile: { label: "MK", color: "#6b7280" },
  "cmakelists.txt": { label: "MK", color: "#6b7280" },
  ".gitignore": { label: "GIT", color: "#f97316" },
  ".gitattributes": { label: "GIT", color: "#f97316" },
  ".env": { label: "ENV", color: "#65a30d" },
  ".editorconfig": { label: "CFG", color: "#6b7280" },
  license: { label: "LIC", color: "#6b7280" },
};

const badge = computed<Badge | null>(() => {
  const base = (props.name || "").split("/").pop()?.toLowerCase() ?? "";
  if (!base) return null;
  if (SPECIAL_NAMES[base]) return SPECIAL_NAMES[base];
  if (base.startsWith("dockerfile.")) return { label: "DKR", color: "#2496ed" };
  const dot = base.lastIndexOf(".");
  const ext = dot >= 0 ? base.slice(dot + 1) : "";
  return EXT_MAP[ext] ?? null;
});

const boxSize = computed(() => props.size ?? 16);
</script>

<template>
  <span
    v-if="badge"
    class="inline-flex items-center justify-center shrink-0 rounded-[4px] border font-mono-code font-bold leading-none select-none"
    :style="{
      width: boxSize + 'px',
      height: boxSize - 1 + 'px',
      fontSize: badge.label.length >= 4 ? '5.5px' : badge.label.length === 3 ? '6.5px' : '8px',
      letterSpacing: badge.label.length >= 3 ? '-0.04em' : '0',
      color: badge.color,
      backgroundColor: badge.color + '1f',
      borderColor: badge.color + '55',
    }"
  >
    {{ badge.label }}
  </span>
  <FileText
    v-else
    class="shrink-0"
    :style="{ width: boxSize - 2 + 'px', height: boxSize - 2 + 'px', color: 'var(--text-muted)' }"
  />
</template>
