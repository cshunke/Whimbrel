use super::{checked, command, malformed, run, utf8, validate_file, working_file};
use crate::ops::{image_mime_for_path, to_data_url};
use crate::{DiffResult, Result, SvnError};
use serde::Deserialize;
use std::path::Path;
use tokio::fs;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DiffSource {
    Staged,
    Working,
    Commit,
}

const DIFF_OPTIONS: &[&str] = &[
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    "--find-renames",
];
const SHOW: &[&str] = &[
    "show",
    "--format=",
    "--no-show-signature",
    "--no-notes",
    "--root",
    "--diff-merges=first-parent",
];

async fn repo_root(path: &Path) -> Result<std::path::PathBuf> {
    super::root(path)
        .await?
        .ok_or_else(|| SvnError::Git("Select a Git working tree".into()))
}

pub async fn staged_patch(path: &Path) -> Result<String> {
    let root = repo_root(path).await?;
    let mut args = vec!["diff", "--cached"];
    args.extend_from_slice(DIFF_OPTIONS);
    let out = run(&root, &args).await?;
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

pub async fn working_patch(path: &Path, paths: &[String]) -> Result<String> {
    let root = repo_root(path).await?;
    let mut args = vec!["diff", "HEAD"];
    args.extend_from_slice(DIFF_OPTIONS);
    args.push("--");
    for file in paths {
        validate_file(file)?;
        args.push(file.as_str());
    }
    let out = command().current_dir(&root).args(&args).output().await?;
    if out.status.success() {
        return Ok(String::from_utf8_lossy(&out.stdout).into_owned());
    }
    // Only fall back for an unborn HEAD (no first commit yet); propagate real errors.
    let head = command()
        .current_dir(&root)
        .args(["rev-parse", "--verify", "--quiet", "HEAD"])
        .output()
        .await?;
    if !head.status.success() {
        return staged_patch(&root).await;
    }
    checked(out)?;
    Ok(String::new())
}

pub async fn commit_patch(path: &Path, commit: &str) -> Result<String> {
    if !(4..=64).contains(&commit.len()) || !commit.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(SvnError::Git("Expected a Git commit ID".into()));
    }
    let root = repo_root(path).await?;
    let mut args = SHOW.to_vec();
    args.extend_from_slice(DIFF_OPTIONS);
    args.extend([commit, "--"]);
    let out = run(&root, &args).await?;
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

// Keep the old name internally so a flat file list can still open rename diffs.
async fn changes(path: &Path, commit: &str) -> Result<Vec<(String, Option<String>)>> {
    if !(4..=64).contains(&commit.len()) || !commit.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(SvnError::Git("Expected a Git commit ID".into()));
    }
    let mut args = SHOW.to_vec();
    args.extend_from_slice(DIFF_OPTIONS);
    args.extend(["--name-status", "-z", commit, "--"]);
    let out = run(path, &args).await?;
    let mut fields = utf8(&out.stdout)?.split_terminator('\0');
    let mut changes = Vec::new();
    while let Some(code) = fields.next() {
        let previous = if code.starts_with(['R', 'C']) {
            Some(fields.next().ok_or_else(malformed)?.into())
        } else {
            None
        };
        changes.push((fields.next().ok_or_else(malformed)?.into(), previous));
    }
    Ok(changes)
}

pub async fn commit_files(path: &Path, commit: &str) -> Result<Vec<String>> {
    Ok(changes(path, commit)
        .await?
        .into_iter()
        .map(|(file, _)| file)
        .collect())
}

async fn blob(path: &Path, tree: &str, file: &str) -> Result<Option<Vec<u8>>> {
    let out = command()
        .current_dir(path)
        .args(["cat-file", "blob", &format!("{tree}:{file}")])
        .output()
        .await?;
    // Added/deleted files and root commits intentionally have a missing side.
    if out.status.code() == Some(128) {
        return Ok(None);
    }
    Ok(Some(checked(out)?.stdout))
}

pub async fn diff(
    path: &Path,
    file: &str,
    previous_path: Option<&str>,
    source: DiffSource,
    commit: Option<&str>,
    ignore_whitespace: bool,
) -> Result<DiffResult> {
    validate_file(file)?;
    let root = repo_root(path).await?;
    let path = root.as_path();
    let commit = commit.unwrap_or_default();
    let mut args = vec!["diff"];
    let mut untracked = false;
    let previous = match source {
        DiffSource::Commit => {
            let (_, previous) = changes(path, commit)
                .await?
                .into_iter()
                .find(|(name, _)| name == file)
                .ok_or_else(|| SvnError::Git("File was not changed by this commit".into()))?;
            args = SHOW.to_vec();
            previous
        }
        DiffSource::Staged => {
            args.push("--cached");
            previous_path.map(str::to_owned)
        }
        DiffSource::Working => {
            let out = run(
                path,
                &[
                    "ls-files",
                    "--others",
                    "--exclude-standard",
                    "-z",
                    "--",
                    file,
                ],
            )
            .await?;
            untracked = utf8(&out.stdout)?
                .split_terminator('\0')
                .any(|name| name == file);
            if untracked {
                args.push("--no-index");
            }
            // A staged rename has already changed the path in the index.
            None
        }
    };
    args.extend_from_slice(DIFF_OPTIONS);
    if ignore_whitespace {
        args.push("--ignore-all-space");
    }
    if source == DiffSource::Commit {
        args.push(commit);
    }
    args.push("--");
    if untracked {
        args.push("/dev/null");
    }
    if let Some(old) = &previous {
        validate_file(old)?;
        args.push(old);
    }
    // --no-index treats a bare dash as stdin.
    args.push(if untracked && file == "-" {
        "./-"
    } else {
        file
    });
    let out = command().current_dir(path).args(args).output().await?;
    // --no-index reports differences through exit code 1.
    let out = if untracked && out.status.code() == Some(1) {
        out
    } else {
        checked(out)?
    };
    let patch = String::from_utf8_lossy(&out.stdout).into_owned();
    let mime = image_mime_for_path(file);
    let mut result = DiffResult {
        path: file.into(),
        is_binary: mime.is_some() || patch.lines().any(|line| line.starts_with("Binary files ")),
        is_image: mime.is_some(),
        is_unchanged: patch.is_empty(),
        plain_content: None,
        unified_diff: patch,
        base_image_data_url: None,
        working_image_data_url: None,
    };
    if mime.is_some() || result.is_unchanged {
        let after = match source {
            DiffSource::Staged => blob(path, ":0", file).await?,
            DiffSource::Working => match working_file(path, file).await? {
                Some(meta) if meta.is_file() => Some(fs::read(path.join(file)).await?),
                _ => None,
            },
            DiffSource::Commit => blob(path, commit, file).await?,
        };
        if let Some(mime) = mime {
            let old = previous.as_deref().unwrap_or(file);
            let before = match source {
                DiffSource::Staged => blob(path, "HEAD", old).await?,
                DiffSource::Working => blob(path, ":0", old).await?,
                DiffSource::Commit => blob(path, &format!("{commit}^1"), old).await?,
            };
            result.base_image_data_url =
                before.map(|bytes| to_data_url(image_mime_for_path(old).unwrap_or(mime), &bytes));
            result.working_image_data_url = after.map(|bytes| to_data_url(mime, &bytes));
        } else if let Some(bytes) = after {
            result.is_binary = bytes.iter().take(8192).any(|&b| b == 0);
            if !result.is_binary {
                result.plain_content = Some(String::from_utf8_lossy(&bytes).into_owned());
            }
        }
    }
    Ok(result)
}
