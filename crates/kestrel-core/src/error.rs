use serde::Serialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum SvnError {
    #[error("SVN binary not found. Please install Subversion (e.g. `brew install svn`).")]
    BinaryNotFound,

    #[error("Authentication required for {url}")]
    AuthRequired { url: String, message: String },

    #[error("Git authentication required for {url}")]
    GitAuthRequired { url: String, message: String },

    #[error("Not a valid SVN working copy: {path}")]
    NotWorkingCopy { path: String },

    #[error("Working copy is locked; run Cleanup to recover: {message}")]
    WorkingCopyLocked { message: String },

    #[error("SVN command failed (exit {code:?}): {stderr}")]
    CommandFailed {
        code: Option<i32>,
        stderr: String,
    },

    #[error("Git: {0}")]
    Git(String),

    #[error("Failed to parse SVN XML output: {0}")]
    XmlParse(String),

    #[error("Keychain error: {0}")]
    Keychain(String),

    #[error("Config storage error: {0}")]
    Storage(String),

    #[error("SVN 1.10 or newer is required for stored credentials (--password-from-stdin). Upgrade Subversion or clear stored credentials.")]
    SvnTooOld,

    #[error("Operation cancelled")]
    Cancelled,

    #[error("Invalid revision {0}: revision must be a positive number")]
    InvalidRevision(i64),

    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SerializableError {
    pub code: String,
    pub message: String,
    pub url: Option<String>,
}

impl From<SvnError> for SerializableError {
    fn from(err: SvnError) -> Self {
        match &err {
            SvnError::BinaryNotFound => Self {
                code: "BINARY_NOT_FOUND".into(),
                message: err.to_string(),
                url: None,
            },
            SvnError::AuthRequired { url, message } => Self {
                code: "AUTH_REQUIRED".into(),
                message: message.clone(),
                url: Some(url.clone()),
            },
            SvnError::GitAuthRequired { url, message } => Self {
                code: "GIT_AUTH_REQUIRED".into(),
                message: message.clone(),
                url: Some(url.clone()),
            },
            SvnError::NotWorkingCopy { .. } => Self {
                code: "NOT_WORKING_COPY".into(),
                message: err.to_string(),
                url: None,
            },
            SvnError::WorkingCopyLocked { .. } => Self {
                code: "WC_LOCKED".into(),
                message: err.to_string(),
                url: None,
            },
            SvnError::CommandFailed { .. } => Self {
                code: "COMMAND_FAILED".into(),
                message: err.to_string(),
                url: None,
            },
            SvnError::Git(_) => Self {
                code: "GIT".into(),
                message: err.to_string(),
                url: None,
            },
            SvnError::XmlParse(_) => Self {
                code: "XML_PARSE".into(),
                message: err.to_string(),
                url: None,
            },
            SvnError::Keychain(_) => Self {
                code: "KEYCHAIN".into(),
                message: err.to_string(),
                url: None,
            },
            SvnError::Storage(_) => Self {
                code: "STORAGE".into(),
                message: err.to_string(),
                url: None,
            },
            SvnError::SvnTooOld => Self {
                code: "SVN_TOO_OLD".into(),
                message: err.to_string(),
                url: None,
            },
            SvnError::Cancelled => Self {
                code: "CANCELLED".into(),
                message: "Operation cancelled".into(),
                url: None,
            },
            SvnError::InvalidRevision(_) => Self {
                code: "INVALID_REVISION".into(),
                message: err.to_string(),
                url: None,
            },
            SvnError::Io(_) => Self {
                code: "IO".into(),
                message: err.to_string(),
                url: None,
            },
        }
    }
}

pub type Result<T> = std::result::Result<T, SvnError>;
