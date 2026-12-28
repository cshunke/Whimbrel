# Kestrel

Desktop Git + Subversion client for macOS, Windows, and Linux: Tauri 2 shell, Rust engines, Vue 3 + Pinia + Tailwind v4.

## Layout

| Path | Role |
| --- | --- |
| `crates/kestrel-core/` | All Git and SVN behavior, workspace detection, config store, credential store, AI client. Plain library, no Tauri types. |
| `src-tauri/` | Thin shell: `#[tauri::command]` wrappers, file watcher, cancel-flag task registry, capabilities, OS shell-outs in `platform.rs`. |
| `apps/desktop/` | Vue UI: stores in `src/stores/`, pure helpers in `src/lib/`, views and modals in `src/components/`. |

A workspace is either Git or SVN (`VcsKind`); the two engines share no code paths. Git UI lives in `Git*.vue`, SVN UI in the remaining components.

## Adding a backend command

1. Implement it in `crates/kestrel-core/`: Git → `src/git.rs` or `src/git/`, SVN → `SvnOps` in `src/ops.rs`.
2. Wrap it as `#[tauri::command]` in `src-tauri/src/commands.rs` (SVN) or `git_commands.rs` (Git), returning `CmdResult<T>` = `Result<T, SerializableError>`.
3. Register it in the `generate_handler!` list in `src-tauri/src/lib.rs`.
4. Add a typed method to `api` in `apps/desktop/src/lib/tauri.ts`.

Done when `make check` and `make test` pass and the new path has a test (see Tests).

Over the bridge, JS passes camelCase argument names and Rust receives snake_case; Tauri converts. A struct sent to the UI needs `#[serde(rename_all = "camelCase")]` and a matching interface in `apps/desktop/src/types/svn.ts` — those two files describe one model, so edit them together.

## Engine rules

- Git spawns through `git::command()` in `src/git.rs`. It adds `--literal-pathspecs`, clears `GIT_DIR` / `GIT_WORK_TREE` / `GIT_INDEX_FILE`, forces `LC_ALL=C`, and disables all interactive prompts (auth is the user's credential helper or SSH agent). A bare `Command::new("git")` loses every one of those.
- SVN spawns through `SvnRunner`: configured binary path, transcript ring buffer, `CancelFlag`. Long-running operations register a task, stream lines via an `OutputCallback`, and emit `task-progress` with `emit_task_done`; follow `svn_update_task` as the template.
- Errors are `SvnError`; `SerializableError` maps each variant to a stable `code`. The UI branches on `code` (`AUTH_REQUIRED` opens the auth dialog, `CANCELLED` stays silent, `EDITOR_NOT_FOUND` has its own message), so existing codes are API — add a new code when the UI needs a new branch.
- Targets macOS, Windows, and Linux: OS-specific shell-outs (file manager, default open, terminal, editor discovery, Windows `.cmd` shims) live behind `#[cfg]` in `src-tauri/src/platform.rs`; `kestrel-core` stays OS-neutral. Credentials go through `keyring` (macOS Keychain, Windows Credential Manager, Secret Service on Linux). Bundle icons need all three formats in `src-tauri/icons/` (png, icns, ico).
- New crates go in the root `Cargo.toml` under `[workspace.dependencies]`, referenced as `.workspace = true`.

## UI rules

- Every visible string goes through `t()`: `src/lib/i18n.ts` for SVN and shared text, `src/lib/i18n-git.ts` for Git. Add the key to both `en-US` and `zh-CN`. `MessageKey` is derived from `en-US`, so a missing English key fails typecheck while a missing Chinese one silently falls back.
- Window, surface, border, text, and accent colors are CSS variables in `src/assets/main.css` (light `:root`, `.dark` override), used inline as `text-[var(--text-secondary)]`. Tailwind palette colors (red, amber, emerald) carry status meaning only: error, warning, success.
- Dialogs are modal components in `src/components/`, opened from store state; destructive actions go through the store's confirm dialog with `danger: true`.
- The custom titlebar overlays the window on macOS only; Windows and Linux keep the native frame, so macOS-only inset padding stays behind the `isMac` check in `TitleBar.vue`.
- Parsing, diff rows, graph layout, ref checks, and other pure logic live in `src/lib/*.ts` with a colocated `*.test.ts`; components stay thin renderers over a store.

## Tests

`make check` and `make test` are the gates.

- Rust integration tests (`crates/kestrel-core/tests/*.rs`) drive the real `git` / `svn` / `svnadmin` binaries against repositories built in a `TempDir`; nothing is mocked. Reuse the `cli()` / `repo()` helpers from the file you extend.
- Vitest covers the pure helpers in `src/lib/` only; there is no component or browser test setup.
- `.github/workflows/ci.yml` runs the gates and bundles on macOS, Windows, and Ubuntu 22.04; a platform-specific change is done only when all three jobs pass.
