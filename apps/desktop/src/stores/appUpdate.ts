import { computed, ref } from "vue";
import { acceptHMRUpdate, defineStore } from "pinia";
import { getVersion } from "@tauri-apps/api/app";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { t } from "@/lib/i18n";
import {
  appUpdateBusy,
  appUpdateErrorText,
  appUpdateModalDismissable,
  appUpdateProgressPercent,
  appUpdateRetryKind,
  type AppUpdateStatus,
} from "@/lib/appUpdate";

export const useAppUpdateStore = defineStore("appUpdate", () => {
  const currentVersion = ref("");
  const status = ref<AppUpdateStatus>("idle");
  const errorMessage = ref("");
  const availableVersion = ref("");
  const releaseNotes = ref("");
  const downloaded = ref(0);
  const contentLength = ref<number | null>(null);
  const modalOpen = ref(false);
  let pendingUpdate: Update | null = null;

  const progressPercent = computed(() =>
    appUpdateProgressPercent(downloaded.value, contentLength.value)
  );
  const hasContentLength = computed(
    () => Boolean(contentLength.value && contentLength.value > 0)
  );
  const busy = computed(() => appUpdateBusy(status.value));
  const modalDismissable = computed(() => appUpdateModalDismissable(status.value));

  const statusText = computed(() => {
    switch (status.value) {
      case "checking":
        return t("appUpdateChecking");
      case "downloading":
        return t("appUpdateDownloading");
      case "installing":
        return t("appUpdateInstalling");
      case "up-to-date":
        return t("appUpdateUpToDate");
      case "check-failed":
        return t("appUpdateCheckFailed") + " " + errorMessage.value;
      case "install-failed":
        return t("appUpdateInstallFailed") + " " + errorMessage.value;
      case "relaunch-failed":
        return t("appUpdateRelaunchFailed") + " " + errorMessage.value;
      case "ready":
        return t("appUpdateReady");
      default:
        return "";
    }
  });

  const statusTone = computed<"neutral" | "success" | "error">(() => {
    switch (status.value) {
      case "up-to-date":
      case "ready":
        return "success";
      case "check-failed":
      case "install-failed":
      case "relaunch-failed":
        return "error";
      default:
        return "neutral";
    }
  });

  async function loadCurrentVersion() {
    if (currentVersion.value) return;
    try {
      currentVersion.value = await getVersion();
    } catch {
      // Outside the Tauri shell (browser preview) there is no app version.
    }
  }

  async function checkForUpdates() {
    if (busy.value) return;
    if (import.meta.env.DEV) {
      status.value = "check-failed";
      errorMessage.value = t("appUpdateDevDisabled");
      return;
    }
    status.value = "checking";
    errorMessage.value = "";
    availableVersion.value = "";
    releaseNotes.value = "";
    pendingUpdate = null;
    let update: Update | null;
    try {
      update = await check();
    } catch (err) {
      status.value = "check-failed";
      errorMessage.value = appUpdateErrorText(err, t("appUpdateUnknownError"));
      return;
    }
    if (!update) {
      status.value = "up-to-date";
      return;
    }
    pendingUpdate = update;
    availableVersion.value = update.version;
    releaseNotes.value = update.body ?? "";
    modalOpen.value = true;
    await downloadAndInstall();
  }

  async function downloadAndInstall() {
    const update = pendingUpdate;
    if (!update) return;
    modalOpen.value = true;
    downloaded.value = 0;
    contentLength.value = null;
    errorMessage.value = "";
    status.value = "downloading";
    try {
      await update.downloadAndInstall((event) => {
        switch (event.event) {
          case "Started":
            contentLength.value = event.data.contentLength ?? null;
            break;
          case "Progress":
            downloaded.value += event.data.chunkLength;
            break;
          case "Finished":
            status.value = "installing";
            break;
        }
      });
      status.value = "ready";
    } catch (err) {
      status.value = "install-failed";
      errorMessage.value = appUpdateErrorText(err, t("appUpdateUnknownError"));
    }
  }

  async function retryInstall() {
    if (busy.value) return;
    const kind = appUpdateRetryKind(status.value);
    if (kind === "relaunch") {
      await restartNow();
      return;
    }
    if (kind !== "download" || !pendingUpdate) return;
    await downloadAndInstall();
  }

  async function restartNow() {
    modalOpen.value = true;
    try {
      await relaunch();
    } catch (err) {
      status.value = "relaunch-failed";
      errorMessage.value = appUpdateErrorText(err, t("appUpdateUnknownError"));
      modalOpen.value = true;
    }
  }

  function closeModal() {
    if (!modalDismissable.value) return;
    modalOpen.value = false;
  }

  return {
    currentVersion,
    status,
    statusText,
    statusTone,
    errorMessage,
    availableVersion,
    releaseNotes,
    progressPercent,
    hasContentLength,
    modalOpen,
    busy,
    modalDismissable,
    loadCurrentVersion,
    checkForUpdates,
    retryInstall,
    restartNow,
    closeModal,
  };
});

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useAppUpdateStore, import.meta.hot));
}
