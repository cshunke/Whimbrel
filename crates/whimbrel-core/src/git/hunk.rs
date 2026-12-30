use super::{checked, command, malformed, root, run, utf8, validate_file, working_file};
use crate::{ops::image_mime_for_path, Result, SvnError};
use std::{fmt::Write, path::Path, process::Stdio};
use tokio::io::AsyncWriteExt;

fn unsupported() -> SvnError {
    SvnError::Git("Hunks require a modified, tracked UTF-8 text file with unchanged mode".into())
}

fn check_text(bytes: &[u8]) -> Result<()> {
    if bytes.contains(&0) || std::str::from_utf8(bytes).is_err() {
        return Err(unsupported());
    }
    Ok(())
}

async fn check_file(path: &Path, file: &str, staged: bool) -> Result<()> {
    let status = run(
        path,
        &[
            "--no-optional-locks",
            "status",
            "--porcelain=v2",
            "-z",
            "--untracked-files=no",
            "--",
            file,
        ],
    )
    .await?;
    // Only a single ordinary record, with the same regular-file mode in HEAD,
    // the index and the working tree. The final field is a literal path.
    let record = utf8(&status.stdout)?
        .strip_suffix('\0')
        .ok_or_else(unsupported)?;
    let fields: Vec<_> = record.splitn(9, ' ').collect();
    let ["1", xy, "N...", head_mode, index_mode, work_mode, head, index, name] = fields.as_slice()
    else {
        return Err(unsupported());
    };
    if *name != file
        || !matches!((*xy, staged), ("M.", true) | (".M", false) | ("MM", _))
        || !matches!(*head_mode, "100644" | "100755")
        || head_mode != index_mode
        || index_mode != work_mode
        || image_mime_for_path(file).is_some()
        || !working_file(path, file).await?.is_some_and(|m| m.is_file())
    {
        return Err(unsupported());
    }
    // The display diff is lossy and can omit invalid bytes outside the hunk.
    check_text(&run(path, &["cat-file", "blob", index]).await?.stdout)?;
    if staged {
        check_text(&run(path, &["cat-file", "blob", head]).await?.stdout)
    } else {
        check_text(&tokio::fs::read(path.join(file)).await?)
    }
}

fn range(text: &str) -> Result<(usize, usize)> {
    let (line, count) = text.split_once(',').unwrap_or((text, "1"));
    Ok((
        line.parse().map_err(|_| malformed())?,
        count.parse().map_err(|_| malformed())?,
    ))
}

fn single_hunk(file: &str, patch: &str, hunk: usize, staged: bool) -> Result<String> {
    let mut starts = patch.match_indices("\n@@ ").map(|(pos, _)| pos + 1);
    let start = starts
        .nth(hunk)
        .ok_or_else(|| SvnError::Git("Hunk not found".into()))?;
    let end = starts.next().unwrap_or(patch.len());
    let (header, body) = patch[start..end].split_once('\n').ok_or_else(malformed)?;
    let (old, new) = header
        .strip_prefix("@@ -")
        .and_then(|s| s.split_once(" @@"))
        .and_then(|(ranges, _)| ranges.split_once(" +"))
        .ok_or_else(malformed)?;
    let (old_line, old_count) = range(old)?;
    let (new_line, new_count) = range(new)?;
    // Git searches from the destination line. Remove the offset due to all
    // omitted hunks, accounting for empty ranges pointing *before* the edit.
    let line = if staged {
        new_line + usize::from(new_count == 0)
    } else {
        old_line + usize::from(old_count == 0)
    };
    let old_line = line - usize::from(old_count == 0);
    let new_line = line - usize::from(new_count == 0);

    // Build both paths from the verified literal name, independent of Git's
    // configurable diff prefixes. Git's quoted paths accept octal bytes.
    let mut name = String::new();
    for byte in file.bytes() {
        write!(name, "\\{byte:03o}").unwrap();
    }
    Ok(format!("--- \"a/{name}\"\n+++ \"b/{name}\"\n@@ -{old_line},{old_count} +{new_line},{new_count} @@\n{body}"))
}

pub async fn apply(path: &Path, file: &str, staged: bool, patch: &str, hunk: usize) -> Result<()> {
    validate_file(file)?;
    let root = root(path)
        .await?
        .ok_or_else(|| SvnError::Git("Select a Git working tree".into()))?;
    check_file(&root, file, staged).await?;

    // Match the tracked-file options of git::diff, comparing the raw output
    // before any UTF-8 replacement or whitespace filtering for display.
    let mut args = vec!["diff"];
    if staged {
        args.push("--cached");
    }
    args.extend([
        "--no-ext-diff",
        "--no-textconv",
        "--no-color",
        "--find-renames",
        "--",
        file,
    ]);
    let current = run(&root, &args).await?;
    if current.stdout != patch.as_bytes() || patch.contains('\0') {
        return Err(SvnError::Git(
            "Diff changed. Refresh the file and try again".into(),
        ));
    }
    let selected = single_hunk(file, utf8(&current.stdout)?, hunk, staged)?;
    let mut git = command();
    git.current_dir(root).args([
        "apply",
        "--cached",
        "-p1",
        "--whitespace=nowarn",
        "--no-ignore-whitespace",
        "--unidiff-zero",
    ]);
    if staged {
        git.arg("--reverse");
    }
    let mut child = git
        .arg("-")
        .stdin(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    let mut stdin = child.stdin.take().ok_or_else(malformed)?;
    stdin.write_all(selected.as_bytes()).await?;
    drop(stdin);
    checked(child.wait_with_output().await?)?;
    Ok(())
}
