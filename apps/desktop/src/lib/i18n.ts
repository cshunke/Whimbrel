import { computed, ref } from "vue";
import { modifierSymbols } from "./platform";
import type { LocaleSetting } from "@/types/svn";
import { enMessages } from "./i18n-en";
import { zhMessages } from "./i18n-zh";

const messages = {
  "en-US": enMessages,
  "zh-CN": zhMessages,
} as const;


export type MessageKey = keyof (typeof messages)["en-US"];

const localeSetting = ref<LocaleSetting>("system");

function detectSystemLocale(): "zh-CN" | "en-US" {
  if (typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("zh")) {
    return "zh-CN";
  }
  return "en-US";
}

export const effectiveLocale = computed<"zh-CN" | "en-US">(() =>
  localeSetting.value === "system" ? detectSystemLocale() : localeSetting.value
);

export function setAppLocale(next: LocaleSetting) {
  localeSetting.value = next;
}

export function getAppLocale(): LocaleSetting {
  return localeSetting.value;
}

export function getMessageCatalog(locale: "en-US" | "zh-CN"): Record<string, string> {
  return messages[locale] as Record<string, string>;
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const dict = messages[effectiveLocale.value] ?? messages["en-US"];
  const text: string = dict[key] ?? messages["en-US"][key] ?? key;
  const symbols = modifierSymbols();
  const merged: Record<string, string | number> = {
    mod: symbols.mod,
    shift: symbols.shift,
    modShift: symbols.modShift,
    ...params,
  };
  // Replace in one pass with a callback so values containing `$&`, `$'` or `{other}`
  // are kept literal and never re-expanded by later parameters.
  return text.replace(/\{([A-Za-z0-9_]+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(merged, name) ? String(merged[name]) : match
  );
}

export function useI18n() {
  return {
    t,
    localeSetting,
    effectiveLocale,
    setAppLocale,
  };
}