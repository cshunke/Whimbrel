<script setup lang="ts">
import { computed } from "vue";

const props = defineProps<{ name: string; size?: number }>();

type IconKind =
  | "code"
  | "vue"
  | "markup"
  | "style"
  | "json"
  | "config"
  | "terminal"
  | "markdown"
  | "image"
  | "database"
  | "archive"
  | "lock"
  | "git"
  | "docker"
  | "text";

interface FileIconSpec {
  kind: IconKind;
  color: string;
}

const EXT_MAP: Record<string, FileIconSpec> = {
  // TypeScript / JavaScript
  ts: { kind: "code", color: "#3178c6" },
  tsx: { kind: "code", color: "#0ea5e9" },
  mts: { kind: "code", color: "#3178c6" },
  cts: { kind: "code", color: "#3178c6" },
  js: { kind: "code", color: "#ca8a04" },
  mjs: { kind: "code", color: "#ca8a04" },
  cjs: { kind: "code", color: "#ca8a04" },
  jsx: { kind: "code", color: "#0ea5e9" },
  // Frontend frameworks & markup
  vue: { kind: "vue", color: "#10b981" },
  svelte: { kind: "markup", color: "#ea580c" },
  html: { kind: "markup", color: "#ea580c" },
  htm: { kind: "markup", color: "#ea580c" },
  xml: { kind: "markup", color: "#d97706" },
  plist: { kind: "markup", color: "#d97706" },
  // Styles
  css: { kind: "style", color: "#6366f1" },
  scss: { kind: "style", color: "#db2777" },
  sass: { kind: "style", color: "#db2777" },
  less: { kind: "style", color: "#6366f1" },
  // Systems & backend languages
  rs: { kind: "code", color: "#ea580c" },
  go: { kind: "code", color: "#0284c7" },
  py: { kind: "code", color: "#0d9488" },
  pyw: { kind: "code", color: "#0d9488" },
  rb: { kind: "code", color: "#e11d48" },
  java: { kind: "code", color: "#dc2626" },
  kt: { kind: "code", color: "#8b5cf6" },
  kts: { kind: "code", color: "#8b5cf6" },
  groovy: { kind: "code", color: "#0284c7" },
  gradle: { kind: "config", color: "#0284c7" },
  php: { kind: "code", color: "#7c3aed" },
  c: { kind: "code", color: "#2563eb" },
  h: { kind: "code", color: "#2563eb" },
  cpp: { kind: "code", color: "#2563eb" },
  cc: { kind: "code", color: "#2563eb" },
  cxx: { kind: "code", color: "#2563eb" },
  hpp: { kind: "code", color: "#2563eb" },
  hh: { kind: "code", color: "#2563eb" },
  cs: { kind: "code", color: "#7c3aed" },
  swift: { kind: "code", color: "#f97316" },
  m: { kind: "code", color: "#0284c7" },
  mm: { kind: "code", color: "#0284c7" },
  dart: { kind: "code", color: "#0ea5e9" },
  lua: { kind: "code", color: "#3b82f6" },
  r: { kind: "code", color: "#2563eb" },
  // Data & config
  json: { kind: "json", color: "#d97706" },
  jsonc: { kind: "json", color: "#d97706" },
  yml: { kind: "config", color: "#db2777" },
  yaml: { kind: "config", color: "#db2777" },
  toml: { kind: "config", color: "#c2410c" },
  ini: { kind: "config", color: "#64748b" },
  conf: { kind: "config", color: "#64748b" },
  cfg: { kind: "config", color: "#64748b" },
  properties: { kind: "config", color: "#64748b" },
  env: { kind: "config", color: "#65a30d" },
  // Shell & scripts
  sh: { kind: "terminal", color: "#16a34a" },
  bash: { kind: "terminal", color: "#16a34a" },
  zsh: { kind: "terminal", color: "#16a34a" },
  fish: { kind: "terminal", color: "#16a34a" },
  ps1: { kind: "terminal", color: "#2563eb" },
  bat: { kind: "terminal", color: "#64748b" },
  cmd: { kind: "terminal", color: "#64748b" },
  // Databases & schemas
  sql: { kind: "database", color: "#2563eb" },
  graphql: { kind: "database", color: "#db2777" },
  gql: { kind: "database", color: "#db2777" },
  // Docs
  md: { kind: "markdown", color: "#0284c7" },
  mdx: { kind: "markdown", color: "#0284c7" },
  markdown: { kind: "markdown", color: "#0284c7" },
  txt: { kind: "text", color: "#64748b" },
  rst: { kind: "text", color: "#64748b" },
  pdf: { kind: "text", color: "#dc2626" },
  // Media
  png: { kind: "image", color: "#c026d3" },
  jpg: { kind: "image", color: "#c026d3" },
  jpeg: { kind: "image", color: "#c026d3" },
  gif: { kind: "image", color: "#c026d3" },
  webp: { kind: "image", color: "#c026d3" },
  bmp: { kind: "image", color: "#c026d3" },
  ico: { kind: "image", color: "#c026d3" },
  svg: { kind: "image", color: "#d97706" },
  // Archives & locks
  zip: { kind: "archive", color: "#d97706" },
  tar: { kind: "archive", color: "#d97706" },
  gz: { kind: "archive", color: "#d97706" },
  rar: { kind: "archive", color: "#d97706" },
  "7z": { kind: "archive", color: "#d97706" },
  bz2: { kind: "archive", color: "#d97706" },
  xz: { kind: "archive", color: "#d97706" },
  lock: { kind: "lock", color: "#64748b" },
};

const SPECIAL_NAMES: Record<string, FileIconSpec> = {
  dockerfile: { kind: "docker", color: "#2496ed" },
  makefile: { kind: "terminal", color: "#64748b" },
  "cmakelists.txt": { kind: "config", color: "#64748b" },
  ".gitignore": { kind: "git", color: "#ea580c" },
  ".gitattributes": { kind: "git", color: "#ea580c" },
  ".gitmodules": { kind: "git", color: "#ea580c" },
  ".env": { kind: "config", color: "#65a30d" },
  ".editorconfig": { kind: "config", color: "#64748b" },
  "cargo.lock": { kind: "lock", color: "#ea580c" },
  "package-lock.json": { kind: "lock", color: "#64748b" },
  "bun.lock": { kind: "lock", color: "#64748b" },
  license: { kind: "text", color: "#64748b" },
};

const spec = computed<FileIconSpec>(() => {
  const base = (props.name || "").split("/").pop()?.toLowerCase() ?? "";
  if (!base) return { kind: "text", color: "var(--text-muted)" };
  if (SPECIAL_NAMES[base]) return SPECIAL_NAMES[base];
  if (base.startsWith("dockerfile.")) return { kind: "docker", color: "#2496ed" };
  if (base.startsWith(".env.")) return { kind: "config", color: "#65a30d" };
  const dot = base.lastIndexOf(".");
  const ext = dot >= 0 ? base.slice(dot + 1) : "";
  return EXT_MAP[ext] ?? { kind: "text", color: "var(--text-muted)" };
});

const px = computed(() => props.size ?? 16);
</script>

<template>
  <svg
    viewBox="0 0 16 16"
    fill="none"
    class="shrink-0 select-none"
    :style="{ width: px + 'px', height: px + 'px', color: spec.color }"
    aria-hidden="true"
  >
    <!-- Crisp folded-document silhouette with subtle tint fill -->
    <path
      d="M3.25 1.75h6.1l3.4 3.4v8.6a.75.75 0 0 1-.75.75h-8.75a.75.75 0 0 1-.75-.75V2.5a.75.75 0 0 1 .75-.75Z"
      fill="currentColor"
      fill-opacity="0.11"
      stroke="currentColor"
      stroke-opacity="0.65"
      stroke-width="1.15"
      stroke-linejoin="round"
    />
    <path
      d="M9.25 1.9v2.85a.5.5 0 0 0 .5.5h2.85"
      stroke="currentColor"
      stroke-opacity="0.55"
      stroke-width="1.1"
      stroke-linecap="round"
      stroke-linejoin="round"
    />

    <!-- Category-specific crisp geometric glyphs -->
    <g
      v-if="spec.kind === 'vue'"
      stroke="currentColor"
      stroke-width="1.3"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M5.2 7.5 8 12.1 10.8 7.5" />
      <path d="M6.7 7.5 8 9.7 9.3 7.5" />
    </g>

    <g
      v-else-if="spec.kind === 'code' || spec.kind === 'markup'"
      stroke="currentColor"
      stroke-width="1.25"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M6.3 8.1 4.8 9.75 6.3 11.4" />
      <path d="M9.7 8.1 11.2 9.75 9.7 11.4" />
      <path v-if="spec.kind === 'markup'" d="M8.55 7.7 7.45 11.8" />
    </g>

    <g
      v-else-if="spec.kind === 'json'"
      stroke="currentColor"
      stroke-width="1.2"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M6.4 7.7c-.65 0-.85.3-.85.85v.55c0 .4-.25.65-.6.65.35 0 .6.25.6.65v.55c0 .55.2.85.85.85" />
      <path d="M9.6 7.7c.65 0 .85.3.85.85v.55c0 .4.25.65.6.65-.35 0-.6.25-.6.65v.55c0 .55-.2.85-.85.85" />
    </g>

    <g
      v-else-if="spec.kind === 'style'"
      stroke="currentColor"
      stroke-width="1.2"
      stroke-linecap="round"
    >
      <path d="M6.6 7.6 5.9 12" />
      <path d="M10.1 7.6 9.4 12" />
      <path d="M5.1 9.1h5.8" />
      <path d="M4.9 10.7h5.8" />
    </g>

    <g
      v-else-if="spec.kind === 'terminal'"
      stroke="currentColor"
      stroke-width="1.25"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M5.2 8.2 7.1 9.8 5.2 11.4" />
      <path d="M8.3 11.4h2.5" />
    </g>

    <g
      v-else-if="spec.kind === 'image'"
      stroke="currentColor"
      stroke-width="1.15"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <circle cx="6.2" cy="8.2" r="0.8" fill="currentColor" stroke="none" />
      <path d="M4.8 11.8 6.9 9.7l1.5 1.4 1.1-1.1 1.7 1.8" />
    </g>

    <g
      v-else-if="spec.kind === 'database'"
      stroke="currentColor"
      stroke-width="1.15"
      stroke-linecap="round"
    >
      <ellipse cx="8" cy="8.2" rx="2.7" ry="1.05" />
      <path d="M5.3 8.2v3.1c0 .58 1.2 1.05 2.7 1.05s2.7-.47 2.7-1.05V8.2" />
      <path d="M5.3 9.75c0 .58 1.2 1.05 2.7 1.05s2.7-.47 2.7-1.05" />
    </g>

    <g
      v-else-if="spec.kind === 'lock'"
      stroke="currentColor"
      stroke-width="1.15"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <rect x="5.6" y="9.4" width="4.8" height="3.1" rx="0.7" />
      <path d="M6.7 9.4V8.5a1.3 1.3 0 0 1 2.6 0v.9" />
    </g>

    <g
      v-else-if="spec.kind === 'git'"
      stroke="currentColor"
      stroke-width="1.2"
      stroke-linecap="round"
    >
      <circle cx="6.2" cy="8.1" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="6.2" cy="11.7" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="9.8" cy="9.4" r="0.9" fill="currentColor" stroke="none" />
      <path d="M6.2 8.7v2.4M6.2 9.4h2.7" />
    </g>

    <g
      v-else-if="spec.kind === 'docker'"
      stroke="currentColor"
      stroke-width="1.15"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <rect x="5.2" y="8.4" width="5.6" height="3.4" rx="0.6" />
      <path d="M7.1 8.4v3.4M9 8.4v3.4M5.2 10.1h5.6" />
    </g>

    <g
      v-else-if="spec.kind === 'archive'"
      stroke="currentColor"
      stroke-width="1.15"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M8 6.8v5.2" stroke-dasharray="1.2 1.2" />
      <rect x="6.5" y="9.2" width="3" height="2.2" rx="0.4" />
    </g>

    <g
      v-else-if="spec.kind === 'markdown'"
      stroke="currentColor"
      stroke-width="1.2"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M5 11.4V8.2l1.6 1.8 1.6-1.8v3.2" />
      <path d="M10.4 8.2v3.1m-1-1 1 1 1-1" />
    </g>

    <g
      v-else-if="spec.kind === 'config'"
      stroke="currentColor"
      stroke-width="1.2"
      stroke-linecap="round"
    >
      <circle cx="8" cy="9.8" r="1.4" />
      <path d="M8 7.4v.8M8 11.4v.8M5.6 9.8h.8M9.6 9.8h.8" />
    </g>

    <g
      v-else
      stroke="currentColor"
      stroke-opacity="0.7"
      stroke-width="1.15"
      stroke-linecap="round"
    >
      <path d="M5.2 8.2h5.6M5.2 10.2h5.6M5.2 12.1h3.6" />
    </g>
  </svg>
</template>
