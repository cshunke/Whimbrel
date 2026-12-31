# Contributing to Whimbrel

Thanks for helping improve Whimbrel. Bug reports, focused fixes, guide/i18n updates, tests, and documentation improvements are welcome.

## Development setup

Prerequisites:

- Rust 1.88 or newer (`rustup`)
- Bun 1.3 or newer
- The [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS
- `git` and, for SVN work, `svn` + `svnadmin` on `PATH`

```bash
git clone https://github.com/cshunke/Whimbrel.git
cd Whimbrel
bun install
make dev
```

Useful environment variables:

- `WHIMBREL_CONFIG_PATH=/path/to/workspace.json` — run against an isolated config file during manual QA.
- `WHIMBREL_DEV_PORT=1421` — move Vite, Tauri `devUrl`, and allowed dev CSP when port 1420 is busy.

## Gates

Run both gates before opening a pull request:

```bash
make check   # vue-tsc + cargo clippy --workspace --all-targets -- -A clippy::too_many_arguments -D warnings
make test    # cargo test --workspace + vitest run
make test-e2e  # Playwright browser smoke tests against a mocked Tauri IPC (requires `bunx playwright install chromium`)
```

The same checks run in CI on macOS, Windows, and Ubuntu 22.04. Also run dependency audits when you change dependencies:

```bash
cargo audit
bun audit
```

CI runs them too, and `.github/workflows/security.yml` runs them weekly with all GitHub Actions pinned to commit SHAs.

## Code layout

| Path | Role |
| --- | --- |
| `crates/whimbrel-core/` | All Git and SVN behavior, workspace detection, config store, credential store, AI client. Plain library, no Tauri types. |
| `src-tauri/` | Thin Tauri shell: command wrappers, file watcher, cancel-flag task registry, OS shell-outs in `platform.rs`. |
| `apps/desktop/` | Vue 3 + Pinia + Tailwind v4 UI: stores in `src/stores/`, pure helpers in `src/lib/`, views/modals in `src/components/`. |
| `docs/adr/` | Architecture decision records. |
| `.github/workflows/` | CI, security audits, and tag-triggered releases. |

A workspace is either Git or SVN (`VcsKind`); the two engines share no code paths. Git UI lives in `Git*.vue`, SVN UI in the remaining components.

## Backend changes

1. Implement the behavior in `crates/whimbrel-core/` (Git in `git.rs` / `git/`, SVN in `SvnOps` in `ops.rs` or a focused module).
2. Wrap it as a `#[tauri::command]` in `src-tauri/src/commands.rs` (SVN) or `git_commands.rs` (Git), returning `CmdResult<T>`.
3. Register it in the `generate_handler!` list in `src-tauri/src/lib.rs`.
4. Add a typed method to `api` in `apps/desktop/src/lib/tauri.ts` and, if the payload is shared, update the matching Rust and TypeScript models together (`#[serde(rename_all = "camelCase")]`).

Engine rules:

- Git commands must go through `git::command()` in `git.rs` — it adds `--literal-pathspecs`, clears repository environment variables, forces `LC_ALL=C`, disables interactive prompts, and applies configured signing flags. A bare `Command::new("git")` loses those protections.
- SVN commands go through `SvnRunner`: configured binary path, transcript ring buffer, and `CancelFlag`. Long-running operations register a task, stream lines through an `OutputCallback`, and emit `task-progress`/`emit_task_done`; follow `svn_update_task` as the template.
- Errors use `SvnError`; `SerializableError` maps each variant to a stable `code`. The UI branches on codes (`AUTH_REQUIRED`, `CANCELLED`, `EDITOR_NOT_FOUND`, …), so treat existing codes as API and add a new code when the UI needs a new branch.
- Keep `whimbrel-core` OS-neutral. OS-specific shell-outs (file manager, default open, terminal, editor discovery, Windows `.cmd` shims) stay behind `#[cfg]` in `src-tauri/src/platform.rs`.
- Canonicalize paths passed to external binaries with `dunce::canonicalize` (not `std::fs::canonicalize`, which yields verbatim `\\?\` paths on Windows). Build `file://` URLs with `reqwest::Url::from_file_path`, never string formatting.
- Credentials go through `keyring` (macOS Keychain, Windows Credential Manager, Linux Secret Service); never log or persist secrets in config/transcripts.
- New crates go in the root `Cargo.toml` under `[workspace.dependencies]` and are referenced with `.workspace = true`.

## UI changes

- Every visible string goes through `t()`: `apps/desktop/src/lib/i18n.ts` for SVN/shared text, `i18n-git.ts` for Git. Add keys to both `en-US` and `zh-CN`; `MessageKey` is derived from English, so missing English fails typecheck while missing Chinese silently falls back. Use `{mod}` / `{shift}` placeholders for shortcuts instead of hard-coded `⌘`/`Ctrl`.
- Window, surface, border, text, and accent colors are CSS variables in `apps/desktop/src/assets/main.css`. Tailwind palette colors (red, amber, emerald) are reserved for status meaning.
- Dialogs are modal components in `src/components/`, opened from store state. Destructive actions go through the store's confirm dialog with `danger: true`.
- Parsing, diff rows, graph layout, ref checks, and other pure logic live in `src/lib/*.ts` with a colocated `*.test.ts`; components stay thin renderers over a store.
- The custom titlebar overlays the window on macOS only; Windows and Linux keep the native frame, so macOS inset padding stays behind the `isMac` check in `TitleBar.vue`.
- Guide answers come only from the curated index in `src/lib/guideIndex.ts` and CLI mappings in `src/lib/guideCommands.ts`. Update it alongside every user-facing view, control, Operation, error, empty state, or recorded command; action ids must stay in `guideActions.ts`'s whitelist. Annotate new surfaces with `data-guide-*` attributes (`view`, `dialog`, `control`, `surface`, `command`, `error`) so inspect mode can pick them.
- AI output follows the shared concise contract in `src/lib/assistantPrompt.ts` and `crates/whimbrel-core/src/ai/tasks.rs`; format-only tasks keep their format contracts.

## Tests

- Rust integration tests live in `crates/whimbrel-core/tests/*.rs` and the `#[cfg(test)]` module in `ops.rs`. They drive the real `git` / `svn` / `svnadmin` binaries against repositories created in a `TempDir`; nothing is mocked. Reuse existing fixture helpers.
- Keep tests hermetic: pin `core.autocrlf=false`, `core.eol=lf`, `commit.gpgSign=false`, and `core.hooksPath` in Git fixtures; pass `--non-interactive` to raw `svn` commands; close fake HTTP servers promptly and drain unread data before shutdown.
- Vitest covers pure helpers (`src/lib/*.test.ts`), Pinia store contracts, and lightweight SSR view smoke tests (`renderToString`).
- Playwright browser E2E tests live in `apps/desktop/e2e/` and run against the Vite frontend with a deterministic Tauri IPC mock (`mockTauri.ts`); CI runs them on Ubuntu. Keep fixtures deterministic and assert no unhandled IPC commands.
- Add a regression test for every bug fix and a pure-helper/unit test for every new behavior.
- Parser smoke fuzzing (`crates/whimbrel-core/tests/parser_fuzz_smoke.rs`) runs in `cargo test`; coverage-guided `cargo-fuzz` targets live in `fuzz/fuzz_targets/` and are documented in `PERFORMANCE.md` along with Criterion benchmarks (`make bench`).

## Pull requests

- Keep changes focused and describe the user-visible behavior in the PR body.
- Ensure `make check`, `make test`, and dependency audits pass. Required status checks protect `main`; do not merge with a red CI run.
- Update `README.md` / `README.zh-CN.md`, `CHANGELOG.md`, Guide entries, and i18n together with user-facing changes.
- For security issues, follow [SECURITY.md](SECURITY.md) instead of opening a public PR/issue.

## Releasing

Only maintainers release. The version lives in the root `Cargo.toml` `[workspace.package]`; bump it, update `CHANGELOG.md`, commit, then push a matching tag:

```bash
git tag v0.2.4 && git push origin v0.2.4
```

The tag-triggered `Release` workflow verifies the version, runs gates and dependency audits, builds signed bundles when the Apple/Windows signing secrets are present, verifies the updater manifest, and publishes the GitHub Release. Prerelease tags such as `v0.3.0-rc.1` are published as prereleases. Never publish while `main` is red.
