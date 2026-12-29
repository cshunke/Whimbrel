<script setup lang="ts">
import type { VcsKind } from "@/types/svn";

defineProps<{ kind?: VcsKind }>();
</script>

<template>
  <span
    class="ws-icon-badge inline-flex items-center justify-center rounded-[6px] shrink-0"
    :class="kind === 'git' ? 'ws-icon-git' : 'ws-icon-svn'"
    role="img"
    :aria-label="kind === 'git' ? 'Git' : 'Subversion (SVN)'"
    :title="kind === 'git' ? 'Git' : 'Subversion (SVN)'"
  >
    <!-- Git branch-merge geometric mark -->
    <svg
      v-if="kind === 'git'"
      viewBox="0 0 16 16"
      fill="none"
      class="w-[72%] h-[72%]"
      stroke="currentColor"
      stroke-width="1.55"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <circle cx="5" cy="3.8" r="1.4" />
      <circle cx="5" cy="12.2" r="1.4" />
      <circle cx="11" cy="6.2" r="1.4" />
      <path d="M5 5.2v5.6" />
      <path d="M11 7.6c0 2.1-1.3 3.2-4.6 3.2H5" />
    </svg>
    <!-- Subversion layered-repo mark -->
    <svg
      v-else
      viewBox="0 0 16 16"
      fill="none"
      class="w-[72%] h-[72%]"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d="M8 2.4 13.2 5 8 7.6 2.8 5 8 2.4Z" />
      <path d="M2.8 8 8 10.6 13.2 8" />
      <path d="M2.8 11 8 13.6 13.2 11" />
    </svg>
  </span>
</template>

<style scoped>
.ws-icon-badge {
  border: 1px solid transparent;
}
.ws-icon-git {
  color: #c84b28;
  background: rgba(234, 88, 12, 0.11);
  border-color: rgba(234, 88, 12, 0.22);
}
.ws-icon-svn {
  color: #2563eb;
  background: rgba(37, 99, 235, 0.11);
  border-color: rgba(37, 99, 235, 0.22);
}
:global(html.dark) .ws-icon-git {
  color: #fb923c;
  background: rgba(251, 146, 60, 0.14);
  border-color: rgba(251, 146, 60, 0.28);
}
:global(html.dark) .ws-icon-svn {
  color: #60a5fa;
  background: rgba(96, 165, 250, 0.14);
  border-color: rgba(96, 165, 250, 0.28);
}
</style>
