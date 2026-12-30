use whimbrel_core::git::conflict::{read, resolve};
use std::{fs, path::Path, process::Command};
use tempfile::TempDir;

fn git(path: &Path, args: &[&str]) -> Vec<u8> {
    let out = Command::new("git")
        .current_dir(path)
        .arg("--literal-pathspecs")
        .args(args)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
    out.stdout
}

fn commit(path: &Path, file: &str, bytes: Option<&[u8]>, message: &str) {
    let target = path.join(file);
    if let Some(bytes) = bytes {
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        fs::write(target, bytes).unwrap();
    } else if target.exists() {
        fs::remove_file(target).unwrap();
    }
    git(path, &["add", "-A"]);
    git(path, &["commit", "--allow-empty", "-qm", message]);
}

fn conflict(file: &str, base: Option<&[u8]>, ours: Option<&[u8]>, theirs: Option<&[u8]>) -> TempDir {
    let dir = TempDir::new().unwrap();
    let path = dir.path();
    git(path, &["init", "-q", "-b", "main"]);
    for (key, value) in [
        ("user.name", "Test Author"),
        ("user.email", "test@example.com"),
        ("commit.gpgSign", "false"),
        ("core.hooksPath", ".no-hooks"),
        ("core.autocrlf", "false"),
        ("rerere.enabled", "false"),
    ] {
        git(path, &["config", key, value]);
    }
    commit(path, file, base, "base");
    git(path, &["switch", "-qc", "topic"]);
    commit(path, file, theirs, "theirs");
    git(path, &["switch", "-q", "main"]);
    commit(path, file, ours, "ours");
    let merge = Command::new("git").current_dir(path).args(["merge", "topic"]).output().unwrap();
    assert_eq!(merge.status.code(), Some(1));
    assert!(!git(path, &["ls-files", "-u"]).is_empty());
    dir
}

fn text_conflict(file: &str) -> TempDir {
    conflict(file, Some(b"base\r\n"), Some(b"ours\n\n"), Some("théirs".as_bytes()))
}

fn assert_resolved(path: &Path, file: &str, bytes: &[u8]) {
    assert_eq!(fs::read(path.join(file)).unwrap(), bytes);
    assert!(git(path, &["ls-files", "-u"]).is_empty());
    assert_eq!(git(path, &["cat-file", "blob", &format!(":0:{file}")]), bytes);
}

#[tokio::test]
async fn read_preserves_text_and_edited_stages_only_the_literal_file() {
    let file = if cfg!(windows) { "dir/[o]ther 雪" } else { "dir/:(glob)*\t\n name" };
    let dir = text_conflict(file);
    let root = dir.path();
    let sub = root.join("dir");
    fs::write(sub.join("other"), "leave untracked").unwrap();
    let state = read(&sub, file).await.unwrap();
    assert!(!state.binary);
    assert_eq!(state.base.as_deref(), Some("base\r\n"));
    assert_eq!(state.ours.as_deref(), Some("ours\n\n"));
    assert_eq!(state.theirs.as_deref(), Some("théirs"));
    assert_eq!(state.working.unwrap(), fs::read_to_string(root.join(file)).unwrap());
    let edited = "combined\r\n\r\nno final newline";
    resolve(&sub, file, &state.token, "edited", Some(edited)).await.unwrap();
    assert_resolved(root, file, edited.as_bytes());
    assert!(git(root, &["ls-files", "--", "dir/other"]).is_empty());
    assert!(read(root, file).await.is_err());
    assert!(resolve(root, file, &state.token, "theirs", None).await.is_err());
}

#[tokio::test]
async fn read_add_add_distinguishes_absent_base_and_missing_working_from_empty_text() {
    let dir = conflict("file", None, Some(b"ours"), Some(b"theirs"));
    let path = dir.path();
    fs::remove_file(path.join("file")).unwrap();
    let state = read(path, "file").await.unwrap();
    assert_eq!(state.base, None);
    assert_eq!(state.working, None);
    assert!(resolve(path, "file", &state.token, "working", None).await.is_err());
    resolve(path, "file", &state.token, "edited", Some("")).await.unwrap();
    assert_resolved(path, "file", b"");
}

#[tokio::test]
async fn resolve_rejects_markers_missing_edits_and_unknown_choices_without_writing() {
    let dir = text_conflict("file");
    let path = dir.path();
    let state = read(path, "file").await.unwrap();
    for (choice, content) in [
        ("working", None), ("edited", None), ("other", Some("bad")),
        ("edited", Some("<<<<<<< HEAD\nfoo")), ("edited", Some("foo\n||||||| base\n")),
        ("edited", Some("foo\r\n=======\r\nbar")), ("edited", Some(">>>>>>> branch")),
    ] {
        assert!(resolve(path, "file", &state.token, choice, content).await.is_err());
    }
    fs::write(path.join(".gitattributes"), "file conflict-marker-size=5\n").unwrap();
    assert!(resolve(path, "file", &state.token, "edited", Some("<<<<< HEAD")).await.is_err());
    assert_eq!(read(path, "file").await.unwrap().token, state.token);
    fs::write(path.join("file"), b"external\n").unwrap();
    let current = read(path, "file").await.unwrap();
    resolve(path, "file", &current.token, "working", None).await.unwrap();
    assert_resolved(path, "file", b"external\n");
}

#[tokio::test]
async fn resolve_rejects_stale_working_and_changed_unmerged_stages() {
    let dir = text_conflict("file");
    let path = dir.path();
    let before = read(path, "file").await.unwrap();
    fs::write(path.join("file"), "external").unwrap();
    assert!(resolve(path, "file", &before.token, "edited", Some("overwrite")).await.is_err());
    let current = read(path, "file").await.unwrap();
    git(path, &["read-tree", "--empty"]);
    git(path, &["read-tree", "-m", "HEAD^", "MERGE_HEAD", "HEAD"]);
    let swapped = read(path, "file").await.unwrap();
    assert_eq!(swapped.working, current.working);
    assert_eq!(swapped.ours, current.theirs);
    assert_ne!(current.token, swapped.token);
    assert!(resolve(path, "file", &current.token, "ours", None).await.is_err());
    assert_eq!(fs::read(path.join("file")).unwrap(), b"external");
    resolve(path, "file", &swapped.token, "ours", None).await.unwrap();
    assert_resolved(path, "file", "théirs".as_bytes());
}

#[tokio::test]
async fn resolve_uses_exact_binary_side_or_external_bytes() {
    for (choice, bytes) in [("ours", b"\0ours".as_slice()), ("theirs", b"\xffother"), ("working", b"\0external")] {
        let dir = conflict("--force", Some(b"\0base"), Some(b"\0ours"), Some(b"\xffother"));
        let path = dir.path();
        fs::write(path.join("--force"), b"\0external").unwrap();
        let state = read(path, "--force").await.unwrap();
        assert!(state.binary);
        assert_eq!(state.ours.as_deref(), Some(""));
        assert_eq!(state.theirs.as_deref(), Some(""));
        assert!(resolve(path, "--force", &state.token, "edited", Some("bad")).await.is_err());
        resolve(path, "--force", &state.token, choice, None).await.unwrap();
        assert_resolved(path, "--force", bytes);
    }
}

#[tokio::test]
async fn resolve_explicit_deleted_side_stages_deletion_only_for_its_path() {
    for choice in ["ours", "theirs"] {
        let modified = Some(b"modified".as_slice());
        let (ours, theirs) = if choice == "ours" { (None, modified) } else { (modified, None) };
        let file = if cfg!(windows) { "[o]ther" } else { ":(glob)*" };
        let dir = conflict(file, Some(b"base"), ours, theirs);
        let path = dir.path();
        fs::write(path.join("other"), b"keep").unwrap();
        let state = read(path, file).await.unwrap();
        assert_eq!(state.ours.is_none(), ours.is_none());
        assert_eq!(state.theirs.is_none(), theirs.is_none());
        fs::write(path.join(file), b"new work").unwrap();
        assert!(resolve(path, file, &state.token, choice, None).await.is_err());
        assert_eq!(fs::read(path.join(file)).unwrap(), b"new work");
        let current = read(path, file).await.unwrap();
        resolve(path, file, &current.token, choice, None).await.unwrap();
        assert!(!path.join(file).exists());
        assert!(git(path, &["ls-files", "-s"]).is_empty());
        assert_eq!(fs::read(path.join("other")).unwrap(), b"keep");
    }
}

#[cfg(unix)]
#[tokio::test]
async fn resolve_rejects_unsafe_paths_symlinks_and_obstructions_and_breaks_hard_links() {
    use std::os::unix::fs::symlink;
    let file = "dir/file";
    let dir = text_conflict(file);
    let path = dir.path();
    let outside = TempDir::new().unwrap();
    let victim = outside.path().join("file");
    let target = path.join(file);
    fs::copy(&target, &victim).unwrap();
    let state = read(path, file).await.unwrap();
    for bad in ["", "dir", "dir/../dir/file", "dir//file", ".git/config", "./dir/file", victim.to_str().unwrap()] {
        assert!(read(path, bad).await.is_err());
        assert!(resolve(path, bad, &state.token, "ours", None).await.is_err());
    }
    fs::remove_file(&target).unwrap();
    fs::create_dir(&target).unwrap();
    fs::write(target.join("keep"), "keep").unwrap();
    assert!(resolve(path, file, &state.token, "ours", None).await.is_err());
    assert_eq!(fs::read(target.join("keep")).unwrap(), b"keep");
    fs::remove_dir_all(&target).unwrap();
    symlink(&victim, &target).unwrap();
    assert!(read(path, file).await.is_err());
    assert!(resolve(path, file, &state.token, "edited", Some("bad")).await.is_err());
    fs::remove_file(&target).unwrap();
    fs::remove_dir(path.join("dir")).unwrap();
    symlink(outside.path(), path.join("dir")).unwrap();
    assert!(read(path, file).await.is_err());
    assert!(resolve(path, file, &state.token, "theirs", None).await.is_err());
    fs::remove_file(path.join("dir")).unwrap();
    fs::create_dir(path.join("dir")).unwrap();
    fs::hard_link(&victim, &target).unwrap();
    let linked = read(path, file).await.unwrap();
    resolve(path, file, &linked.token, "edited", Some("safe")).await.unwrap();
    assert_resolved(path, file, b"safe");
    assert_eq!(fs::read_to_string(victim).unwrap(), state.working.unwrap());
}
