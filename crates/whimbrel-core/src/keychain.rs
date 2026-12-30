use crate::error::{Result, SvnError};
use crate::models::Credentials;
use keyring::Entry;

const SERVICE_NAME: &str = "com.whimbrel.svn";
const GIT_SERVICE_NAME: &str = "com.whimbrel.git";

fn account_key(repo_key: &str, username: &str) -> String {
    format!("{}::{}", repo_key.trim_end_matches('/'), username)
}

pub fn save_credentials(repo_key: &str, creds: &Credentials) -> Result<()> {
    let key = account_key(repo_key, &creds.username);
    let entry = Entry::new(SERVICE_NAME, &key).map_err(|e| SvnError::Keychain(e.to_string()))?;
    entry
        .set_password(&creds.password)
        .map_err(|e| SvnError::Keychain(e.to_string()))?;
    Ok(())
}

pub fn load_credentials(repo_key: &str, username: &str) -> Result<Option<Credentials>> {
    let key = account_key(repo_key, username);
    let entry = Entry::new(SERVICE_NAME, &key).map_err(|e| SvnError::Keychain(e.to_string()))?;
    match entry.get_password() {
        Ok(password) => Ok(Some(Credentials {
            username: username.to_string(),
            password,
        })),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(SvnError::Keychain(e.to_string())),
    }
}

pub fn delete_credentials(repo_key: &str, username: &str) -> Result<()> {
    let key = account_key(repo_key, username);
    let entry = Entry::new(SERVICE_NAME, &key).map_err(|e| SvnError::Keychain(e.to_string()))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(SvnError::Keychain(e.to_string())),
    }
}

fn git_entry(host_key: &str) -> Result<Entry> {
    let key = host_key.trim().trim_end_matches('/');
    Entry::new(GIT_SERVICE_NAME, key).map_err(|e| SvnError::Keychain(e.to_string()))
}

fn encode_git_credentials(creds: &Credentials) -> Result<String> {
    serde_json::to_string(creds).map_err(|e| SvnError::Keychain(e.to_string()))
}

fn decode_git_credentials(raw: &str) -> Result<Credentials> {
    serde_json::from_str(raw).map_err(|e| SvnError::Keychain(e.to_string()))
}

pub fn save_git_credentials(host_key: &str, creds: &Credentials) -> Result<()> {
    let entry = git_entry(host_key)?;
    let payload = encode_git_credentials(creds)?;
    entry
        .set_password(&payload)
        .map_err(|e| SvnError::Keychain(e.to_string()))
}

pub fn load_git_credentials(host_key: &str) -> Result<Option<Credentials>> {
    let entry = git_entry(host_key)?;
    match entry.get_password() {
        Ok(raw) => Ok(Some(decode_git_credentials(&raw)?)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(SvnError::Keychain(e.to_string())),
    }
}

pub fn delete_git_credentials(host_key: &str) -> Result<()> {
    let entry = git_entry(host_key)?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(SvnError::Keychain(e.to_string())),
    }
}

const AI_KEY_ACCOUNT: &str = "ai::api_key";

pub fn save_ai_api_key(api_key: &str) -> Result<()> {
    let entry = Entry::new(SERVICE_NAME, AI_KEY_ACCOUNT)
        .map_err(|e| SvnError::Keychain(e.to_string()))?;
    if api_key.trim().is_empty() {
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(SvnError::Keychain(e.to_string())),
        }
    } else {
        entry
            .set_password(api_key.trim())
            .map_err(|e| SvnError::Keychain(e.to_string()))
    }
}

pub fn load_ai_api_key() -> Result<Option<String>> {
    let entry = Entry::new(SERVICE_NAME, AI_KEY_ACCOUNT)
        .map_err(|e| SvnError::Keychain(e.to_string()))?;
    match entry.get_password() {
        Ok(val) if !val.trim().is_empty() => Ok(Some(val)),
        Ok(_) | Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(SvnError::Keychain(e.to_string())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn git_credentials_round_trip_as_json() {
        let creds = Credentials {
            username: "alice".into(),
            password: "token-123".into(),
        };
        let encoded = encode_git_credentials(&creds).unwrap();
        let decoded = decode_git_credentials(&encoded).unwrap();
        assert_eq!(decoded.username, "alice");
        assert_eq!(decoded.password, "token-123");
    }

    #[test]
    fn malformed_git_credentials_report_a_keychain_error() {
        assert!(matches!(
            decode_git_credentials("not json"),
            Err(SvnError::Keychain(_))
        ));
    }
}
