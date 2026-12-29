//! Helpers for keeping secrets out of command transcripts and error messages.

/// Replace any `scheme://userinfo@host` credentials with `scheme://***@host`.
pub fn redact_url_credentials(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(idx) = rest.find("://") {
        let scheme_end = idx + 3;
        out.push_str(&rest[..scheme_end]);
        let after = &rest[scheme_end..];
        let auth_len = after
            .find(|c: char| {
                c.is_whitespace() || matches!(c, '/' | '?' | '#' | '"' | '\'' | '`' | '<' | '>')
            })
            .unwrap_or(after.len());
        let auth = &after[..auth_len];
        if let Some(at) = auth.rfind('@') {
            out.push_str("***");
            out.push_str(&auth[at..]);
        } else {
            out.push_str(auth);
        }
        rest = &after[auth_len..];
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::redact_url_credentials;

    #[test]
    fn redacts_url_userinfo_without_touching_plain_urls() {
        assert_eq!(
            redact_url_credentials("svn diff https://alice:pw@host/repo"),
            "svn diff https://***@host/repo"
        );
        assert_eq!(
            redact_url_credentials("http://user:pw@proxy:8080/path and https://host/ok"),
            "http://***@proxy:8080/path and https://host/ok"
        );
        assert_eq!(
            redact_url_credentials("https://host/repo/a@2.txt"),
            "https://host/repo/a@2.txt"
        );
    }
}
