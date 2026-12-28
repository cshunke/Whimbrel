//! OS-specific shell-outs: file manager reveal, default open, terminal launch, editor discovery.

#[cfg(not(windows))]
use std::path::Path;
use std::process::Command;

/// Build a command for `program`. On Windows, `.cmd` / `.bat` shims run through `cmd.exe`.
pub fn command(program: &str) -> Command {
    #[cfg(windows)]
    {
        let lower = program.to_ascii_lowercase();
        if lower.ends_with(".cmd") || lower.ends_with(".bat") {
            let mut cmd = Command::new("cmd");
            cmd.args(["/C", program]);
            return cmd;
        }
    }
    Command::new(program)
}

/// Reveal a file or folder in the platform file manager.
pub fn reveal(path: &str) -> std::io::Result<()> {
    #[cfg(target_os = "macos")]
    {
        Command::new("open").args(["-R", path]).spawn().map(|_| ())
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        Command::new("explorer")
            .raw_arg(format!("/select,\"{path}\""))
            .spawn()
            .map(|_| ())
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let target = Path::new(path);
        let folder = if target.is_dir() {
            target
        } else {
            target.parent().unwrap_or(target)
        };
        Command::new("xdg-open").arg(folder).spawn().map(|_| ())
    }
}

/// Open a file or folder with the system default handler.
pub fn open_path(path: &str) -> std::io::Result<()> {
    #[cfg(target_os = "macos")]
    {
        Command::new("open").arg(path).spawn().map(|_| ())
    }
    #[cfg(windows)]
    {
        Command::new("cmd")
            .args(["/C", "start", "", path])
            .spawn()
            .map(|_| ())
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        Command::new("xdg-open").arg(path).spawn().map(|_| ())
    }
}

/// Open the platform default terminal at `path`.
pub fn open_terminal(path: &str) -> std::io::Result<()> {
    #[cfg(target_os = "macos")]
    {
        let (program, args): (&str, Vec<String>) =
            if Path::new("/Applications/Ghostty.app").exists() {
                // Ghostty CLI only accepts `--key=value` config overrides; a separate
                // value arg is parsed as an empty config line and an invalid field.
                (
                    "open",
                    vec![
                        "-na".into(),
                        "Ghostty".into(),
                        "--args".into(),
                        format!("--working-directory={path}"),
                    ],
                )
            } else if Path::new("/Applications/iTerm.app").exists() {
                ("open", vec!["-a".into(), "iTerm".into(), path.into()])
            } else if Path::new("/Applications/Warp.app").exists() {
                ("open", vec!["-a".into(), "Warp".into(), path.into()])
            } else {
                ("open", vec!["-a".into(), "Terminal".into(), path.into()])
            };
        Command::new(program).args(args).spawn().map(|_| ())
    }
    #[cfg(windows)]
    {
        // Windows Terminal when installed, plain cmd otherwise.
        if Command::new("wt").args(["-d", path]).spawn().is_ok() {
            return Ok(());
        }
        Command::new("cmd")
            .arg("/K")
            .current_dir(path)
            .spawn()
            .map(|_| ())
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        for term in [
            "x-terminal-emulator",
            "gnome-terminal",
            "konsole",
            "xfce4-terminal",
            "alacritty",
            "kitty",
            "wezterm",
        ] {
            if Command::new(term).current_dir(path).spawn().is_ok() {
                return Ok(());
            }
        }
        Err(std::io::Error::new(
            std::io::ErrorKind::NotFound,
            "No terminal emulator found. Set one in Settings → Diff & Tools.",
        ))
    }
}

/// Editors to probe, as `(program, kind)`. `vscode` takes `-g file:line:col`;
/// `line` takes `file:line`. Absolute paths are existence-checked by the caller.
pub fn editor_candidates() -> Vec<(String, &'static str)> {
    #[cfg(target_os = "macos")]
    {
        [
            ("code", "vscode"),
            ("/opt/homebrew/bin/code", "vscode"),
            ("/usr/local/bin/code", "vscode"),
            (
                "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code",
                "vscode",
            ),
            ("cursor", "vscode"),
            ("/opt/homebrew/bin/cursor", "vscode"),
            (
                "/Applications/Cursor.app/Contents/Resources/app/bin/cursor",
                "vscode",
            ),
            ("zed", "line"),
            ("/opt/homebrew/bin/zed", "line"),
            ("subl", "line"),
            ("/opt/homebrew/bin/subl", "line"),
        ]
        .into_iter()
        .map(|(bin, kind)| (bin.to_string(), kind))
        .collect()
    }
    #[cfg(windows)]
    {
        let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
        vec![
            ("code.cmd".to_string(), "vscode"),
            ("cursor.cmd".to_string(), "vscode"),
            ("zed.exe".to_string(), "line"),
            ("subl.exe".to_string(), "line"),
            (
                format!("{local}\\Programs\\Microsoft VS Code\\bin\\code.cmd"),
                "vscode",
            ),
            (
                format!("{local}\\Programs\\Cursor\\resources\\app\\bin\\cursor.cmd"),
                "vscode",
            ),
        ]
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        [
            ("code", "vscode"),
            ("/snap/bin/code", "vscode"),
            ("/usr/bin/code", "vscode"),
            ("cursor", "vscode"),
            ("zed", "line"),
            ("zeditor", "line"),
            ("subl", "line"),
            ("sublime_text", "line"),
            ("/usr/bin/zed", "line"),
            ("/usr/bin/subl", "line"),
        ]
        .into_iter()
        .map(|(bin, kind)| (bin.to_string(), kind))
        .collect()
    }
}
