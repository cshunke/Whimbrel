import { computed } from "vue";
import { useWorkspaceStore } from "@/stores/workspace";
import { useI18n } from "@/lib/i18n";
import type { AppSettings } from "@/types/svn";

export function useSettingsForm() {
  const store = useWorkspaceStore();
  const { t } = useI18n();
  const settings = computed(() => store.config.settings);

  async function patch(partial: Partial<AppSettings>) {
    await store.saveSettings({
      ...settings.value,
      ...partial,
    });
  }

  function patchPrompt(key: string, value: string) {
    patchAi({ [key]: value } as Partial<AppSettings["ai"]>);
  }

  async function patchAi(partial: Partial<AppSettings["ai"]>) {
    await patch({
      ai: {
        ...settings.value.ai,
        ...partial,
      },
    });
  }

  return { store, t, settings, patch, patchAi, patchPrompt };
}
