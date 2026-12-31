export interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  source?: "assistant";
  onConfirm: () => Promise<unknown> | unknown;
  onCancel?: () => Promise<unknown> | unknown;
}

export type MainTab = "changes" | "log" | "blame" | "repo";
export type StatusFilter = "changed" | "conflicted" | "unversioned" | "locked" | "all";

export interface WorkspaceSummary {
  changed: number;
  conflicted: number;
  ahead: number;
  behind: number;
  branch?: string | null;
}

export interface ToastNotice {
  id: number;
  kind: "info" | "success" | "error";
  message: string;
}
