use crate::error::{Result, SvnError};
use crate::models::{
    BlameLine, LockInfo, LogEntry, LogPath, RepoListEntry, StatusEntry, SvnInfo, SvnProperty,
    TreeConflictInfo,
};
use quick_xml::de::from_str;
use serde::Deserialize;
use std::path::Path;

// ---------------------------------------------------------------------------
// svn info --xml
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct XmlInfo {
    #[serde(default)]
    entry: Vec<XmlInfoEntry>,
}

#[derive(Debug, Deserialize)]
struct XmlInfoEntry {
    #[serde(rename = "@kind", default)]
    kind: String,
    #[serde(rename = "@path", default)]
    path: String,
    #[serde(rename = "@revision", default)]
    revision: i64,
    #[serde(default)]
    url: String,
    repository: Option<XmlRepository>,
    commit: Option<XmlCommit>,
}

#[derive(Debug, Deserialize)]
struct XmlRepository {
    #[serde(default)]
    root: String,
    #[serde(default)]
    uuid: String,
}

#[derive(Debug, Deserialize)]
struct XmlCommit {
    #[serde(rename = "@revision", default)]
    revision: i64,
    #[serde(default)]
    author: String,
    #[serde(default)]
    date: String,
}

pub fn parse_info_xml(xml: &str) -> Result<SvnInfo> {
    let parsed: XmlInfo = from_str(xml).map_err(|e| SvnError::XmlParse(e.to_string()))?;
    let entry = parsed
        .entry
        .into_iter()
        .next()
        .ok_or_else(|| SvnError::XmlParse("No <entry> found in svn info XML".into()))?;
    let repo = entry.repository.unwrap_or(XmlRepository {
        root: String::new(),
        uuid: String::new(),
    });
    let commit = entry.commit.unwrap_or(XmlCommit {
        revision: 0,
        author: String::new(),
        date: String::new(),
    });
    Ok(SvnInfo {
        path: entry.path,
        url: entry.url,
        repo_root: repo.root,
        repo_uuid: repo.uuid,
        revision: entry.revision,
        last_changed_rev: commit.revision,
        last_changed_author: commit.author,
        last_changed_date: commit.date,
        node_kind: entry.kind,
    })
}

#[derive(Debug, Deserialize)]
struct XmlInfoTreeOnly {
    #[serde(default)]
    entry: Vec<XmlInfoTreeEntry>,
}

#[derive(Debug, Deserialize)]
struct XmlInfoTreeEntry {
    #[serde(rename = "tree-conflict", default)]
    tree_conflict: Option<XmlTreeConflict>,
}

#[derive(Debug, Deserialize)]
struct XmlTreeConflict {
    #[serde(rename = "@action", default)]
    action: String,
    #[serde(rename = "@operation", default)]
    operation: String,
    #[serde(rename = "@kind", default)]
    kind: String,
    #[serde(rename = "@reason", default)]
    reason: String,
}

/// Extract the first `<tree-conflict>` metadata block from `svn info --xml`.
pub fn parse_tree_conflict_xml(xml: &str) -> Result<Option<TreeConflictInfo>> {
    let parsed: XmlInfoTreeOnly =
        from_str(xml).map_err(|e| SvnError::XmlParse(e.to_string()))?;
    Ok(parsed
        .entry
        .into_iter()
        .find_map(|entry| entry.tree_conflict)
        .map(|tc| TreeConflictInfo {
            action: tc.action,
            operation: tc.operation,
            kind: tc.kind,
            reason: tc.reason,
        }))
}

// ---------------------------------------------------------------------------
// svn status --xml
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct XmlStatus {
    #[serde(default)]
    target: Vec<XmlStatusTarget>,
    #[serde(default)]
    changelist: Vec<XmlChangelist>,
}

#[derive(Debug, Deserialize)]
struct XmlStatusTarget {
    #[serde(default)]
    entry: Vec<XmlStatusEntry>,
}

#[derive(Debug, Deserialize)]
struct XmlChangelist {
    #[serde(rename = "@name", default)]
    name: String,
    #[serde(default)]
    entry: Vec<XmlStatusEntry>,
}

#[derive(Debug, Deserialize)]
struct XmlStatusEntry {
    #[serde(rename = "@path", default)]
    path: String,
    #[serde(rename = "wc-status")]
    wc_status: Option<XmlWcStatus>,
}

#[derive(Debug, Deserialize)]
struct XmlWcStatus {
    #[serde(rename = "@item", default)]
    item: String,
    #[serde(rename = "@props", default)]
    props: String,
    #[serde(rename = "@revision")]
    revision: Option<i64>,
    #[serde(rename = "@copied", default)]
    copied: Option<String>,
    #[serde(rename = "@tree-conflicted", default)]
    tree_conflicted: Option<String>,
    lock: Option<XmlLock>,
}

#[derive(Debug, Deserialize)]
struct XmlLock {
    #[serde(default)]
    owner: String,
    comment: Option<String>,
    created: Option<String>,
}

fn convert_status_entry(
    entry: XmlStatusEntry,
    changelist: Option<String>,
    wc_root: &Path,
) -> Option<StatusEntry> {
    let wc = entry.wc_status?;
    let full_path = wc_root.join(&entry.path);
    let is_dir = !matches!(wc.item.as_str(), "deleted" | "missing")
        && std::fs::symlink_metadata(&full_path)
            .map(|m| m.is_dir())
            .unwrap_or(false);
    let lock = wc.lock.map(|l| LockInfo {
        owner: l.owner,
        comment: l.comment.filter(|s| !s.trim().is_empty()),
        created: l.created,
    });
    Some(StatusEntry {
        path: entry.path,
        item_status: wc.item,
        props_status: wc.props,
        revision: wc.revision,
        copied: wc.copied.as_deref() == Some("true"),
        tree_conflicted: wc.tree_conflicted.as_deref() == Some("true"),
        changelist,
        lock,
        is_dir,
    })
}

pub fn parse_status_xml(xml: &str, wc_root: &Path) -> Result<Vec<StatusEntry>> {
    let parsed: XmlStatus = from_str(xml).map_err(|e| SvnError::XmlParse(e.to_string()))?;
    let mut entries = Vec::new();

    for target in parsed.target {
        for entry in target.entry {
            if let Some(item) = convert_status_entry(entry, None, wc_root) {
                let props_changed =
                    item.props_status != "normal" && item.props_status != "none";
                if item.path == "."
                    && !item.tree_conflicted
                    && item.item_status != "conflicted"
                    && !props_changed
                {
                    continue;
                }
                entries.push(item);
            }
        }
    }

    for cl in parsed.changelist {
        let cl_name = Some(cl.name);
        for entry in cl.entry {
            if let Some(item) = convert_status_entry(entry, cl_name.clone(), wc_root) {
                entries.push(item);
            }
        }
    }

    entries.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(entries)
}

// ---------------------------------------------------------------------------
// svn log -v --xml
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct XmlLog {
    #[serde(default)]
    logentry: Vec<XmlLogEntry>,
}

#[derive(Debug, Deserialize)]
struct XmlLogEntry {
    #[serde(rename = "@revision", default)]
    revision: i64,
    #[serde(default)]
    author: String,
    #[serde(default)]
    date: String,
    #[serde(default)]
    msg: String,
    paths: Option<XmlLogPaths>,
}

#[derive(Debug, Deserialize)]
struct XmlLogPaths {
    #[serde(default)]
    path: Vec<XmlLogPath>,
}

#[derive(Debug, Deserialize)]
struct XmlLogPath {
    #[serde(rename = "@action", default)]
    action: String,
    #[serde(rename = "@kind")]
    kind: Option<String>,
    #[serde(rename = "@copyfrom-path")]
    copyfrom_path: Option<String>,
    #[serde(rename = "@copyfrom-rev")]
    copyfrom_rev: Option<i64>,
    #[serde(rename = "$text", default)]
    value: String,
}

pub fn parse_log_xml(xml: &str) -> Result<Vec<LogEntry>> {
    let parsed: XmlLog = from_str(xml).map_err(|e| SvnError::XmlParse(e.to_string()))?;
    Ok(parsed
        .logentry
        .into_iter()
        .map(|entry| {
            let paths = entry
                .paths
                .map(|p| {
                    p.path
                        .into_iter()
                        .map(|lp| LogPath {
                            action: lp.action,
                            kind: lp.kind,
                            path: lp.value.to_string(),
                            copyfrom_path: lp.copyfrom_path,
                            copyfrom_rev: lp.copyfrom_rev,
                        })
                        .collect()
                })
                .unwrap_or_default();
            LogEntry {
                revision: entry.revision,
                author: entry.author,
                date: entry.date,
                message: entry.msg,
                paths,
            }
        })
        .collect())
}

// ---------------------------------------------------------------------------
// svn list --xml
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct XmlLists {
    #[serde(default)]
    list: Vec<XmlList>,
}

#[derive(Debug, Deserialize)]
struct XmlList {
    #[serde(rename = "@path", default)]
    path: String,
    #[serde(default)]
    entry: Vec<XmlListEntry>,
}

#[derive(Debug, Deserialize)]
struct XmlListEntry {
    #[serde(rename = "@kind", default)]
    kind: String,
    #[serde(default)]
    name: String,
    size: Option<u64>,
    commit: Option<XmlCommit>,
}

pub fn parse_list_xml(xml: &str) -> Result<Vec<RepoListEntry>> {
    let parsed: XmlLists = from_str(xml).map_err(|e| SvnError::XmlParse(e.to_string()))?;
    let mut results = Vec::new();
    for list in parsed.list {
        let base = list.path.trim_end_matches('/');
        for entry in list.entry {
            let commit = entry.commit.unwrap_or(XmlCommit {
                revision: 0,
                author: String::new(),
                date: String::new(),
            });
            let url = crate::path_safety::join_svn_url(base, &entry.name);
            results.push(RepoListEntry {
                kind: entry.kind,
                name: entry.name,
                url,
                size: entry.size,
                commit_rev: commit.revision,
                commit_author: commit.author,
                commit_date: commit.date,
            });
        }
    }
    // Sort directories first, then alphabetically
    results.sort_by(|a, b| {
        let a_dir = a.kind == "dir";
        let b_dir = b.kind == "dir";
        b_dir.cmp(&a_dir).then_with(|| a.name.cmp(&b.name))
    });
    Ok(results)
}

// ---------------------------------------------------------------------------
// svn blame --xml
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct XmlBlame {
    #[serde(default)]
    target: Vec<XmlBlameTarget>,
}

#[derive(Debug, Deserialize)]
struct XmlBlameTarget {
    #[serde(default)]
    entry: Vec<XmlBlameEntry>,
}

#[derive(Debug, Deserialize)]
struct XmlBlameEntry {
    #[serde(rename = "@line-number", default)]
    line_number: usize,
    #[serde(default)]
    commit: Option<XmlCommit>,
}

pub fn parse_blame_xml(xml: &str, file_content: &str) -> Result<Vec<BlameLine>> {
    let parsed: XmlBlame = from_str(xml).map_err(|e| SvnError::XmlParse(e.to_string()))?;
    let lines: Vec<&str> = file_content.lines().collect();
    let mut out = Vec::new();
    if let Some(target) = parsed.target.into_iter().next() {
        for entry in target.entry {
            let idx = entry.line_number.saturating_sub(1);
            let content = lines.get(idx).copied().unwrap_or("").to_string();
            let (revision, author, date) = match entry.commit {
                Some(c) => (Some(c.revision), c.author, c.date),
                None => (None, String::new(), String::new()),
            };
            out.push(BlameLine {
                line_number: entry.line_number,
                revision,
                author,
                date,
                content,
            });
        }
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// svn proplist -v --xml
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
struct XmlProperties {
    #[serde(default)]
    target: Vec<XmlPropTarget>,
}

#[derive(Debug, Deserialize)]
struct XmlPropTarget {
    #[serde(default)]
    property: Vec<XmlPropItem>,
}

#[derive(Debug, Deserialize)]
struct XmlPropItem {
    #[serde(rename = "@name", default)]
    name: String,
    #[serde(rename = "@encoding", default)]
    encoding: Option<String>,
    #[serde(rename = "$text", default)]
    value: String,
}

pub fn parse_proplist_xml(xml: &str) -> Result<Vec<SvnProperty>> {
    use base64::Engine as _;
    let parsed: XmlProperties = from_str(xml).map_err(|e| SvnError::XmlParse(e.to_string()))?;
    let mut out = Vec::new();
    for target in parsed.target {
        for prop in target.property {
            let value = if prop.encoding.as_deref() == Some("base64") {
                base64::engine::general_purpose::STANDARD
                    .decode(prop.value.trim().as_bytes())
                    .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
                    .unwrap_or(prop.value)
            } else {
                prop.value
            };
            out.push(SvnProperty {
                name: prop.name,
                value,
            });
        }
    }
    Ok(out)
}


#[cfg(test)]
mod tests {
    use super::parse_status_xml;
    use std::path::Path;

    #[test]
    fn keeps_root_entry_when_properties_are_modified() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<status>
  <target path=".">
    <entry path=".">
      <wc-status item="normal" props="modified" revision="3" />
    </entry>
  </target>
</status>"#;
        let entries = parse_status_xml(xml, Path::new("/wc")).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].path, ".");
        assert_eq!(entries[0].props_status, "modified");
    }
}
