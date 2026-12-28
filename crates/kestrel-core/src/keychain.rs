use crate::error::{Result, SvnError};
use crate::models::Credentials;
use keyring::Entry;

const SERVICE_NAME: &str = "com.kestrel.svn";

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
