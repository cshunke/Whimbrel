<script setup lang="ts">
import { FolderGit2 } from "lucide-vue-next";
import type { VcsKind } from "@/types/svn";

defineProps<{ kind?: VcsKind }>();
</script>

<template>
  <FolderGit2 v-if="kind === 'git'" role="img" aria-label="Git" class="git-icon">
    <title>Git</title>
  </FolderGit2>
  <svg v-else viewBox="0 0 24 24" role="img" aria-label="SVN" class="svn-icon"
    fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <title>Subversion (SVN)</title>
    <path d="M7 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4l2 3h10a2 2 0 0 1 2 2v2" />
    <path d="m10 14 6-3 6 3-6 3zM10 18l6 3 6-3" />
  </svg>
</template>

<style>
.git-icon { color: #cb502e; }
.svn-icon { color: #296bd0; }
html.dark .git-icon { color: #ff946e; }
html.dark .svn-icon { color: #78b2ff; }
</style>
