<script setup lang="ts">
withDefaults(defineProps<{ disabled?: boolean }>(), { disabled: false });
</script>

<template>
  <button
    type="button"
    role="menuitem"
    tabindex="-1"
    class="ctx-item"
    :disabled="disabled"
    :aria-disabled="disabled ? 'true' : undefined"
  >
    <slot />
  </button>
</template>

<style scoped>
.ctx-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 12px;
  text-align: left;
  font-size: 12px;
  line-height: 1.35;
  cursor: pointer;
  transition: background-color 0.1s ease;
  outline: none;
}
.ctx-item:hover:not(:disabled) {
  background: var(--bg-hover);
}
.ctx-item:focus {
  background: var(--bg-selected);
  outline: none;
}
.ctx-item:focus-visible {
  outline: none;
}
.ctx-item:active:not(:disabled) {
  background: var(--bg-selected);
}
.ctx-item:disabled {
  opacity: 0.45;
  cursor: default;
}
</style>
