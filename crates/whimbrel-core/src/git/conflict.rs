use super::{malformed, root, run, utf8, validate_file, working_file};
use crate::{Result, SvnError};
use serde::Serialize;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use tokio::{fs, io::AsyncWriteExt, sync::Mutex};
use uuid::Uuid;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Conflict {
    pub base: Option<String>,
    pub ours: Option<String>,
    pub theirs: Option<String>,
    pub working: Option<String>,
    pub binary: bool,
    pub token: String,
}

struct Stage {
    mode: String,
    oid: String,
    bytes: Vec<u8>,
}

struct Snapshot {
    root: PathBuf,
    stages: [Option<Stage>; 3],
    working: Option<Vec<u8>>,
    binary: bool,
    token: String,
}

async fn snapshot(path: &Path, file: &str) -> Result<Snapshot> {
    validate_file(file)?;
    #[cfg(windows)]
    if file.contains(['\\', ':']) {
        return Err(SvnError::Git(
            "Expected a repository-relative file path".into(),
        ));
    }
    let root = root(path)
        .await?
        .ok_or_else(|| SvnError::Git("Select a Git working tree".into()))?;
    let index = run(&root, &["ls-files", "-u", "-z", "--", file])
        .await?
        .stdout;
    let mut stages = [None, None, None];
    // Even literal pathspecs can match an entire directory.
    for record in utf8(&index)?.split_terminator('\0') {
        let (header, name) = record.split_once('\t').ok_or_else(malformed)?;
        if name != file {
            return Err(SvnError::Git("Select a single conflicted file".into()));
        }
        let mut fields = header.split(' ');
        let mode = fields.next().ok_or_else(malformed)?;
        let oid = fields.next().ok_or_else(malformed)?;
        let slot = match fields.next() {
            Some("1") => 0,
            Some("2") => 1,
            Some("3") => 2,
            _ => return Err(malformed()),
        };
        if !matches!(mode, "100644" | "100755") {
            return Err(SvnError::Git(
                "Only regular file conflicts are supported".into(),
            ));
        }
        let bytes = run(&root, &["--no-replace-objects", "cat-file", "blob", oid])
            .await?
            .stdout;
        stages[slot] = Some(Stage {
            mode: mode.into(),
            oid: oid.into(),
            bytes,
        });
    }
    if index.is_empty() {
        return Err(SvnError::Git(format!(
            "File is no longer conflicted: {file}"
        )));
    }

    let mut hash = DefaultHasher::new();
    root.hash(&mut hash);
    index.hash(&mut hash);
    let working = match working_file(&root, file).await? {
        Some(meta) if meta.is_file() => {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                meta.permissions().mode().hash(&mut hash);
            }
            Some(fs::read(root.join(file)).await?)
        }
        Some(_) => return Err(SvnError::Git("Cannot resolve a symbolic link".into())),
        None => None,
    };
    working.hash(&mut hash);
    let binary = stages
        .iter()
        .flatten()
        .map(|s| &s.bytes)
        .chain(&working)
        .any(|bytes| bytes.contains(&0) || std::str::from_utf8(bytes).is_err());
    Ok(Snapshot {
        root,
        stages,
        working,
        binary,
        token: format!("{:016x}", hash.finish()),
    })
}

pub async fn read(path: &Path, file: &str) -> Result<Conflict> {
    let Snapshot {
        stages,
        working,
        binary,
        token,
        ..
    } = snapshot(path, file).await?;
    // Keep the distinction between a binary side and a deleted side in the UI.
    let text = |bytes| {
        if binary {
            String::new()
        } else {
            String::from_utf8(bytes).expect("validated UTF-8")
        }
    };
    let [base, ours, theirs] = stages.map(|side| side.map(|s| text(s.bytes)));
    Ok(Conflict {
        base,
        ours,
        theirs,
        working: working.map(text),
        binary,
        token,
    })
}

async fn reject_markers(root: &Path, file: &str, bytes: &[u8]) -> Result<()> {
    let attr = run(
        root,
        &["check-attr", "-z", "conflict-marker-size", "--", file],
    )
    .await?;
    let size = utf8(&attr.stdout)?
        .split('\0')
        .nth(2)
        .and_then(|value| value.parse::<usize>().ok())
        .filter(|&n| n > 0)
        .unwrap_or(7);
    for line in bytes.split(|&b| b == b'\n') {
        if let Some(&marker @ (b'<' | b'>' | b'|' | b'=')) = line.first() {
            let count = line.iter().take_while(|&&b| b == marker).count();
            if count >= size && line.get(count).is_none_or(u8::is_ascii_whitespace) {
                return Err(SvnError::Git(
                    "Remove unresolved conflict markers before staging".into(),
                ));
            }
        }
    }
    Ok(())
}

// Replace the directory entry instead of truncating a possible hard link to another file.
async fn replace(root: &Path, file: &str, bytes: &[u8], mode: &str) -> Result<()> {
    let target = root.join(file);
    let parent = target.parent().ok_or_else(malformed)?;
    fs::create_dir_all(parent).await?;
    let temp = parent.join(format!(".whimbrel-{}", Uuid::new_v4()));
    let mut output = fs::File::create_new(&temp).await?;
    let result = async {
        output.write_all(bytes).await?;
        output.flush().await?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let bits = if mode == "100755" { 0o755 } else { 0o644 };
            output
                .set_permissions(std::fs::Permissions::from_mode(bits))
                .await?;
        }
        #[cfg(not(unix))]
        let _ = mode;
        fs::rename(&temp, target).await
    }
    .await;
    if result.is_err() {
        let _ = fs::remove_file(temp).await;
    }
    Ok(result?)
}

pub async fn resolve(
    path: &Path,
    file: &str,
    token: &str,
    choice: &str,
    content: Option<&str>,
) -> Result<()> {
    // Two simultaneous submissions must not both pass the same stale-state check.
    static RESOLVING: Mutex<()> = Mutex::const_new(());
    let _guard = RESOLVING.lock().await;
    let Snapshot {
        root,
        stages,
        working,
        binary,
        token: current,
    } = snapshot(path, file).await?;
    if token != current {
        return Err(SvnError::Git(
            "Conflict changed. Reload before resolving.".into(),
        ));
    }
    match choice {
        "ours" | "theirs" => {
            let side = &stages[if choice == "ours" { 1 } else { 2 }];
            if let Some(side) = side {
                replace(&root, file, &side.bytes, &side.mode).await?;
                // Stage the exact blob and mode, bypassing any working-tree filters.
                run(
                    &root,
                    &[
                        "update-index",
                        "--add",
                        "--cacheinfo",
                        &side.mode,
                        &side.oid,
                        file,
                    ],
                )
                .await?;
            } else {
                run(&root, &["rm", "-f", "--", file]).await?;
            }
        }
        "edited" => {
            if binary {
                return Err(SvnError::Git(
                    "Cannot edit a binary conflict as text".into(),
                ));
            }
            let bytes = content
                .ok_or_else(|| SvnError::Git("Missing edited content".into()))?
                .as_bytes();
            reject_markers(&root, file, bytes).await?;
            let mode = stages[1]
                .as_ref()
                .or(stages[2].as_ref())
                .or(stages[0].as_ref())
                .ok_or_else(malformed)?;
            replace(&root, file, bytes, &mode.mode).await?;
            run(&root, &["update-index", "--add", "--", file]).await?;
        }
        "working" => {
            let bytes = working.ok_or_else(|| SvnError::Git("Working file is missing".into()))?;
            reject_markers(&root, file, &bytes).await?;
            run(&root, &["update-index", "--add", "--", file]).await?;
        }
        _ => return Err(SvnError::Git("Unknown conflict resolution choice".into())),
    }
    Ok(())
}
