use whimbrel_core::git::{self, hunk::apply, DiffSource};
use std::{fs, path::Path, process::Command};
use tempfile::TempDir;

fn git(path: &Path, args: &[&str]) -> Vec<u8> {
    let output = Command::new("git")
        .current_dir(path)
        .arg("--literal-pathspecs")
        .args(args)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    output.stdout
}

fn repo(files: &[(&str, &[u8])]) -> TempDir {
    let dir = TempDir::new().unwrap();
    let path = dir.path();
    git(path, &["init", "-q", "-b", "main"]);
    for (key, value) in [
        ("user.name", "Test"),
        ("user.email", "test@example.com"),
        ("commit.gpgSign", "false"),
        ("core.hooksPath", ".no-hooks"),
        ("core.autocrlf", "false"),
        ("core.fileMode", "true"),
        ("diff.context", "3"),
    ] {
        git(path, &["config", key, value]);
    }
    for (file, bytes) in files {
        let name = path.join(file);
        fs::create_dir_all(name.parent().unwrap()).unwrap();
        fs::write(name, bytes).unwrap();
    }
    git(path, &["add", "-A"]);
    git(path, &["commit", "-qm", "base"]);
    dir
}

async fn patch(path: &Path, file: &str, staged: bool) -> String {
    let source = if staged {
        DiffSource::Staged
    } else {
        DiffSource::Working
    };
    git::diff(path, file, None, source, None, false)
        .await
        .unwrap()
        .unified_diff
}

async fn rejected(path: &Path, file: &str, staged: bool, diff: &str, hunk: usize) {
    let before = git(path, &["ls-files", "--stage", "-z"]);
    assert!(
        apply(path, file, staged, diff, hunk).await.is_err(),
        "{file:?}: {diff:?}"
    );
    assert_eq!(git(path, &["ls-files", "--stage", "-z"]), before);
}

#[tokio::test]
async fn stage_and_unstage_second_hunk_at_index_offset_with_repeated_context() {
    let block = |middle: &str| format!("a\nb\nc\nd\n{middle}\ne\nf\ng\nh\n");
    let prefix = block("prefix");
    let inserted = block("inserted");
    let old = block("old");
    let new = block("new");
    let base = format!("{prefix}{new}{old}{old}");
    let changed = format!("{inserted}{prefix}{new}{new}{old}");
    let dir = repo(&[("file", base.as_bytes())]);
    let path = dir.path();
    fs::write(path.join("file"), &changed).unwrap();
    let working = patch(path, "file", false).await;
    assert_eq!(working.matches("\n@@ ").count(), 2, "{working}");
    apply(path, "file", false, &working, 1).await.unwrap();
    assert_eq!(
        git(path, &["show", ":file"]),
        format!("{prefix}{new}{new}{old}").as_bytes()
    );
    assert_eq!(fs::read_to_string(path.join("file")).unwrap(), changed);

    let rest = patch(path, "file", false).await;
    apply(path, "file", false, &rest, 0).await.unwrap();
    assert_eq!(git(path, &["show", ":file"]), changed.as_bytes());
    let staged = patch(path, "file", true).await;
    fs::write(path.join("file"), "further working edits\n").unwrap();
    apply(path, "file", true, &staged, 1).await.unwrap();
    assert_eq!(
        git(path, &["show", ":file"]),
        format!("{inserted}{base}").as_bytes()
    );
    assert_eq!(
        fs::read(path.join("file")).unwrap(),
        b"further working edits\n"
    );
}

#[tokio::test]
async fn literal_paths_and_crlf_without_final_newline_round_trip() {
    let (file, pattern) = if cfg!(windows) {
        ("sub/-- space 雪", "[-]- space")
    } else {
        ("sub/-- space\t\n\"雪\\file ", ":(glob)*")
    };
    let before = b"first\r\n--- old\r\n@@ last";
    let after = b"first\r\n+++ new  \r\n@@ changed";
    let dir = repo(&[
        (file, before),
        ("-- space", b"untouched\n"),
        (pattern, before),
    ]);
    let path = dir.path();
    git(path, &["config", "diff.noprefix", "true"]);
    git(path, &["config", "apply.whitespace", "fix"]);
    for name in [file, pattern] {
        fs::write(path.join(name), after).unwrap();
        for staged in [false, true] {
            let diff = patch(path, name, staged).await;
            assert!(diff.contains("\\ No newline at end of file"));
            apply(&path.join("sub"), name, staged, &diff, 0)
                .await
                .unwrap();
            let expected: &[u8] = if staged { before } else { after };
            assert_eq!(git(path, &["show", &format!(":0:{name}")]), expected);
            assert_eq!(fs::read(path.join(name)).unwrap(), after);
            assert_eq!(git(path, &["show", ":-- space"]), b"untouched\n");
        }
    }
}

#[tokio::test]
async fn zero_context_insertion_deletion_and_empty_file_preserve_index_positions() {
    let dir = repo(&[("file", b"one\ntwo\nthree\nfour\n"), ("empty", b"")]);
    let path = dir.path();
    git(path, &["config", "diff.context", "0"]);
    fs::write(path.join("file"), b"zero\none\ntwo\nfour\n").unwrap();
    let diff = patch(path, "file", false).await;
    apply(path, "file", false, &diff, 1).await.unwrap();
    assert_eq!(git(path, &["show", ":file"]), b"one\ntwo\nfour\n");
    git(path, &["add", "file"]);
    let diff = patch(path, "file", true).await;
    apply(path, "file", true, &diff, 1).await.unwrap();
    assert_eq!(
        git(path, &["show", ":file"]),
        b"zero\none\ntwo\nthree\nfour\n"
    );
    fs::write(path.join("empty"), "first").unwrap();
    for staged in [false, true] {
        let diff = patch(path, "empty", staged).await;
        apply(path, "empty", staged, &diff, 0).await.unwrap();
        let expected: &[u8] = if staged { b"" } else { b"first" };
        assert_eq!(git(path, &["show", ":empty"]), expected);
    }
}

#[tokio::test]
async fn rejects_stale_filtered_forged_wrong_path_and_missing_hunks() {
    let base = b"one\n2\n3\n4\n5\n6\n7\n8\n9\nten\n";
    let dir = repo(&[("file", base), ("other", base)]);
    let path = dir.path();
    for name in ["file", "other"] {
        fs::write(path.join(name), "ONE\n2\n3\n4\n5\n6\n7\n8\n9\n ten\n").unwrap();
    }
    let current = patch(path, "file", false).await;
    let filtered = git::diff(path, "file", None, DiffSource::Working, None, true)
        .await
        .unwrap()
        .unified_diff;
    assert_ne!(filtered, current);
    rejected(path, "file", false, &filtered, 0).await;
    rejected(path, "file", false, &current, 2).await;
    rejected(path, "file", false, &current, usize::MAX).await;
    for file in ["other", "../file", ".git/config", "./file", "", "/file"] {
        rejected(path, file, false, &current, 0).await;
    }
    let forged = format!("{current}{}", patch(path, "other", false).await);
    rejected(path, "file", false, &forged, 0).await;
    // The selected first hunk still applies after the second one changes.
    fs::write(path.join("file"), "ONE\n2\n3\n4\n5\n6\n7\n8\n9\nTEN\n").unwrap();
    rejected(path, "file", false, &current, 0).await;
    git(path, &["add", "file"]);
    let staged = patch(path, "file", true).await;
    fs::write(path.join("file"), "ONE\n2\n3\n4\n5\n6\n7\n8\n9\nnew\n").unwrap();
    git(path, &["add", "file"]);
    rejected(path, "file", true, &staged, 0).await;
}

#[tokio::test]
async fn rejects_binary_images_and_invalid_utf8_even_outside_hunk() {
    let dir = repo(&[
        ("binary", b"x\0y"),
        ("image.png", b"text\n"),
        ("bad", b"text\n"),
        ("hidden", b"\xff\n1\n2\n3\n4\n5\n6\nold\n"),
    ]);
    let path = dir.path();
    fs::write(path.join("binary"), b"a\0b").unwrap();
    fs::write(path.join("image.png"), "changed\n").unwrap();
    fs::write(path.join("bad"), b"\xff\n").unwrap();
    fs::write(path.join("hidden"), b"\xff\n1\n2\n3\n4\n5\n6\nnew\n").unwrap();
    for staged in [false, true] {
        if staged {
            git(path, &["add", "-A"]);
        }
        for file in ["binary", "image.png", "bad", "hidden"] {
            let diff = patch(path, file, staged).await;
            rejected(path, file, staged, &diff, 0).await;
        }
    }
}

#[tokio::test]
async fn rejects_added_deleted_renamed_and_changed_modes() {
    let dir = repo(&[
        ("deleted", b"old\n"),
        ("old", b"rename\n"),
        ("mode", b"old\n"),
    ]);
    let path = dir.path();
    fs::write(path.join("added"), "new\n").unwrap();
    fs::remove_file(path.join("deleted")).unwrap();
    git(path, &["mv", "old", "new"]);
    fs::write(path.join("new"), "rename\nmore\n").unwrap();
    let rename = git::diff(path, "new", Some("old"), DiffSource::Staged, None, false)
        .await
        .unwrap();
    rejected(path, "new", true, &rename.unified_diff, 0).await;
    for file in ["added", "deleted", "new"] {
        rejected(path, file, false, &patch(path, file, false).await, 0).await;
    }
    git(path, &["add", "added", "deleted"]);
    fs::write(path.join("added"), "edited again\n").unwrap();
    rejected(path, "added", false, &patch(path, "added", false).await, 0).await;
    fs::write(path.join("mode"), "changed\n").unwrap();
    git(path, &["add", "--chmod=+x", "mode"]);
    for file in ["added", "deleted", "mode"] {
        rejected(path, file, true, &patch(path, file, true).await, 0).await;
    }
}
