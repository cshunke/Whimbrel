<p align="center"><img src="src-tauri/icons/128x128.png" alt="" width="88"></p>

# Kestrel

**One desktop app for Git and Subversion (SVN).**

Keep code in Git and artwork in SVN? Open your existing projects in Kestrel and switch workspaces to stage individual hunks, compare images with a slider, or trace a line of code back to the revision that changed it.

Free and open source · macOS, Windows, and Linux · English and Simplified Chinese

[**Run from source**](#development) · [Follow releases](https://github.com/cshunke/kestrel/releases) · [Report an issue](https://github.com/cshunke/kestrel/issues) · [简体中文](README.zh-CN.md)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/ui-preview/working-copy-dark.png">
    <img src=".github/ui-preview/working-copy-light.png" alt="Kestrel showing an SVN working copy with changed files and a side-by-side diff" width="900">
  </picture>
</p>

## Everyday workflows

- **Split a Git change into focused commits.** Fixed a bug and reformatted the same file? Stage just the hunks that fix the bug and leave the formatting edits in your working tree.
- **Spot small changes in SVN artwork.** Compare images side by side or drag the overlay slider to check edges, spacing, and colors.
- **Preview merges and resolve conflicts.** Preview an SVN merge with a dry run. For Git conflicts, compare both versions while editing the result in the center pane.
- **Bring your own AI assistant.** Connect an OpenAI-compatible endpoint to review selected changes, draft commit messages, or summarize revisions.

## Screenshots

| | |
| --- | --- |
| ![Command palette](.github/ui-preview/command-palette.png)<br>**Command palette** — switch workspaces, tabs, and run actions from ⌘K | ![SVN revision log](.github/ui-preview/svn-log.png)<br>**SVN log** — browse revisions with a per-file diff preview |
| ![Git history](.github/ui-preview/git-history.png)<br>**Git history** — follow the branch graph and inspect any commit | ![Git changes](.github/ui-preview/git-changes.png)<br>**Git changes** — stage or unstage files and individual hunks |

## Open a project

Install the command-line tool your project needs (`git` or `svn`), then [run Kestrel from source](#development).

| Project | How to open it |
| --- | --- |
| Existing local project | Choose **Workspaces → + → Local Folder**. Selecting a Git subdirectory opens the repository root. |
| Git repository | Choose **Git Clone**, enter a URL or local path, and select a new or empty destination. |
| SVN repository | Select a directory in the remote repository browser and choose **Checkout**. |

Git uses your system Git credential helper or SSH agent. Kestrel manages SVN bookmarks and credentials separately. Older workspaces without a version control type default to SVN.

## Feature reference

<details>
<summary>Workspaces, settings, and AI</summary>

- **Command Palette** (⌘K): switch workspace, repository, or tab, and run common actions such as update, commit, branch/merge, shelves, health check, Show in File Manager, Open in Terminal, or the working-copy graph.
- **Settings** (⌘,): Light / Dark / System theme, accent color, app icon, language (English, 简体中文, System), font sizes, default view and diff modes, global ignore patterns, external diff / merge / editor / terminal tools, SVN binary path, HTTP proxy, and the AI endpoint, model, and prompt templates.
- **Application Updates**: **Settings → About** shows the current version and checks GitHub Releases for a newer one. A found update downloads and installs in-app, then asks to restart. Linux in-app updates require the AppImage build.
- **Live file watching** refreshes the active workspace when files change outside Kestrel.
- **AI assistant** (optional): talks to an OpenAI-compatible endpoint with the API key held in the OS credential store (macOS Keychain, Windows Credential Manager, Secret Service on Linux). It generates commit messages, reviews selected changes, summarizes revisions, suggests conflict resolutions, and answers questions with tool access to the workspace (status, diffs, log, blame, properties, health, shelves, remote listing).

</details>

<details>
<summary>Git branches, history, and conflicts</summary>

- Review staged and unstaged text and image changes separately. Stage and unstage files or individual hunks without touching the working tree. Discard restores a tracked file from the index and preserves staged edits.
- Commit the index with **⌘ Enter** in the message field. Amend replaces the last commit and keeps its message if the field is empty.
- Create and switch local branches, merge (fast-forward or `--no-ff`), rebase onto local or remote branches, fetch, pull with fast-forward only, and push. The first push of a branch without an upstream sets one on `origin`.
- Open **Branches & Stash** to search branches and tags, rename local branches, safely delete merged branches, or create a local branch tracking a remote branch. Selecting a name opens its history without switching branches.
- Stash tracked edits and optionally include untracked files. Select a stash to review changes by file. Apply keeps the stash, Pop removes it after a successful apply, and Drop removes it without applying.
- **History** shows up to 100 commits for the current branch, all branches and tags, or a selected reference. Search the loaded commits by subject, author or hash. Drag the separators to resize the graph, changed files and diff.
- Right-click a commit or open its **…** menu to copy the full hash, check out a detached HEAD, cherry-pick, revert, or reset. Commit or stash tracked edits before changing history. Soft reset preserves the index, while mixed reset restores the index to the selected commit. Both keep working files.
- Resolve merge, rebase, cherry-pick, or revert conflicts in the three-pane conflict editor (Ours / Result / Theirs + Base inspection, per-conflict and whole-file choices, binary and delete-conflict handling), then choose **Continue** or **Abort**. Cherry-picking and reverting merge commits are unsupported.

</details>

<details>
<summary>SVN working copies, image comparison, and merges</summary>

- **3-Pane Workspace**: Working Copies + Repositories dual sidebar, macOS Overlay titlebar, Light & Dark theme toggle.
- **Working Copy**: Flat / Directory Tree modes, status filters (`Changed`, `Conflicted`, `Unversioned`, `Locked`, `All`), real-time search, **Changelist** grouping, **Lock / Unlock**, **Cleanup**, and inline conflict resolution (`Mine` / `Theirs` / `Resolved`).
- **Shelves**: save the selected files, or every changed versioned file, as a local patch, then restore or delete it later.
- **Health**: working copy summary with revision, mixed-revision and last-changed details, and counts for modified, added, deleted, conflicted, missing, unversioned, and locked items.
- **Commit checks**: the commit dialog flags advisory issues before committing — large files, conflict markers, trailing whitespace, mixed line endings, missing final newline, secret-looking strings, and debug prints. Warnings never block the commit.
- **Diff Viewer**: Side-by-side & Unified text diff, plus **Image Side-by-Side & Overlay Slider** comparison for PNG/JPG/WebP/GIF/SVG assets.
- **Commit / Log / Blame / Repo Browser**: Checked-file commit dialog with recent message history, searchable revision log with per-file diff, line-by-line blame, and a remote repository browser for checking out directories.
- **Branch / Switch / Merge**: Switch URL, Merge (with Dry Run preview), and Branch/Tag creation (`svn copy`).
- **Native Integration**: Credentials stored in the OS credential store, Show in File Manager, Open in Terminal, and a live **SVN Transcript** console.

</details>

## Development

Requires Rust >= 1.85 and Bun / Node.js >= 22. Install `git` for Git projects and `svn` for Subversion projects. The integration suite uses Git, SVN and `svnadmin`.

- **macOS 12+**: no extra system packages.
- **Windows 10/11**: MSVC Build Tools and the WebView2 runtime (preinstalled on Windows 11).
- **Linux**: Tauri's prerequisites (webkit2gtk-4.1, GTK3, librsvg, appindicator, `patchelf`) plus `libdbus-1-dev` for the Secret Service credential store.

```bash
bun install
make dev        # Launch Kestrel desktop app (Tauri 2 + Vite)
make check      # Run TypeScript typecheck + Rust workspace check
make test       # Run Vitest + Rust Git and SVN integration tests
make build      # Build the native bundle for the host OS
```

`make build` (or `bun run tauri build`) bundles for the host platform: `.app` / `.dmg` on macOS, MSI / NSIS on Windows, `.deb` / `.rpm` / AppImage on Linux. On Windows use the `bun run` scripts directly, or `make` from Git Bash / WSL.

### Architecture

```text
kestrel/
├── crates/kestrel-core/   # Rust Git and SVN CLI engines, workspace detection, credential store, config
├── src-tauri/             # Tauri 2 shell (Overlay titlebar on macOS, file watcher, OS integration)
└── apps/desktop/          # Vue 3 + TypeScript + Pinia + Tailwind v4 UI
```

### Releasing

1. Bump `version` in the root `Cargo.toml` (`[workspace.package]`) — it is the single source of version truth.
2. Commit, then push the matching tag: `git tag v0.2.0 && git push origin v0.2.0`.
3. The `Release` workflow aborts if the tag does not match `Cargo.toml` or if the release gates fail. It then builds macOS (arm64 + x86_64), Windows x64, and Linux x64 AppImage bundles, publishes the GitHub Release, and uploads `latest.json` for the Application Update endpoint. Tags containing a hyphen (for example `v0.2.0-rc.1`) are published as prereleases.

Update artifacts are signed with `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` Actions secrets so installed apps can verify in-app updates. Keep the private key and its password backed up: without them no further updates can be published to installed apps. The desktop installers themselves are not code-signed or notarized by Apple/Windows in this workflow unless platform signing secrets are added; macOS Gatekeeper and Windows SmartScreen may warn on first launch.

## License

Licensed under the [MIT License](LICENSE).
