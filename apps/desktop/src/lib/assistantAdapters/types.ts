import type { useWorkspaceStore } from "@/stores/workspace";
import type { HygieneIssue } from "@/types/svn";

export type WorkspaceStoreLike = ReturnType<typeof useWorkspaceStore>;

export interface ConfirmDetails {
  paths?: string[];
  addPaths?: string[];
  hygiene?: HygieneIssue[];
  message?: string;
}

export interface AssistantToolResult {
  content: string;
  summary: string;
}

export function clip(text: string, max = 12000): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n... [truncated ${text.length - max} chars]`;
}
