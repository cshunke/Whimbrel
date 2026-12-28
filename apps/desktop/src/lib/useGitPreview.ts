import { ref, shallowRef, watchEffect } from "vue";
import { useWorkspaceStore } from "@/stores/workspace";

// Late reads must never replace a newer file, commit or tab selection.
export function usePreview<T>(
  request: () => Promise<T> | null,
  options?: { keepKey?: () => string | null }
) {
  const store = useWorkspaceStore();
  const data = shallowRef<T | null>(null);
  const pending = ref(false);
  let lastKey: string | null = null;
  watchEffect((onCleanup) => {
    const key = options?.keepKey?.() ?? null;
    const promise = request();
    if (!promise || !key || key !== lastKey) {
      data.value = null;
    }
    lastKey = promise ? key : null;
    pending.value = !!promise;
    if (!promise) return;
    let stale = false;
    onCleanup(() => { stale = true; });
    promise.then((result) => {
      if (!stale) data.value = result;
    }).catch((error) => {
      if (!stale) store.handleError(error);
    }).finally(() => {
      if (!stale) pending.value = false;
    });
  });
  return { data, pending };
}
