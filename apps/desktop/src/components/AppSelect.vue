<script setup lang="ts">
import { computed } from "vue";
import { Check, ChevronDown } from "lucide-vue-next";
import {
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
} from "reka-ui";

export interface SelectOption {
  value: string | number;
  label: string;
}

const props = defineProps<{
  modelValue: string | number;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  fullWidth?: boolean;
  mono?: boolean;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: string];
}>();

const EMPTY_SENTINEL = "__whimbrel_empty__";
const encode = (v: string | number) => {
  const s = String(v ?? "");
  return s === "" ? EMPTY_SENTINEL : s;
};
const decode = (v: string) => (v === EMPTY_SENTINEL ? "" : v);

const stringValue = computed({
  get: () => encode(props.modelValue),
  set: (v: string) => emit("update:modelValue", decode(v)),
});
</script>

<template>
  <SelectRoot v-model="stringValue" :disabled="disabled">
    <SelectTrigger
      class="app-select-trigger"
      :class="{ 'w-full': fullWidth, 'font-mono-code tabular-nums': mono }"
    >
      <SelectValue :placeholder="placeholder" class="truncate" />
      <ChevronDown class="size-3.5 shrink-0 opacity-65 ml-2" />
    </SelectTrigger>

    <SelectPortal>
      <SelectContent
        class="app-select-content rounded-xl shadow-2xl p-1 text-[13px]"
        position="popper"
        :side-offset="5"
        :collision-padding="8"
      >
        <SelectViewport class="max-h-64 overflow-y-auto">
          <SelectItem
            v-for="opt in options"
            :key="encode(opt.value)"
            :value="encode(opt.value)"
            class="app-select-item"
            :class="{ 'font-mono-code tabular-nums': mono }"
          >
            <span class="size-3.5 shrink-0 inline-flex items-center justify-center">
              <SelectItemIndicator>
                <Check class="size-3.5" style="color: var(--accent)" />
              </SelectItemIndicator>
            </span>
            <SelectItemText class="truncate">{{ opt.label }}</SelectItemText>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>

<style>
.app-select-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-height: 30px;
  min-width: 120px;
  padding: 4px 10px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--bg-window);
  color: var(--text-primary);
  font-size: 13px;
  line-height: 1.35;
  outline: none;
  cursor: pointer;
  transition: border-color 0.12s ease, background-color 0.12s ease;
}
.app-select-trigger:hover:not(:disabled) {
  border-color: var(--accent);
}
.app-select-trigger:focus-visible,
.app-select-trigger[data-state="open"] {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--bg-selected);
}
.app-select-trigger:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.app-select-content {
  z-index: 95;
  min-width: var(--reka-select-trigger-width);
  max-width: min(320px, 90vw);
  background: var(--bg-surface);
  border: 1px solid var(--border);
  color: var(--text-primary);
}
.app-select-item {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 6px 10px;
  border-radius: 6px;
  outline: none;
  cursor: pointer;
  user-select: none;
}
.app-select-item[data-highlighted] {
  background: var(--bg-selected);
  color: var(--accent);
}
.app-select-item[data-state="checked"] {
  font-weight: 500;
}
</style>
