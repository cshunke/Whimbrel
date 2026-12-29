export interface KeyboardTargetLike {
  tagName?: string | null;
  isContentEditable?: boolean;
  role?: string | null;
  type?: string | null;
  getAttribute?: (name: string) => string | null;
}

export type GitChangeSource = "working" | "staged";

export interface GitChangeEntry {
  source: GitChangeSource;
  file: string;
  conflicted: boolean;
}

export interface GitChangeChoice {
  source: GitChangeSource;
  file: string;
}

export type ChangesListKeyAction =
  | "close-context-menu"
  | "next"
  | "previous"
  | "toggle"
  | null;

const NON_TEXT_INPUT_TYPES = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "file",
  "range",
  "color",
  "hidden",
  "image",
]);

const INTERACTIVE_TAGS = new Set([
  "BUTTON",
  "A",
  "INPUT",
  "SELECT",
  "TEXTAREA",
  "SUMMARY",
  "OPTION",
]);

const INTERACTIVE_ROLES = new Set([
  "button",
  "checkbox",
  "radio",
  "link",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "switch",
  "tab",
  "option",
  "combobox",
  "textbox",
  "spinbutton",
  "slider",
]);

function tagName(target: KeyboardTargetLike | null | undefined): string {
  return target?.tagName?.toUpperCase() ?? "";
}

function attribute(target: KeyboardTargetLike, name: string): string | null {
  if (typeof target.getAttribute === "function") {
    const value = target.getAttribute(name);
    if (value !== null && value !== undefined) return value;
  }
  if (name === "role") return target.role ?? null;
  if (name === "type") return target.type ?? null;
  return null;
}

/**
 * Text-entry controls keep their own keyboard handling: search fields,
 * textareas, and contentEditable surfaces must never navigate the changes
 * list or toggle selection.
 */
export function isTextEntryTarget(target: KeyboardTargetLike | null | undefined): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = tagName(target);
  if (tag === "TEXTAREA") return true;
  if (tag === "INPUT") {
    const type = (attribute(target, "type") ?? "text").toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

/**
 * Interactive controls handle Space natively (activating a button, toggling a
 * checkbox, following a link), so the list must not hijack it.
 */
export function isInteractiveTarget(target: KeyboardTargetLike | null | undefined): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;
  if (INTERACTIVE_TAGS.has(tagName(target))) return true;
  const role = attribute(target, "role")?.toLowerCase();
  return !!role && INTERACTIVE_ROLES.has(role);
}

function consumesArrowKeys(target: KeyboardTargetLike | null | undefined): boolean {
  return isTextEntryTarget(target) || tagName(target) === "SELECT";
}

/**
 * Resolves a key press for the changes list into a single action. Escape wins
 * over every other condition so an open context menu always closes first.
 * Arrow keys stay active when focus is on a button (row actions or toolbar
 * buttons), while text-entry and select controls keep them. Space acts on the
 * list only when focus is not on an interactive control.
 */
export function resolveChangesListKey(
  key: string,
  target: KeyboardTargetLike | null | undefined,
  options: { contextMenuOpen?: boolean } = {}
): ChangesListKeyAction {
  if (key === "Escape") return options.contextMenuOpen ? "close-context-menu" : null;
  if (key === "ArrowDown") return consumesArrowKeys(target) ? null : "next";
  if (key === "ArrowUp") return consumesArrowKeys(target) ? null : "previous";
  if (key === " " || key === "Spacebar") {
    return isInteractiveTarget(target) ? null : "toggle";
  }
  return null;
}

/**
 * Resolves the next keyboard-selected Git change. Selection moves to the
 * adjacent row across both groups; conflicted entries are never selected.
 */
export function resolveGitChangeSelection(
  entries: readonly GitChangeEntry[],
  current: GitChangeChoice | null,
  direction: "next" | "previous"
): GitChangeEntry | null {
  if (entries.length === 0) return null;
  const currentIndex = current
    ? entries.findIndex((entry) => entry.source === current.source && entry.file === current.file)
    : -1;
  const nextIndex =
    direction === "next"
      ? currentIndex < 0
        ? 0
        : Math.min(entries.length - 1, currentIndex + 1)
      : currentIndex < 0
        ? entries.length - 1
        : Math.max(0, currentIndex - 1);
  const next = entries[nextIndex];
  return next && !next.conflicted ? next : null;
}
