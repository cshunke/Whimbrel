//! Locates VCS CLI binaries without hardcoding platform assumptions across the core.

#[cfg(target_os = "macos")]
use std::path::PathBuf;

/// Resolve `name` on `PATH`; on macOS GUI launches get a minimal `PATH`, so common
/// Homebrew/system locations are checked as a fallback before returning the bare name.
pub fn resolve_binary(name: &str) -> String {
    let exe = if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_string()
    };
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            let candidate = dir.join(&exe);
            if candidate.is_file() {
                return candidate.to_string_lossy().into_owned();
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        for dir in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"] {
            let candidate = PathBuf::from(dir).join(&exe);
            if candidate.is_file() {
                return candidate.to_string_lossy().into_owned();
            }
        }
    }
    exe
}
