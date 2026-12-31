# Release code signing and trusted update chain

Whimbrel releases should be verifiable end to end without blocking contributors who do not hold platform certificates. The Tauri updater already verifies minisign signatures with an embedded public key, and the release workflow checks `latest.json` before publishing.

**Decision**:

- macOS bundles are signed with a Developer ID Application certificate and notarized/stapled when Apple secrets are configured (`APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, optional `APPLE_SIGNING_IDENTITY`, plus either Apple ID or App Store Connect API key credentials).
- Windows installers are Authenticode-signed with SHA-256 and a timestamp when `WINDOWS_CERTIFICATE` / `WINDOWS_CERTIFICATE_PASSWORD` are configured. The workflow imports the PFX, reads its thumbprint, and writes a temporary Tauri config overlay.
- Signing secrets are all-or-nothing per platform: the release fails before building when a partial set is configured, and builds unsigned when none are configured so forks and local runs continue to work.
- After building, the workflow verifies the macOS signature/notarization tickets and Windows signatures. The final publish job verifies that `latest.json` contains a valid signature for all supported platforms and that every URL points to an uploaded asset in the current release.
- Release gates run `cargo audit` and `bun audit`; CI and a weekly workflow run the same audits. Actions are pinned to commit SHAs and checked by the security workflow.

**Consequences**:

- Maintainers must provision and back up the Apple Developer ID certificate, notarization credentials, and Windows code-signing certificate as GitHub Actions secrets. Without them releases still build but users see Gatekeeper/SmartScreen warnings.
- The temporary Windows config overlay is generated at build time and gitignored; no certificate thumbprint is committed.
- The `Cargo.lock` may contain optional target-specific crates that no enabled feature builds (for example `zbus` via `keyring`'s unused async feature). Those advisories are allowlisted in `.cargo/audit.toml` with a justification and must be revisited when keyring or secret-service releases fix them.
