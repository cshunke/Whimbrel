use super::*;

pub async fn status(path: &Path) -> Result<Status> {
    let out = run(
        path,
        &[
            "--no-optional-locks",
            "status",
            "--porcelain=v2",
            "--branch",
            "--ahead-behind",
            "--renames",
            "--untracked-files=all",
            "-z",
        ],
    )
    .await?;
    let mut result = Status::default();
    let mut records = utf8(&out.stdout)?.split_terminator('\0');
    while let Some(record) = records.next() {
        if let Some(header) = record.strip_prefix("# ") {
            match header.split_once(' ') {
                Some(("branch.oid", oid)) if oid != "(initial)" => result.head = Some(oid.into()),
                Some(("branch.head", name)) if name != "(detached)" => {
                    result.branch = Some(name.into())
                }
                Some(("branch.upstream", upstream)) => result.upstream = Some(upstream.into()),
                Some(("branch.ab", ab)) => {
                    let (ahead, behind) = ab.split_once(" -").ok_or_else(malformed)?;
                    result.ahead = ahead.parse().map_err(|_| malformed())?;
                    result.behind = behind.parse().map_err(|_| malformed())?;
                }
                _ => {}
            }
            continue;
        }
        // Porcelain v2 has a fixed field count per record type. The last field
        // is a raw path, possibly containing spaces, tabs and newlines.
        let (kind, rest) = record.split_once(' ').ok_or_else(malformed)?;
        let (xy, file) = match kind {
            "?" => ("??", rest),
            "1" | "2" | "u" => {
                let count = match kind {
                    "1" => 8,
                    "2" => 9,
                    _ => 10,
                };
                let mut fields = rest.splitn(count, ' ');
                (
                    fields.next().ok_or_else(malformed)?,
                    fields.last().ok_or_else(malformed)?,
                )
            }
            _ => return Err(malformed()),
        };
        if xy.len() != 2 || !xy.is_ascii() {
            return Err(malformed());
        }
        let previous_path = if kind == "2" {
            Some(records.next().ok_or_else(malformed)?.into())
        } else {
            None
        };
        result.files.push(FileStatus {
            path: file.into(),
            previous_path,
            index: xy[..1].into(),
            worktree: xy[1..].into(),
            conflicted: kind == "u",
        });
    }
    Ok(result)
}

pub async fn history(path: &Path, all_branches: bool) -> Result<Vec<Commit>> {
    history_query(path, all_branches, None, None, 100, 0, None, None).await
}

pub async fn history_for_ref(
    path: &Path,
    all_branches: bool,
    ref_name: Option<&str>,
) -> Result<Vec<Commit>> {
    history_query(path, all_branches, ref_name, None, 100, 0, None, None).await
}

pub async fn history_query(
    path: &Path,
    all_branches: bool,
    ref_name: Option<&str>,
    file_path: Option<&str>,
    limit: usize,
    skip: usize,
    search: Option<&str>,
    search_mode: Option<&str>,
) -> Result<Vec<Commit>> {
    let limit = limit.clamp(1, 500);
    let limit_arg = format!("-{limit}");
    let skip_arg = format!("--skip={skip}");
    let mut args = vec![
        "log",
        limit_arg.as_str(),
        skip_arg.as_str(),
        "--date-order",
        "--no-color",
        "--decorate=short",
        "--no-show-signature",
        "-z",
        "--format=%H%x00%P%x00%D%x00%s%x00%b%x00%an%x00%aI",
    ];
    let query = search.map(str::trim).filter(|s| !s.is_empty());
    if let Some(query) = query {
        match search_mode.unwrap_or("message") {
            "message" => {
                args.extend([
                    "--regexp-ignore-case",
                    "--fixed-strings",
                    "--grep",
                    query,
                ]);
            }
            "author" => {
                args.extend([
                    "--regexp-ignore-case",
                    "--fixed-strings",
                    "--author",
                    query,
                ]);
            }
            "code" => {
                args.extend(["-S", query]);
            }
            _ => return Err(SvnError::Git("Invalid history search mode".into())),
        }
    }
    let file_clean = file_path.filter(|s| !s.is_empty());
    if let Some(f) = file_clean {
        validate_file(f)?;
        if !all_branches {
            args.push("--follow");
        }
    }
    if let Some(name) = ref_name {
        if !["refs/heads/", "refs/remotes/", "refs/tags/"]
            .iter()
            .any(|prefix| name.starts_with(prefix))
        {
            return Err(SvnError::Git("Expected a full branch or tag ref".into()));
        }
        run(path, &["show-ref", "--verify", "--quiet", "--", name]).await?;
        args.push(name);
    } else {
        let head = command()
            .current_dir(path)
            .args(["rev-parse", "--verify", "--quiet", "HEAD"])
            .output()
            .await?;
        if head.status.success() {
            args.push("HEAD");
        } else if head.status.code() != Some(1) {
            checked(head)?;
        } else if !all_branches {
            return Ok(Vec::new());
        }
        if all_branches {
            args.extend(["--branches", "--remotes", "--tags"]);
        }
    }
    args.push("--");
    if let Some(f) = file_clean {
        args.push(f);
    }
    let out = run(path, &args).await?;
    let text = String::from_utf8_lossy(&out.stdout);
    let mut fields = text.split_terminator('\0');
    let mut commits = Vec::new();
    while let Some(id) = fields.next() {
        commits.push(Commit {
            id: id.into(),
            parents: fields
                .next()
                .ok_or_else(malformed)?
                .split_whitespace()
                .map(str::to_owned)
                .collect(),
            refs: fields.next().ok_or_else(malformed)?.into(),
            subject: fields.next().ok_or_else(malformed)?.into(),
            body: fields.next().ok_or_else(malformed)?.trim().into(),
            author: fields.next().ok_or_else(malformed)?.into(),
            date: fields.next().ok_or_else(malformed)?.into(),
        });
    }
    Ok(commits)
}

pub async fn branches(path: &Path) -> Result<Vec<String>> {
    let out = run(
        path,
        &["for-each-ref", "--format=%(refname:strip=2)", "refs/heads/"],
    )
    .await?;
    Ok(utf8(&out.stdout)?.lines().map(str::to_owned).collect())
}

pub async fn blame(path: &Path, file: &str) -> Result<Vec<BlameLine>> {
    validate_file(file)?;
    let out = run(
        path,
        &["blame", "--line-porcelain", "--no-textconv", "--", file],
    )
    .await?;
    let mut lines = Vec::new();
    let text = String::from_utf8_lossy(&out.stdout);
    let mut records = text.lines();
    while let Some(header) = records.next() {
        let mut fields = header.split_whitespace();
        let commit = fields.next().ok_or_else(malformed)?;
        let line = fields
            .nth(1)
            .ok_or_else(malformed)?
            .parse()
            .map_err(|_| malformed())?;
        let mut author = None;
        loop {
            let field = records.next().ok_or_else(malformed)?;
            if let Some(text) = field.strip_prefix('\t') {
                lines.push(BlameLine {
                    line,
                    commit: commit.into(),
                    author: author.ok_or_else(malformed)?,
                    text: text.into(),
                });
                break;
            }
            if let Some(name) = field.strip_prefix("author ") {
                author = Some(name.to_owned());
            }
        }
    }
    Ok(lines)
}
