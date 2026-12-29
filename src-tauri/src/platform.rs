//! OS-specific shell-outs: file manager reveal, default open, terminal launch, editor discovery.

use std::path::Path;
use std::process::Command;

/// Spawn a child without leaving a zombie on Unix.
pub fn spawn_detached(mut cmd: Command) -> std::io::Result<()> {
    let child = cmd.spawn()?;
    #[cfg(unix)]
    {
        // `wait` needs `&mut`; only the Unix reaper thread needs that binding.
        let mut child = child;
        std::thread::spawn(move || {
            let _ = child.wait();
        });
    }
    #[cfg(not(unix))]
    {
        let _ = child;
    }
    Ok(())
}

/// Whether a candidate program is likely installed. On Windows, `.cmd`/`.bat`
/// shims would otherwise always look "launched" because cmd.exe itself exists.
pub fn program_exists(program: &str) -> bool {
    #[cfg(windows)]
    {
        if Path::new(program).is_absolute() {
            return Path::new(program).exists();
        }
        let lower = program.to_ascii_lowercase();
        if lower.ends_with(".cmd") || lower.ends_with(".bat") || lower.ends_with(".exe") {
            return Command::new("where")
                .arg(program)
                .output()
                .map(|o| o.status.success())
                .unwrap_or(false);
        }
    }
    let _ = program;
    true
}

#[cfg(windows)]
fn quote_cmd_arg(arg: &str) -> String {
    let escaped = arg.replace('"', "\"\"");
    format!("\"{escaped}\"")
}

/// Build a command for `program` with `args`. On Windows, `.cmd` / `.bat` shims
/// run through `cmd.exe` with every argument quoted so metacharacters can't break out.
pub fn command_line(program: &str, args: &[String], cwd: Option<&str>) -> Command {
    let mut cmd;
    #[cfg(windows)]
    {
        let lower = program.to_ascii_lowercase();
        if lower.ends_with(".cmd") || lower.ends_with(".bat") {
            // Prefer a sibling .exe when present: cmd.exe expands `%VAR%` in arguments,
            // which cannot be escaped reliably for arbitrary filenames.
            let stem = &program[..program.len().saturating_sub(4)];
            let exe = format!("{stem}.exe");
            if Path::new(&exe).exists() {
                let mut exe_cmd = Command::new(exe);
                exe_cmd.args(args);
                if let Some(dir) = cwd {
                    exe_cmd.current_dir(dir);
                }
                return exe_cmd;
            }
            use std::os::windows::process::CommandExt;
            cmd = Command::new("cmd");
            cmd.args(["/D", "/V:OFF", "/S", "/C"]);
            let mut line = quote_cmd_arg(program);
            for arg in args {
                line.push(' ');
                line.push_str(&quote_cmd_arg(arg));
            }
            cmd.raw_arg(format!("\"{line}\""));
            if let Some(dir) = cwd {
                cmd.current_dir(dir);
            }
            return cmd;
        }
    }
    cmd = Command::new(program);
    cmd.args(args);
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    cmd
}

/// Reveal a file or folder in the platform file manager.
pub fn reveal(path: &str) -> std::io::Result<()> {
    #[cfg(target_os = "macos")]
    {
        let mut cmd = Command::new("open");
        cmd.args(["-R", path]);
        spawn_detached(cmd)
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let mut cmd = Command::new("explorer");
        cmd.raw_arg(format!("/select,\"{path}\""));
        spawn_detached(cmd)
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let target = Path::new(path);
        let folder = if target.is_dir() {
            target
        } else {
            target.parent().unwrap_or(target)
        };
        let mut cmd = Command::new("xdg-open");
        cmd.arg(folder);
        spawn_detached(cmd)
    }
}

/// Open a file or folder with the system default handler.
pub fn open_path(path: &str) -> std::io::Result<()> {
    #[cfg(target_os = "macos")]
    {
        let mut cmd = Command::new("open");
        cmd.arg(path);
        spawn_detached(cmd)
    }
    #[cfg(windows)]
    {
        // Pass the path directly to explorer.exe; never interpolate into `cmd /C start`.
        let mut cmd = Command::new("explorer");
        cmd.arg(path);
        spawn_detached(cmd)
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let mut cmd = Command::new("xdg-open");
        cmd.arg(path);
        spawn_detached(cmd)
    }
}

/// Open an http(s) URL in the user's default browser.
pub fn open_url(url: &str) -> std::io::Result<()> {
    let trimmed = url.trim();
    let allowed = (trimmed.starts_with("https://") || trimmed.starts_with("http://"))
        && !trimmed.chars().any(|c| c.is_whitespace() || c.is_control());
    if !allowed {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidInput,
            "Unsupported URL",
        ));
    }
    open_path(trimmed)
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
        let mut cmd = Command::new(program);
        cmd.args(args);
        spawn_detached(cmd)
    }
    #[cfg(windows)]
    {
        // Windows Terminal when installed, plain cmd otherwise.
        if program_exists("wt.exe") {
            let mut cmd = Command::new("wt");
            cmd.args(["-d", path]);
            if spawn_detached(cmd).is_ok() {
                return Ok(());
            }
        }
        let mut cmd = Command::new("cmd");
        cmd.arg("/K").current_dir(path);
        spawn_detached(cmd)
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
            let mut cmd = Command::new(term);
            cmd.current_dir(path);
            if spawn_detached(cmd).is_ok() {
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
            // Prefer native .exe launchers over .cmd shims so arguments never pass through cmd.exe.
            ("code.exe".to_string(), "vscode"),
            ("cursor.exe".to_string(), "vscode"),
            ("zed.exe".to_string(), "line"),
            ("subl.exe".to_string(), "line"),
            (
                format!("{local}\\Programs\\Microsoft VS Code\\Code.exe"),
                "vscode",
            ),
            (
                format!("{local}\\Programs\\Cursor\\Cursor.exe"),
                "vscode",
            ),
            (
                format!(
                    "{}\\Microsoft VS Code\\Code.exe",
                    std::env::var("ProgramFiles").unwrap_or_else(|_| "C:\\Program Files".into())
                ),
                "vscode",
            ),
            (
                format!(
                    "{}\\Cursor\\Cursor.exe",
                    std::env::var("ProgramFiles").unwrap_or_else(|_| "C:\\Program Files".into())
                ),
                "vscode",
            ),
            ("code.cmd".to_string(), "vscode"),
            ("cursor.cmd".to_string(), "vscode"),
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

#[cfg(test)]
mod tests {
    use super::open_url;

    #[test]
    fn open_url_rejects_non_http_urls() {
        assert!(open_url("file:///etc/passwd").is_err());
        assert!(open_url("javascript:alert(1)").is_err());
        assert!(open_url("https://example.com/a b").is_err());
        assert!(open_url("").is_err());
    }
}
