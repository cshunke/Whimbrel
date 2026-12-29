# Kestrel Coding Standards (Review Reference)

Read during `/code-review`. Mechanical checks (`vue-tsc`, `cargo clippy`, Vitest, Rust integration tests) run via `make check` and `make test`; this file covers judgement calls and cross-file conventions.

## Cross-File Contracts

- **Rust ↔ TypeScript models**: Every `#[serde(rename_all = "camelCase")]` struct returned by a Tauri command or emitted as an event must have a matching interface in `apps/desktop/src/types/svn.ts` (or `src/lib/git.ts` for Git engine types), referenced by callers instead of inline anonymous object types.
- **Command placement**: Git-only `#[tauri::command]` wrappers live in `src-tauri/src/git_commands.rs`; SVN and shared/AI orchestration commands live in `src-tauri/src/commands.rs`.
- **i18n placement**: Git-only keys go in `apps/desktop/src/lib/i18n-git.ts`, SVN and shared keys in `apps/desktop/src/lib/i18n.ts`. Every key must exist in both `en-US` and `zh-CN`.

## Domain Language

- Follow `GLOSSARY.md`: use **Workspace** (工作区) for a local Git working tree or Subversion working copy in user-visible copy; avoid "repo" or "project" when referring to the local copy.

## Frontend Craft

- **Init order in `<script setup>`**: Declare `ref`/`computed` state before any `watch(..., { immediate: true })` that reads or writes it.
- **Virtual scroll & timers**: Any view using `requestAnimationFrame` or `ResizeObserver` must cancel/disconnect in `onUnmounted`/`onBeforeUnmount`, and virtual windows must clamp cleanly when the backing list shrinks.
- **Destructive actions**: Every destructive or overwriting user action (including SVN `mine-full` / `theirs-full` and AI-triggered destructive tools) routes through the store's `askConfirm(..., danger: true)`.
