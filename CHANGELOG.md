# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project adheres to semantic versioning within `0.2.x` until a planned minor/major release.

## [Unreleased]

### Changed

- Extracted working-copy selection, status refresh, diff loading, and working-copy action helpers from the workspace store into `workingCopyActions.ts`; `workspace.ts` is now ~1400 lines with 12 focused store modules.
- Split the curated Guide index into per-area data modules (`guideIndexCore`, `guideIndexSvn`, `guideIndexGit`, `guideIndexShared`) behind the unchanged `guideIndex.ts` exports.
- Extracted Sidebar working-copy and repository row components plus the cursor drag/drop composable (`useSidebarDrag.ts`), and moved path/branch short-display helpers to tested `sidebarDisplay.ts`.
- Expanded Playwright E2E coverage to 8 scenarios, adding Git history/commit preview, SVN log/revision diff, and SVN commit-draft persistence flows.
- Extracted commit-draft and lifecycle actions (`init`, appearance, notifications/error handling) from the workspace store, and moved `GitRefsPanel`, `GitWorkspaceView`, `GitHistoryView`, `WorkingCopyView`, and `DiffViewer` state/handlers into dedicated `use*` composables.
- Split Git-only i18n catalogs into `i18n-git-en.ts` and `i18n-git-zh.ts` behind the unchanged `gitMessages` export.
- Split the Rust Git engine `git.rs` into `git/{clone,query,action}.rs` submodules and interactive rebase logic into `git/rebase.rs` while preserving all public `git::*` paths and re-exports.
- Moved `LogView` state/handlers into `useLogView.ts` and extracted the Git refs context menu into `GitRefsContextMenu.vue`.

### Documentation

- Added bug report / feature request issue templates, a pull request checklist, `SUPPORT.md`, and the Contributor Covenant `CODE_OF_CONDUCT.md`.

## [0.2.5] - 2026-12-31

### Changed

- Split the Tauri command handlers, `SvnOps` methods, i18n catalogs, workspace store actions, and `SettingsModal` tabs into focused modules while keeping public interfaces unchanged.
- Release uploads now include `SHA256SUMS` generated from GitHub asset digests, and unsigned macOS builds are ad-hoc signed while keeping the signature verification gate.

## [0.2.4] - 2026-12-31

### Added

- Release code-signing and notarization wiring for macOS (Developer ID + notary tool) and Windows (Authenticode with SHA-256 timestamping), with post-build signature/notarization verification and fail-fast validation for partial signing secrets.
- Stronger updater manifest verification: `latest.json` must match the tag, cover all supported platforms with signatures, and reference only uploaded assets of the current release.
- `SECURITY.md` with vulnerability reporting, supported versions, threat model (local workspaces, credentials, AI prompt injection, updates, supply chain), and user hardening guidance.
- GitHub private vulnerability reporting and Dependabot security updates; weekly and PR/push supply-chain audit workflow (`cargo audit`, `bun audit`, SHA-pinned action enforcement).
- `CONTRIBUTING.md`, `CHANGELOG.md`, and tracked architecture decision records in `docs/adr/`.
- Platform-aware shortcut labels (`{mod}` / `{shift}` placeholders) so Windows shows `Ctrl` / `Ctrl+Shift` instead of macOS symbols.
- Playwright browser E2E smoke suite (`apps/desktop/e2e/`) using a deterministic Tauri IPC mock, covering SVN workspace boot/diff, settings shortcut copy, command palette, welcome state, and Add Workspace dialog.
- Dependabot configuration for Cargo, Bun, and GitHub Actions dependencies, ignoring major upgrades for Cargo/Bun so breaking upgrades are handled deliberately.

### Changed

- Updated repository URLs and updater endpoint to `github.com/cshunke/Whimbrel`.
- Upgraded `quick-xml` to 0.41 (fixes RUSTSEC-2026-0194 / RUSTSEC-2026-0195), replaced unmaintained `chrono` with `jiff`, and upgraded `notify` to 8; minimum Rust version is now 1.88.
- Upgraded `vitest` to 5.1 and `vue-tsc` to 3.4 (fixes critical Vitest/Tinypool advisories and vulnerable `minimatch` transitive dependency); `bun audit` now reports zero vulnerabilities.
- Added `.cargo/audit.toml` allowlist with justification for `zbus`/`zvariant` advisories that come only from a disabled optional `keyring` feature and are absent from every target dependency tree.
- Release gates now run `cargo audit` and `bun audit`.

### Fixed

- Windows UI copy no longer shows `⌘` shortcuts in i18n strings.

## [0.2.3] - 2026-12-30

### Added

- Streaming `git clone --progress` progress bar with details log and cancellation; cancelling kills the clone process and cleans up a destination directory created by the clone.

### Changed

- **Breaking:** renamed the application from Kestrel to Whimbrel: product name, bundle identifier (`com.whimbrel.svn`), keychain services, config directory, crate/library names (`whimbrel-core`, `whimbrel_lib`, `whimbrel`), icons, prompts, docs, and CSS/asset names. The GitHub repository is now `cshunke/Whimbrel`.
- Windows CI test isolation hardened: pinned line endings/autocrlf in Git fixtures, non-blocking fake HTTP server teardown, `--non-interactive` for raw SVN test commands, and Windows-correct path traversal wording.

## [0.2.2] - 2026-12-30

### Added

- Diff search (`⌘F` / `Ctrl+F`) with match highlighting and navigation.
- Git commit signing settings (enabled toggle, format, signing key).
- Full-history search by message, author, or code (`-S`).
- Interactive rebase modal with plan editing, queued commit messages, conflict continue/abort.
- SVN Resolve Conflicts dialog: read-only conflict detail, all six accept modes, tree/property/binary conflicts, manual merge tab, AI merge preview, quick actions for editor/merge tool, and commit guard for unresolved conflicts.

### Fixed

- Windows: hide console windows spawned for Git/SVN commands and normalize workspace paths with `dunce::canonicalize`.

## [0.2.1] - 2026-12-30

### Added

- In-app Guide: curated feature index, inspect-mode entry points, transcript command explanations with CLI mappings, grounded answers, and Guide actions routed through existing Operations with confirmation.
- AI merge for SVN text conflicts with preview and one-confirm apply.
- Shared concise AI output contract and folded AI answers.
- SVN: update working copy to a specific revision.

## [0.2.0] - 2026-12-29

### Added

- Git HTTPS authentication with keychain-backed credentials, askpass helper, and provider sign-in.
- Deferred AI keychain read until the AI settings tab opens.
- README updates for AI assistant, commit drafts, and diff navigation.

## [0.1.2] - 2026-12-29

### Added

- Per-workspace Commit Draft persistence and hardened draft restore/clearing.
- Shared keyboard-focusable context menu used by sidebar, SVN list, Git refs, and changed-file menus.
- Diff virtual geometry with dynamic row heights and wrap support.
- Git keyboard navigation for changed files and History/Blame refresh routing.
- AI assistant near-bottom scroll follow and "Jump to latest".
- Checkout destination folder derivation fallbacks.

### Fixed

- File watcher freeze when switching workspaces; stale History selection; in-flight commit dialog locking; Intel macOS release builds on `macos-15-intel`.

## [0.1.1] - 2026-12-29

### Added

- Virtualized large diff views and Git changed-file lists.
- Confirmation for destructive SVN conflict resolution with remaining-marker warning.

### Fixed

- Resolved SVN log paths against subdirectory working copies; kept `Cargo.toml` as the single version source.

## [0.1.0] - 2026-12-29

### Added

- Initial Whimbrel (formerly Kestrel) Git and Subversion desktop client: workspaces, working-copy operations, history/blame, diffs, shelves, repository browser, AI assistant, Git support, application updater with signed releases, and audit fixes.
