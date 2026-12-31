<h1 align="center">
  <img src="src-tauri/icons/128x128.png" alt="" width="80"><br>
  Whimbrel
</h1>

<p align="center">
  <strong>An open-source SVN client (Subversion GUI) and Git desktop client</strong><br>
  Free alternative to TortoiseSVN, Cornerstone, Versions, SmartSVN, and Sourcetree<br>
  macOS · Windows · Linux
</p>

<p align="center">
  <a href="#download"><strong>Download</strong></a> ·
  <a href="#quick-start">Run from source</a> ·
  <a href="https://github.com/cshunke/Whimbrel/releases">Releases</a> ·
  <a href="https://github.com/cshunke/Whimbrel/issues">Issues</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="https://github.com/cshunke/Whimbrel/releases/latest"><img src="https://img.shields.io/github/v/release/cshunke/Whimbrel?style=flat-square" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/cshunke/Whimbrel?style=flat-square" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-blue?style=flat-square" alt="Platforms: macOS, Windows, Linux">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/ui-preview/working-copy-dark.png">
    <img src=".github/ui-preview/working-copy-light.png" alt="Whimbrel showing an SVN working copy with changed files and a side-by-side diff" width="900">
  </picture>
</p>

Whimbrel is a free, open-source SVN client and Git desktop client for macOS, Windows, and Linux — a graphical Subversion client (SVN GUI) for teams that still rely on SVN, and a lightweight Git client for everything else. It is an open-source alternative to TortoiseSVN, Cornerstone, Versions, SmartSVN, and Sourcetree, including a TortoiseSVN alternative for Mac and Linux: open an SVN working copy or Git repository, review changes side by side, commit, inspect the log and blame, manage branches and merges, and resolve conflicts without a terminal or a subscription.

Switch between Git repositories and SVN working copies in one window. Select a file to compare changes side by side. Save in your editor and Whimbrel refreshes the active workspace automatically.

## Review changes and history

| Git | Subversion |
| --- | --- |
| ![Git changes and diff](.github/ui-preview/git-changes.png) | ![SVN revision log and file diff](.github/ui-preview/svn-log.png) |
| **Stage by hunk.** Split edits to one file across several commits while keeping the remaining changes in your working tree. | **Trace a change.** Search the log, select a revision, and open a file to see which lines changed. |
| ![Git branch graph and commit details](.github/ui-preview/git-history.png) | ![Workspaces and actions in the command palette](.github/ui-preview/command-palette.png) |
| **Explore another branch.** Follow the graph and inspect individual commits without switching branches. | **Find an action.** Use the command palette to find a working copy, run an update, or start a merge. |

- **Merges and conflicts.** Preview an SVN merge with a dry run. For Git conflicts, compare both versions while editing the result in the center pane.
- **Image comparison.** Review SVN image changes side by side or drag a slider across the two versions.
- **Diff navigation.** Toggle word wrap, jump between changes, and copy the relative path from the diff toolbar.
- **AI Merge for SVN conflicts.** For a text conflict, AI merges your side, the base, the repository side, and the marked-up working file, previews the result, then writes it back and marks the conflict resolved in one confirmation.
- **In-app Guide.** Click the Guide button, then click any view, control, dialog, error, empty state, or transcript command to have AI explain it in place. Answers come from Whimbrel's curated feature index, and a suggested action button (labelled with the Operation, e.g. **Update working copy**) runs the matching Operation or tool under the usual confirmation rules.
- **Optional AI assistant.** Connect your own OpenAI-compatible endpoint for streaming answers with workspace tools, review selected changes, draft commit messages, summarize revisions, split a Git commit, or suggest a conflict merge. Your OS credential store holds the API key.

## Download

Grab the latest installer from [GitHub Releases](https://github.com/cshunke/Whimbrel/releases/latest):

| Platform | Installer |
| --- | --- |
| macOS (Apple Silicon) | `Whimbrel-<version>_aarch64.dmg` |
| macOS (Intel) | `Whimbrel-<version>_x64.dmg` |
| Windows x64 | `Whimbrel-<version>_x64-setup.exe` or `.msi` |
| Linux x64 | `.deb`, `.rpm`, or `.AppImage` |

Whimbrel is free and open source under the MIT License. Release installers are code-signed and notarized when the Apple and Windows signing secrets are configured in the repository. Without the Apple certificate, macOS bundles are ad-hoc signed but not notarized; Gatekeeper and SmartScreen may still warn on first launch. Linux in-app updates require the AppImage build.

## Quick start

To run from source, install [Rust](https://rustup.rs/) 1.88 or later, [Bun](https://bun.sh/), the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/), and the CLI for your project (`git` or `svn`). Linux also needs `libdbus-1-dev`.

```bash
git clone https://github.com/cshunke/Whimbrel.git
cd whimbrel
bun install
bun run dev:tauri
```

### Open a project

| Project | How to open it |
| --- | --- |
| Existing local project | Choose **Workspaces → + → Local Folder**. Selecting a Git subdirectory opens the repository root. |
| Git repository | Choose **Git Clone**, enter a URL or local path, and select a new or empty destination. |
| SVN repository | Select a directory in the remote repository browser and choose **Checkout**. |

Git uses your system Git credential helper or SSH agent. Whimbrel manages SVN bookmarks and credentials separately.

## Feature reference

<details>
<summary>Workspaces, settings, and AI</summary>

- **Command Palette** (⌘K): switch workspace, repository, or tab, and run common actions such as update, commit, branch/merge, shelves, health check, Show in File Manager, Open in Terminal, or the working-copy graph.
- **Settings** (⌘,): Light / Dark / System theme, accent color, app icon, language (English, 简体中文, System), font sizes, default view and diff modes, global ignore patterns, external diff / merge / editor / terminal tools, SVN binary path, HTTP proxy, and the AI endpoint, model, and prompt templates.
- **Application Updates**: **Settings → About** shows the current version and checks GitHub Releases for a newer one. A found update downloads and installs in-app, then asks to restart. Linux in-app updates require the AppImage build.
- **Live file watching** refreshes the active workspace when files change outside Whimbrel.
- **Commit Drafts**: each workspace keeps its unsent commit message (plus the selected unversioned files for SVN) when you close the dialog, switch workspaces, or restart Whimbrel. A successful commit clears the draft.
- **Keyboard navigation**: changed-file lists move with ↑/↓ (Space toggles the SVN checkbox), and context menus open from the keyboard with the Menu key or Shift+F10.
- **AI assistant** (optional): talks to an OpenAI-compatible endpoint with the API key held in the OS credential store (macOS Keychain, Windows Credential Manager, Secret Service on Linux). Responses stream as they arrive with a **Stop** button and **Jump to latest**; it generates commit messages (and can split Git changes into atomic groups), reviews selected changes with clickable file paths that jump to the file, summarizes revisions, suggests conflict merges, and answers questions with tool access to the workspace (status, diffs, repository file reads and search, branches and tags, log, blame, properties, health, shelves, remote listing). Answers are conclusion-first and concise; long detail folds behind an expandable section. Write actions run only after you confirm them.
- **Guide**: one **Guide** button activates inspect mode: click any annotated view, control, dialog, error, empty state, or transcript command to get an in-place explanation from Whimbrel's curated feature index, saying so explicitly when an answer is not in the index. Press Esc or toggle the button again to leave inspect mode. A suggested action button, labelled with the Operation name (for example **Update working copy**), runs a whitelisted Operation or Assistant Tool through the existing confirmation rules (destructive actions keep the danger confirmation). Covers Git and SVN views, and explains recorded commands by mapping them to their Operation.

</details>

<details>
<summary>Git branches, history, and conflicts</summary>

- Review staged and unstaged text and image changes separately. Stage and unstage files or individual hunks without touching the working tree. Discard restores a tracked file from the index and preserves staged edits. Use ↑/↓ to move through changed files, and the diff toolbar to jump between changes, toggle word wrap, and copy the relative path.
- Commit the index with **⌘ Enter** in the message field. Amend replaces the last commit and keeps its message if the field is empty. With AI configured, **AI Split** groups changed files into atomic commits; choose a group to stage it with its message.
- Create and switch local branches, merge (fast-forward or `--no-ff`), rebase onto local or remote branches, fetch, pull with fast-forward only, and push. The first push of a branch without an upstream sets one on `origin`.
- **HTTPS authentication**: when a fetch, pull, push, or clone needs credentials, Whimbrel prompts in-app and saves them in the OS credential store for that host; existing Git credential helpers and SSH agents still take priority. GitHub and GitLab offer browser sign-in when OAuth client ids are configured, and Gitee, GitHub, and GitLab include personal-access-token links.
- Open **Branches & Stash** to search branches and tags, rename local branches, safely delete merged branches, or create a local branch tracking a remote branch. Selecting a name opens its history without switching branches.
- Stash tracked edits and optionally include untracked files. Select a stash to review changes by file. Apply keeps the stash, Pop removes it after a successful apply, and Drop removes it without applying.
- **History** pages through commits for the current branch, all branches and tags, or a selected reference. Search the loaded commits by subject, author or hash. Drag the separators to resize the graph, changed files and diff.
- Right-click a commit or open its **…** menu to copy the full hash, check out a detached HEAD, cherry-pick, revert, or reset. Commit or stash tracked edits before changing history. Soft reset preserves the index, while mixed reset restores the index to the selected commit. Both keep working files.
- Resolve merge, rebase, cherry-pick, or revert conflicts in the three-pane conflict editor (Ours / Result / Theirs + Base inspection, per-conflict and whole-file choices, binary and delete-conflict handling, and **AI Merge** for a suggested whole-file resolution), then choose **Continue** or **Abort**. Cherry-picking and reverting merge commits are unsupported.

</details>

<details>
<summary>SVN working copies, image comparison, and merges</summary>

- **3-Pane Workspace**: Working Copies + Repositories dual sidebar, macOS Overlay titlebar, Light & Dark theme toggle.
- **Working Copy**: Flat / Directory Tree modes, status filters (`Changed`, `Conflicted`, `Unversioned`, `Locked`, `All`), real-time search, **Changelist** grouping, **Lock / Unlock**, **Cleanup**, and inline conflict resolution (`Mine` / `Theirs` / `Resolved`). Text conflicts also offer **AI Merge**: preview a whole-file merge built from the conflict artifacts and marked-up working file, then write it back and run `svn resolve --accept working` in one confirmation. Use ↑/↓ to move through entries and Space to toggle the checkbox.
- **Shelves**: save the selected files, or every changed versioned file, as a local patch, then restore or delete it later.
- **Health**: working copy summary with revision, mixed-revision and last-changed details, and counts for modified, added, deleted, conflicted, missing, unversioned, and locked items.
- **Commit checks**: the commit dialog flags advisory issues before committing — large files, conflict markers, trailing whitespace, mixed line endings, missing final newline, secret-looking strings, and debug prints. Warnings never block the commit.
- **Diff Viewer**: Side-by-side & Unified text diff with word wrap, **Previous / Next change** navigation, copy relative path, plus **Image Side-by-Side & Overlay Slider** comparison for PNG/JPG/WebP/GIF/SVG assets.
- **Commit / Log / Blame / Repo Browser**: Checked-file commit dialog with recent message history (the draft message and selected unversioned files persist per workspace), searchable revision log with per-file diff, line-by-line blame, and a remote repository browser for checking out directories.
- **Branch / Switch / Merge**: Switch URL, Merge (with Dry Run preview), and Branch/Tag creation (`svn copy`).
- **Native Integration**: Credentials stored in the OS credential store, Show in File Manager, Open in Terminal, and a live **SVN Transcript** console.

</details>

## FAQ

**Is Whimbrel a free SVN client?**
Yes. Whimbrel is free and open source under the MIT License, with no account, license key, or subscription. Everything runs locally on your machine, and there is no telemetry.

**Can I use Whimbrel as a TortoiseSVN alternative on macOS, Windows, or Linux?**
Yes. Whimbrel covers the daily SVN workflow — working copy status, update, commit, log, blame, text and image diffs, branch/tag/merge with dry-run preview, switch, cleanup, lock/unlock, shelves, and conflict resolution — with the same interface on all three platforms. Unlike TortoiseSVN it is a standalone app and does not add Windows Explorer icon overlays.

**Does Whimbrel work with Git too?**
Yes. Whimbrel is both an SVN client and a Git client: stage by hunk, commit or amend, manage branches, fetch/pull/push, stash, inspect the commit graph, rebase, cherry-pick, revert, reset, and resolve conflicts in a three-pane editor. Git and SVN workspaces can stay open in the same window.

**Does Whimbrel upload my code or data anywhere?**
No. All version-control operations run locally through your installed `svn` and `git` binaries. The optional AI assistant only talks to the OpenAI-compatible endpoint you configure, and your API key is stored in the OS credential store.

**What is a good free SVN client for macOS?**
Whimbrel is a free, open-source SVN client for macOS (Apple Silicon and Intel), Windows, and Linux. It covers the everyday Subversion GUI workflow: working-copy status, update, commit, log, blame, text and image diffs, branch/tag/merge with dry-run preview, switch, cleanup, lock/unlock, shelves, and conflict resolution.

**Is there a TortoiseSVN alternative for Mac or Linux?**
Yes. TortoiseSVN is Windows-only and integrates with Explorer; Whimbrel is a standalone cross-platform SVN client with the same interface on macOS, Windows, and Linux.

**Can I use SVN without the command line?**
Yes. Whimbrel wraps your installed `svn` binary in a graphical SVN client — browse working-copy changes, review diffs and image changes, commit, update, branch, merge, switch, resolve conflicts, and browse remote repositories from one window.

**Is Whimbrel an open-source alternative to Cornerstone, Versions, or SmartSVN?**
Yes. Whimbrel is free and open source under the MIT License, and it also includes a Git client in the same window.

**Which platforms are supported?**
macOS (Apple Silicon and Intel), Windows x64, and Linux x64 (`.deb`, `.rpm`, AppImage).

## Development

Follow the [quick start](#quick-start) to set up your environment. The full test suite requires Git, SVN, and `svnadmin`.

```bash
bun install
make dev        # Launch Whimbrel desktop app (Tauri 2 + Vite)
make check      # Run TypeScript typecheck + Rust workspace check
make test       # Run Vitest + Rust Git and SVN integration tests
make build      # Build the native bundle for the host OS
```

`make build` (or `bun run tauri build`) bundles for the host platform: `.app` / `.dmg` on macOS, MSI / NSIS on Windows, `.deb` / `.rpm` / AppImage on Linux. On Windows use the `bun run` scripts directly, or `make` from Git Bash / WSL.

If port 1420 is already in use (for example another Tauri app is running), start the dev server on another port with `WHIMBREL_DEV_PORT=1421 make dev`. The Vite server, Tauri `devUrl`, and dev CSP all follow `WHIMBREL_DEV_PORT`.

Guide answers are grounded in the curated feature index in `apps/desktop/src/lib/guideIndex.ts` (CLI command mappings live in `apps/desktop/src/lib/guideCommands.ts`). Update the index alongside any user-facing view, control, Operation, error, empty state, or recorded command so Guide answers stay accurate, and annotate the element with `data-guide-view`, `data-guide-control`, `data-guide-dialog`, `data-guide-surface`, `data-guide-command`, or `data-guide-error` so Guide inspect mode can pick it.

<details>
<summary>Architecture and release process</summary>

### Architecture

```text
whimbrel/
├── crates/whimbrel-core/   # Rust Git and SVN CLI engines, workspace detection, credential store, config
├── src-tauri/             # Tauri 2 shell (Overlay titlebar on macOS, file watcher, OS integration)
└── apps/desktop/          # Vue 3 + TypeScript + Pinia + Tailwind v4 UI
```

### Releasing

1. Bump `version` in the root `Cargo.toml` (`[workspace.package]`) — it is the single source of version truth. `src-tauri/Cargo.toml` inherits it via `version.workspace = true` and `tauri.conf.json` declares no `version`, so nothing else needs bumping; the release workflow fails if either of those stops being true.
2. Commit, then push the matching tag: `git tag v0.2.0 && git push origin v0.2.0`.
3. The `Release` workflow aborts if the tag does not match `Cargo.toml` or if the release gates fail. It then builds macOS (arm64 + x86_64), Windows x64, and Linux x64 AppImage bundles, publishes the GitHub Release, and uploads `latest.json` for the Application Update endpoint. Tags containing a hyphen (for example `v0.2.0-rc.1`) are published as prereleases.

Update artifacts are signed with `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` Actions secrets so installed apps can verify in-app updates. Keep the private key and its password backed up: without them no further updates can be published to installed apps. The publish step also verifies that `latest.json` covers all supported platforms and points only to uploaded assets of the current release.

Desktop installer code signing is enabled by adding platform secrets:

- **macOS signing + notarization:** `APPLE_CERTIFICATE` (base64 `.p12` Developer ID Application), `APPLE_CERTIFICATE_PASSWORD`, optional `APPLE_SIGNING_IDENTITY`, plus either `APPLE_ID` / `APPLE_PASSWORD` / `APPLE_TEAM_ID` or App Store Connect API key credentials `APPLE_API_KEY` / `APPLE_API_ISSUER` / `APPLE_API_KEY_CONTENT`.
- **Windows Authenticode signing:** `WINDOWS_CERTIFICATE` (base64 `.pfx`) and `WINDOWS_CERTIFICATE_PASSWORD`. The workflow imports the certificate and signs with SHA-256 plus a trusted timestamp.

Partial signing configuration fails the release before building. When secrets are present, release verification checks the macOS code signature, notarization tickets, and Windows signatures on the built installers; otherwise bundles are built ad-hoc signed on macOS and unsigned on Windows so forks and local runs still work. The publish step also uploads a `SHA256SUMS` file generated from GitHub release asset digests.

</details>

## License

Licensed under the [MIT License](LICENSE).
