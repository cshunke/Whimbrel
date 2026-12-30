use whimbrel_core::git::{self, ManageAction, RebaseTodoItem};
use std::path::{Path, PathBuf};
use std::process::Command as StdCommand;
use tempfile::TempDir;

fn git(args: &[&str], cwd: &Path) -> String {
    let out = StdCommand::new("git")
        .args(args)
        .current_dir(cwd)
        .env("LC_ALL", "C")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {:?} failed: {}",
        args,
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).to_string()
}

fn init_repo(tmp: &Path) -> PathBuf {
    let repo = tmp.join("repo");
    std::fs::create_dir_all(&repo).unwrap();
    git(&["init", "-q"], &repo);
    git(&["config", "user.name", "Test"], &repo);
    git(&["config", "user.email", "test@example.com"], &repo);
    git(&["config", "core.autocrlf", "false"], &repo);
    git(&["config", "core.eol", "lf"], &repo);
    git(&["config", "commit.gpgsign", "false"], &repo);
    repo
}

fn write_commit(repo: &Path, file: &str, content: &str, message: &str) -> String {
    std::fs::write(repo.join(file), content).unwrap();
    git(&["add", "--", file], repo);
    git(&["commit", "-q", "-m", message], repo);
    git(&["rev-parse", "HEAD"], repo).trim().to_string()
}

/// Base commit plus `n` commits adding `f1.txt`, `f2.txt`, ... with messages one/two/three/four.
fn linear_fixture(n: usize) -> Option<(TempDir, PathBuf, String, Vec<String>, String)> {
    if StdCommand::new("git").arg("--version").output().is_err() {
        return None;
    }
    let tmp = TempDir::new().unwrap();
    let repo = init_repo(tmp.path());
    let base = write_commit(&repo, "base.txt", "base\n", "base");
    let names = ["one", "two", "three", "four"];
    let mut commits = Vec::new();
    for (i, name) in names.iter().take(n).enumerate() {
        let id = write_commit(&repo, &format!("f{}.txt", i + 1), &format!("{i}\n"), name);
        commits.push(id);
    }
    let head = commits.last().cloned().unwrap_or_else(|| base.clone());
    Some((tmp, repo, base, commits, head))
}

fn item(id: &str, action: &str, message: Option<&str>) -> RebaseTodoItem {
    RebaseTodoItem {
        id: id.into(),
        action: action.into(),
        message: message.map(str::to_string),
    }
}

fn subjects(repo: &Path) -> Vec<String> {
    git(&["log", "--format=%s"], repo)
        .lines()
        .map(str::to_string)
        .collect()
}

#[tokio::test]
async fn rebase_plan_returns_oldest_first_commits_and_validates_inputs() {
    let Some((_tmp, repo, base, commits, head)) = linear_fixture(3) else {
        return;
    };
    let plan = git::rebase_plan(&repo, &base, &head).await.unwrap();
    assert_eq!(
        plan.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(),
        commits.iter().map(String::as_str).collect::<Vec<_>>()
    );
    assert_eq!(
        plan.iter().map(|c| c.subject.as_str()).collect::<Vec<_>>(),
        vec!["one", "two", "three"]
    );
    assert_eq!(plan[1].original_message, "two\n");

    // Stale head is rejected.
    let err = git::rebase_plan(&repo, &base, &commits[0]).await.unwrap_err();
    assert!(err.to_string().contains("Expected HEAD"), "{err}");

    // Dirty tracked worktree is rejected.
    std::fs::write(repo.join("f1.txt"), "dirty\n").unwrap();
    let err = git::rebase_plan(&repo, &base, &head).await.unwrap_err();
    assert!(err.to_string().to_lowercase().contains("commit or stash"), "{err}");
    git(&["checkout", "--", "f1.txt"], &repo);

    // A commit not on HEAD's history is rejected as base.
    git(&["switch", "-q", "-c", "side", &base], &repo);
    let side = write_commit(&repo, "side.txt", "side\n", "side");
    git(&["switch", "-q", "-"], &repo);
    let err = git::rebase_plan(&repo, &side, &head).await.unwrap_err();
    assert!(err.to_string().to_lowercase().contains("ancestor"), "{err}");

    // Merge commits in the range are rejected.
    git(&["switch", "-q", "-c", "merge-side", &base], &repo);
    let _ = write_commit(&repo, "m.txt", "m\n", "merge side");
    git(&["switch", "-q", "-"], &repo);
    git(&["merge", "-q", "--no-ff", "--no-edit", "merge-side"], &repo);
    let head_with_merge = git(&["rev-parse", "HEAD"], &repo).trim().to_string();
    let err = git::rebase_plan(&repo, &base, &head_with_merge)
        .await
        .unwrap_err();
    assert!(err.to_string().to_lowercase().contains("merge"), "{err}");
}

#[tokio::test]
async fn interactive_rebase_rewords_and_drops_commits() {
    let Some((_tmp, repo, base, commits, head)) = linear_fixture(3) else {
        return;
    };
    let plan = vec![
        item(&commits[0], "pick", None),
        item(&commits[1], "reword", Some("two edited")),
        item(&commits[2], "drop", None),
    ];
    git::interactive_rebase(&repo, &base, &head, &plan)
        .await
        .unwrap();
    assert_eq!(subjects(&repo), vec!["two edited", "one", "base"]);
    assert!(!repo.join("f3.txt").exists());
    assert!(repo.join("f1.txt").exists() && repo.join("f2.txt").exists());
    assert_eq!(git::refs(&repo).await.unwrap().operation, None);
}

#[tokio::test]
async fn interactive_rebase_reorders_commits() {
    let Some((_tmp, repo, base, commits, head)) = linear_fixture(3) else {
        return;
    };
    let plan = vec![
        item(&commits[1], "pick", None),
        item(&commits[0], "pick", None),
        item(&commits[2], "pick", None),
    ];
    git::interactive_rebase(&repo, &base, &head, &plan)
        .await
        .unwrap();
    assert_eq!(subjects(&repo), vec!["three", "one", "two", "base"]);
}

#[tokio::test]
async fn interactive_rebase_squashes_and_fixes_up_commits() {
    let Some((_tmp, repo, base, commits, head)) = linear_fixture(3) else {
        return;
    };
    let plan = vec![
        item(&commits[0], "pick", None),
        item(&commits[1], "squash", Some("combined one two")),
        item(&commits[2], "fixup", None),
    ];
    git::interactive_rebase(&repo, &base, &head, &plan)
        .await
        .unwrap();
    assert_eq!(subjects(&repo), vec!["combined one two", "base"]);
    assert!(repo.join("f1.txt").exists() && repo.join("f2.txt").exists() && repo.join("f3.txt").exists());
}

fn conflict_fixture() -> Option<(TempDir, PathBuf, String, Vec<String>, String)> {
    if StdCommand::new("git").arg("--version").output().is_err() {
        return None;
    }
    let tmp = TempDir::new().unwrap();
    let repo = init_repo(tmp.path());
    let base = write_commit(&repo, "f.txt", "0\n", "base");
    let one = write_commit(&repo, "f.txt", "1\n", "one");
    let two = write_commit(&repo, "f.txt", "2\n", "two");
    let three = write_commit(&repo, "c.txt", "c\n", "three");
    Some((tmp, repo, base, vec![one, two, three.clone()], three))
}

#[tokio::test]
async fn interactive_rebase_conflict_continues_with_queued_messages_and_aborts() {
    // Continue path: drop `one` so `two` conflicts, then `three` rewords from the queue.
    let Some((_tmp, repo, base, commits, head)) = conflict_fixture() else {
        return;
    };
    let plan = vec![
        item(&commits[0], "drop", None),
        item(&commits[1], "pick", None),
        item(&commits[2], "reword", Some("three edited")),
    ];
    let err = git::interactive_rebase(&repo, &base, &head, &plan)
        .await
        .unwrap_err();
    assert!(!err.to_string().is_empty());
    assert_eq!(
        git::refs(&repo).await.unwrap().operation.as_deref(),
        Some("rebase")
    );
    assert_eq!(subjects(&repo), vec!["base"]);

    std::fs::write(repo.join("f.txt"), "2\n").unwrap();
    git(&["add", "f.txt"], &repo);
    let conflicted_head = git::status(&repo).await.unwrap().head;
    git::manage(
        &repo,
        ManageAction::ContinueOperation,
        Some("rebase"),
        None,
        conflicted_head.as_deref(),
    )
    .await
    .unwrap();
    assert_eq!(git::refs(&repo).await.unwrap().operation, None);
    assert_eq!(subjects(&repo), vec!["three edited", "two", "base"]);

    // Abort path: the same conflict is cleaned up without changing original history.
    let Some((_tmp, repo, base, commits, head)) = conflict_fixture() else {
        return;
    };
    let plan = vec![
        item(&commits[0], "drop", None),
        item(&commits[1], "pick", None),
        item(&commits[2], "pick", None),
    ];
    git::interactive_rebase(&repo, &base, &head, &plan)
        .await
        .unwrap_err();
    let conflicted_head = git::status(&repo).await.unwrap().head;
    git::manage(
        &repo,
        ManageAction::AbortOperation,
        Some("rebase"),
        None,
        conflicted_head.as_deref(),
    )
    .await
    .unwrap();
    assert_eq!(git::refs(&repo).await.unwrap().operation, None);
    assert_eq!(subjects(&repo), vec!["three", "two", "one", "base"]);
    assert_eq!(std::fs::read_to_string(repo.join("f.txt")).unwrap(), "2\n");
}

#[tokio::test]
async fn interactive_rebase_validates_plan_before_mutating_history() {
    let Some((_tmp, repo, base, commits, head)) = linear_fixture(3) else {
        return;
    };
    let cases: Vec<Vec<RebaseTodoItem>> = vec![
        // Missing a commit from the range.
        vec![item(&commits[0], "pick", None), item(&commits[1], "pick", None)],
        // Duplicate id.
        vec![
            item(&commits[0], "pick", None),
            item(&commits[0], "pick", None),
            item(&commits[2], "pick", None),
        ],
        // Leading squash.
        vec![
            item(&commits[0], "squash", Some("x")),
            item(&commits[1], "pick", None),
            item(&commits[2], "pick", None),
        ],
        // Empty reword message.
        vec![
            item(&commits[0], "reword", Some("   ")),
            item(&commits[1], "pick", None),
            item(&commits[2], "pick", None),
        ],
        // All dropped.
        vec![
            item(&commits[0], "drop", None),
            item(&commits[1], "drop", None),
            item(&commits[2], "drop", None),
        ],
        // Unknown action.
        vec![
            item(&commits[0], "bogus", None),
            item(&commits[1], "pick", None),
            item(&commits[2], "pick", None),
        ],
    ];
    for plan in cases {
        assert!(git::interactive_rebase(&repo, &base, &head, &plan)
            .await
            .is_err());
        assert_eq!(git::status(&repo).await.unwrap().head.as_deref(), Some(head.as_str()));
        assert_eq!(subjects(&repo), vec!["three", "two", "one", "base"]);
    }

    let plan = vec![
        item(&commits[0], "pick", None),
        item(&commits[1], "pick", None),
        item(&commits[2], "pick", None),
    ];
    let err = git::interactive_rebase(&repo, &base, &commits[0], &plan)
        .await
        .unwrap_err();
    assert!(err.to_string().contains("Expected HEAD"), "{err}");
}
