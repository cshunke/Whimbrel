//! Git HTTPS authentication helpers: host-key extraction, error classification,
//! and the askpass helper mode used when git invokes Whimbrel for credentials.

use crate::keychain;
use crate::models::Credentials;
use crate::{Result, SvnError};

/// Environment marker set on every git child process that may use Whimbrel as its
/// askpass program. The helper mode exits before any Tauri or config initialization.
pub const ASKPASS_ENV: &str = "WHIMBREL_GIT_ASKPASS";

/// Normalize a remote URL to the `scheme://host[:port]` key used for keychain
/// entries and credential matching. Returns `None` for non-HTTP(S) URLs.
pub fn host_key_from_url(raw: &str) -> Option<String> {
    let url = reqwest::Url::parse(raw.trim()).ok()?;
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    Some(url.origin().ascii_serialization())
}

/// True when git's stderr indicates the remote requires credentials.
pub fn is_auth_failure(stderr: &str) -> bool {
    let lower = stderr.to_ascii_lowercase();
    [
        "could not read username",
        "could not read password",
        "terminal prompts disabled",
        "unable to read askpass response",
        "authentication failed",
        "the requested url returned error: 401",
        "the requested url returned error: 403",
        "http basic: access denied",
        "returned error: 401",
        "returned error: 403",
    ]
    .iter()
    .any(|needle| lower.contains(needle))
}

/// Extract the host key from an auth-related git error message.
pub fn auth_host_from_stderr(stderr: &str) -> Option<String> {
    // Git quotes the remote URL in messages such as
    // `fatal: Authentication failed for 'https://host/repo.git/'`.
    let mut rest = stderr;
    while let Some(start) = rest.find('\'') {
        let after = &rest[start + 1..];
        let Some(end) = after.find('\'') else { break };
        let candidate = &after[..end];
        if let Some(key) = host_key_from_url(candidate) {
            return Some(key);
        }
        rest = &after[end + 1..];
    }
    // Fallback for unquoted URLs (`The requested URL returned error: 401`).
    for scheme in ["https://", "http://"] {
        if let Some(pos) = stderr.find(scheme) {
            let tail = &stderr[pos..];
            let end = tail
                .find(|c: char| {
                    c.is_whitespace() || matches!(c, '\'' | '"' | '<' | '>' | ')' | ']')
                })
                .unwrap_or(tail.len());
            let candidate = tail[..end].trim_end_matches([',', '.', ';']);
            if let Some(key) = host_key_from_url(candidate) {
                return Some(key);
            }
        }
    }
    None
}

/// Classify a failed git invocation as an HTTPS authentication failure, when possible.
///
/// Returns `GitAuthRequired` only when the stderr both looks like an auth failure and
/// yields a usable `protocol://host[:port]` key; everything else stays a generic error.
pub fn classify_auth_failure(stderr: &str) -> Option<SvnError> {
    if !is_auth_failure(stderr) {
        return None;
    }
    let url = auth_host_from_stderr(stderr)?;
    let message = crate::redact::redact_url_credentials(stderr)
        .trim()
        .to_string();
    Some(SvnError::GitAuthRequired { url, message })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AskpassField {
    Username,
    Password,
}

/// Parse git's askpass prompt. Git runs with `LC_ALL=C`, so it asks:
/// `Username for 'https://host': ` and `Password for 'https://user@host': `.
pub fn parse_askpass_prompt(prompt: &str) -> Option<(AskpassField, &str)> {
    let (field, rest) = if let Some(rest) = prompt.strip_prefix("Username for '") {
        (AskpassField::Username, rest)
    } else {
        (
            AskpassField::Password,
            prompt.strip_prefix("Password for '")?,
        )
    };
    let end = rest.find('\'')?;
    Some((field, &rest[..end]))
}

pub fn answer_askpass(
    prompt: &str,
    lookup: impl FnOnce(&str) -> Result<Option<Credentials>>,
) -> Result<Option<String>> {
    let Some((field, url)) = parse_askpass_prompt(prompt) else {
        return Ok(None);
    };
    let Some(host_key) = host_key_from_url(url) else {
        return Ok(None);
    };
    let creds = lookup(&host_key)?;
    Ok(creds.map(|creds| match field {
        AskpassField::Username => creds.username,
        AskpassField::Password => creds.password,
    }))
}

/// Entry point for the hidden helper mode: when git invokes Whimbrel with
/// `WHIMBREL_GIT_ASKPASS` set and the prompt as argv[1], print the stored value
/// and exit. Returns `None` during normal application startup.
pub fn run_askpass_if_requested() -> Option<i32> {
    std::env::var_os(ASKPASS_ENV)?;
    let prompt = std::env::args().nth(1).unwrap_or_default();
    let code = match answer_askpass(&prompt, keychain::load_git_credentials) {
        Ok(Some(answer)) => {
            use std::io::Write;
            let mut stdout = std::io::stdout().lock();
            let _ = writeln!(stdout, "{answer}");
            let _ = stdout.flush();
            0
        }
        _ => 1,
    };
    Some(code)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn creds() -> Credentials {
        Credentials {
            username: "alice".into(),
            password: "token-123".into(),
        }
    }

    #[test]
    fn host_key_keeps_scheme_host_and_port_but_drops_userinfo_and_path() {
        assert_eq!(
            host_key_from_url("https://gitee.com/owner/repo.git").as_deref(),
            Some("https://gitee.com")
        );
        assert_eq!(
            host_key_from_url("https://alice:pass123@GitLab.Example.com:8443/group/project.git")
                .as_deref(),
            Some("https://gitlab.example.com:8443")
        );
        assert_eq!(
            host_key_from_url("http://127.0.0.1:18765/repo.git").as_deref(),
            Some("http://127.0.0.1:18765")
        );
        assert_eq!(host_key_from_url("git@github.com:owner/repo.git"), None);
        assert_eq!(host_key_from_url("ssh://git@github.com/owner/repo.git"), None);
        assert_eq!(host_key_from_url("not a url"), None);
    }

    #[test]
    fn classifies_the_reported_gitee_askpass_failure() {
        let stderr = "error: unable to read askpass response from 'false'\n\
fatal: could not read Username for 'https://gitee.com': terminal prompts disabled\n";
        match classify_auth_failure(stderr).expect("expected auth failure") {
            SvnError::GitAuthRequired { url, message } => {
                assert_eq!(url, "https://gitee.com");
                assert!(!message.contains("password"));
            }
            other => panic!("unexpected error: {other:?}"),
        }
    }

    #[test]
    fn classifies_authentication_failed_and_redacts_credentials() {
        let stderr = "fatal: Authentication failed for 'https://alice:pass123@gitee.example.com/repo.git/'";
        match classify_auth_failure(stderr).expect("expected auth failure") {
            SvnError::GitAuthRequired { url, message } => {
                assert_eq!(url, "https://gitee.example.com");
                assert!(!message.contains("pass123"));
                assert!(!message.contains("alice"));
                assert!(message.contains("https://***@gitee.example.com"));
            }
            other => panic!("unexpected error: {other:?}"),
        }
    }

    #[test]
    fn classifies_http_401_and_ignores_unrelated_failures() {
        let stderr = "fatal: unable to access 'https://host.example/team/repo.git/': The requested URL returned error: 401";
        match classify_auth_failure(stderr).expect("expected auth failure") {
            SvnError::GitAuthRequired { url, .. } => assert_eq!(url, "https://host.example"),
            other => panic!("unexpected error: {other:?}"),
        }
        assert!(classify_auth_failure("fatal: not a git repository").is_none());
        assert!(classify_auth_failure("fatal: bad revision 'HEAD'").is_none());
        // Auth-shaped errors without a host stay generic so the UI can show them as-is.
        assert!(classify_auth_failure("fatal: Authentication failed").is_none());
    }

    #[test]
    fn parses_askpass_prompts_and_answers_from_the_lookup() {
        let creds = creds();
        assert_eq!(
            parse_askpass_prompt("Username for 'https://gitee.com': "),
            Some((AskpassField::Username, "https://gitee.com"))
        );
        assert_eq!(
            parse_askpass_prompt("Password for 'https://alice@gitee.com': "),
            Some((
                AskpassField::Password,
                "https://alice@gitee.com"
            ))
        );
        assert_eq!(parse_askpass_prompt("Some other prompt"), None);

        let username = answer_askpass("Username for 'https://gitee.com': ", |host| {
            assert_eq!(host, "https://gitee.com");
            Ok(Some(creds.clone()))
        })
        .unwrap();
        assert_eq!(username.as_deref(), Some("alice"));

        let password = answer_askpass(
            "Password for 'https://alice@gitee.com': ",
            |host| {
                assert_eq!(host, "https://gitee.com");
                Ok(Some(creds.clone()))
            },
        )
        .unwrap();
        assert_eq!(password.as_deref(), Some("token-123"));

        let missing =
            answer_askpass("Username for 'https://gitee.com': ", |_| Ok(None)).unwrap();
        assert_eq!(missing, None);
        assert_eq!(
            answer_askpass("Unrelated prompt", |_| panic!("must not look up")).unwrap(),
            None
        );
    }
}
