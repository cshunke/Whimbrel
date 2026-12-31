# Security Policy

Whimbrel is a local-first desktop Git and Subversion client. It shells out to the user's installed `git` and `svn` binaries and stores optional API keys in the operating system credential store. This policy describes how to report vulnerabilities, which versions receive fixes, and the security model we design against.

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Use GitHub's private vulnerability reporting:

https://github.com/cshunke/Whimbrel/security/advisories/new

Include:

- A description of the issue and its impact.
- The affected version (`Whimbrel` version from the About/Settings dialog or the release tag) and platform.
- Reproduction steps or a minimal proof of concept.
- Any suggested fix or mitigation, if you have one.

This is a single-maintainer project, so responses are best effort. We aim to acknowledge reports within **3 business days**, provide an initial assessment within **7 business days**, and coordinate a fix and disclosure timeline with the reporter. Please give us a reasonable opportunity to release a fix before publishing details.

## Supported versions

Security fixes are made against the latest `0.2.x` release and `main`. Pre-release builds and older versions are not supported; upgrade to the latest release before reporting an issue that may already be fixed.

## Scope

In scope:

- The Whimbrel desktop application (`apps/desktop`, `src-tauri`, `crates/whimbrel-core`).
- Workspace parsing, Git/SVN command invocation, path handling, credential storage, and transcript/log redaction.
- The release pipeline, update manifest, and code-signing configuration in `.github/workflows`.
- The AI assistant and Guide tooling, including confirmation boundaries and prompt-injection resistance.

Out of scope:

- Vulnerabilities in `git`, `svn`, the operating system, WebView, or the user's configured AI endpoint.
- Issues that require an attacker to already have local code execution or control of the user's OS account.
- Social-engineering reports without a technical flaw in Whimbrel.
- Missing hardening headers on GitHub-hosted pages outside this repository.

## Security model and threat assumptions

### Local workspaces and external commands

Whimbrel treats repository contents as untrusted input. Pure parsing and diff logic lives in Rust and TypeScript helpers with tests. Workspace paths are validated before file operations; Git commands go through the hardened `git::command()` wrapper and SVN commands go through `SvnRunner`. The app does not execute repository hooks or scripts on its own initiative; an Operation only runs when the user triggers it.

Actions that open files, a terminal, an editor, or a URL in the browser are OS integrations. They use the user's configured programs and are limited to paths and URLs derived from the active workspace or user confirmation. Reports that turn a repository-supplied path, ref name, or command argument into arbitrary shell execution are in scope.

### Credentials and logging

- SVN and Git credentials are stored through the OS credential store (`keyring`): macOS Keychain, Windows Credential Manager, and Linux Secret Service.
- Credentials are never written to the application config, workspace JSON, transcripts, or logs. URLs with userinfo are redacted before being recorded in transcript entries.
- The optional AI API key is stored in the OS credential store, not in plain text in the workspace config.
- Logs and transcripts are local and may contain repository paths, commit messages, and command output. Review them before sharing publicly.

### AI assistant, Guide, and prompt injection

The AI assistant is opt-in. The user chooses the OpenAI-compatible endpoint and API key, and is responsible for that provider's handling of the context Whimbrel sends (selected diffs, paths, commit messages, and questions).

Model output is untrusted content:

- Tool calls and suggested actions go through the same confirmation and validation rules as manual actions.
- The in-app Guide answers only from Whimbrel's curated feature index; it is not a free-form prompt channel to execute commands.
- Repository content (commit messages, file contents, diffs) can contain prompt-injection attempts. A response that causes an unconfirmed destructive action, credential disclosure, or silent execution is a vulnerability; report it with the conversation or fixture that reproduces it.

### Releases and updates

- In-app updates use the Tauri updater with a minisign public key compiled into the app. `requireSignedVersion` is enabled, and update artifacts are signed by `TAURI_SIGNING_PRIVATE_KEY` in GitHub Actions. The private key is held only in repository secrets and the maintainer's password manager.
- The update endpoint is HTTPS on GitHub Releases. Before a release is made public, the release workflow verifies that `latest.json` contains the matching version, covers all supported platforms, has a signed updater signature for each platform, and points only to uploaded assets of the current release. It also uploads a `SHA256SUMS` file generated from the GitHub release asset digests so users can verify downloaded installers.
- When the Apple and Windows signing secrets are configured, macOS bundles are signed with a Developer ID Application certificate and notarized/stapled, and Windows installers are Authenticode-signed with SHA-256 and a timestamp. Without the Apple certificate, macOS bundles are ad-hoc signed but not notarized; without the Windows certificate, installers are unsigned. Gatekeeper/SmartScreen warnings are expected in those cases; the release workflow fails on partial signing configuration so a release cannot look signed while missing a step.
- Losing the updater private key or the platform signing certificate prevents trusted updates until the embedded public key or certificate is rotated in a new release. Keep backups.

### Supply chain

- GitHub Actions are pinned to full commit SHAs in `.github/workflows` and a workflow check rejects unpinned actions.
- Dependency vulnerability audits (`cargo audit` and `bun audit`) run on pull requests, pushes to `main`, weekly, and as a release gate.
- The `Cargo.lock` file includes packages for optional/unused targets in some cases. Audit allowlist entries live in `.cargo/audit.toml` with a justification; entries are removed when the upstream dependency fixes the advisory.

## Disclosure and credit

We prefer coordinated disclosure through GitHub Security Advisories. Once a fix is released, we can publish an advisory and credit the reporter unless anonymity is requested. There is no bug bounty program.

## Hardening recommendations for users

- Download installers only from the official [Releases](https://github.com/cshunke/Whimbrel/releases) page.
- Prefer the signed macOS and Windows builds when available; verify the macOS app with `codesign --verify --deep --strict` / `spctl --assess`, the Windows installer with `signtool verify /pa`, and downloaded files against the release `SHA256SUMS`.
- Keep your OS account and keychain secure; anyone with access to your unlocked OS account can use Whimbrel's stored credentials.
- Use a dedicated API key for Whimbrel's AI endpoint and review your provider's data-retention policy. Do not point the assistant at an endpoint you do not trust.
- Review diffs and confirmation prompts before applying destructive operations, especially when working in repositories you do not fully trust.
