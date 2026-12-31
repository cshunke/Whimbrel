# Application updates via Tauri updater and GitHub Releases

Whimbrel needs a **Check for Updates** feature, and the user chose in-app download over opening a download page. We use Tauri's official updater plugin with a minisign key pair, checking `https://github.com/cshunke/Whimbrel/releases/latest/download/latest.json`; releases are published by a tag-triggered (`v<version>`) GitHub Actions workflow using `tauri-apps/tauri-action`, which builds and signs the installers and uploads `latest.json`. The workspace version in `Cargo.toml` is the single source of version truth: `tauri.conf.json` and `package.json` drop their `version` fields and the workflow fails when the tag does not match.

**Considered Options**: notify only and open the GitHub Release page in a browser (simpler, no signing keys, but no in-app download); a self-hosted JSON manifest instead of GitHub Releases.

**Consequences**:
- Losing the private signing key means installed apps can never receive another Application Update; it lives in GitHub Actions secrets and the maintainer's password manager, never in the repo.
- On Linux, in-app updates only work for AppImage; deb/rpm users must update through their package manager.
- Releases ship macOS arm64 + x86_64, Windows x64, and Linux x64 AppImage, so every supported target needs a matrix entry.
- On Windows the updater quits the app while installing, so "restart later" only applies on macOS/Linux.
- The publish workflow verifies that `latest.json` matches the tag, covers every supported platform with a valid signed updater signature, and references only uploaded assets of the current release before making it public.
