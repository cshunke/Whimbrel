//! Provider sign-in for Git HTTPS hosts: GitHub OAuth Device Flow, GitLab.com
//! OAuth Authorization Code + PKCE with a loopback callback, and token-page
//! links for Gitee and manual setups.
//!
//! OAuth client ids are public identifiers baked in at build time:
//! `WHIMBREL_GITHUB_CLIENT_ID` (GitHub OAuth App with Device Flow enabled) and
//! `WHIMBREL_GITLAB_CLIENT_ID` (GitLab.com non-confidential OAuth application
//! with redirect URI `http://127.0.0.1:45871/callback`). No client secret is
//! used or shipped. When a client id is absent, the provider reports
//! `oauthAvailable = false` and the UI falls back to personal access tokens.

use crate::{Result, SvnError};
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use uuid::Uuid;

const GITEE_HOST: &str = "gitee.com";
const GITHUB_DEVICE_CODE_URL: &str = "https://github.com/login/device/code";
const GITHUB_TOKEN_URL: &str = "https://github.com/login/oauth/access_token";
const GITHUB_USER_URL: &str = "https://api.github.com/user";
const GITLAB_AUTHORIZE_URL: &str = "https://gitlab.com/oauth/authorize";
const GITLAB_TOKEN_URL: &str = "https://gitlab.com/oauth/token";
const GITLAB_USER_URL: &str = "https://gitlab.com/api/v4/user";

/// Fixed loopback port registered on the GitLab OAuth application.
pub const GITLAB_LOOPBACK_PORT: u16 = 45871;
const GITLAB_FLOW_TTL_SECONDS: u64 = 300;
const GITLAB_SCOPE: &str = "read_repository write_repository";

fn github_client_id() -> &'static str {
    option_env!("WHIMBREL_GITHUB_CLIENT_ID").unwrap_or("").trim()
}

fn gitlab_client_id() -> &'static str {
    option_env!("WHIMBREL_GITLAB_CLIENT_ID").unwrap_or("").trim()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum GitProvider {
    GitHub,
    GitLab,
    Gitee,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitAuthProviderInfo {
    pub provider: Option<GitProvider>,
    pub oauth_available: bool,
    pub token_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitOAuthStart {
    pub provider: GitProvider,
    pub user_code: Option<String>,
    pub verification_uri: String,
    pub interval_seconds: u64,
    pub expires_in_seconds: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OAuthPollOutcome {
    Pending,
    SlowDown,
    Authorized { username: String, token: String },
    Expired,
    Denied,
}

pub fn provider_for_host(host_key: &str) -> Option<GitProvider> {
    let url = reqwest::Url::parse(host_key.trim()).ok()?;
    let host = url.host_str()?.to_ascii_lowercase();
    match host.as_str() {
        "github.com" => Some(GitProvider::GitHub),
        "gitlab.com" => Some(GitProvider::GitLab),
        host if host == GITEE_HOST => Some(GitProvider::Gitee),
        _ => None,
    }
}

pub fn token_url(provider: GitProvider) -> Option<String> {
    match provider {
        GitProvider::GitHub => Some("https://github.com/settings/tokens".into()),
        GitProvider::GitLab => Some("https://gitlab.com/-/user_settings/personal_access_tokens".into()),
        GitProvider::Gitee => Some(format!(
            "https://{GITEE_HOST}/profile/personal_access_tokens"
        )),
    }
}

pub fn oauth_available(provider: GitProvider) -> bool {
    match provider {
        GitProvider::GitHub => !github_client_id().is_empty(),
        GitProvider::GitLab => !gitlab_client_id().is_empty(),
        GitProvider::Gitee => false,
    }
}

pub fn provider_info(host_key: &str) -> GitAuthProviderInfo {
    let provider = provider_for_host(host_key);
    GitAuthProviderInfo {
        provider,
        oauth_available: provider.is_some_and(oauth_available),
        token_url: provider.and_then(token_url),
    }
}

struct GitHubFlow {
    client_id: String,
    device_code: String,
    interval: Duration,
    expires_at: Instant,
}

impl Clone for GitHubFlow {
    fn clone(&self) -> Self {
        Self {
            client_id: self.client_id.clone(),
            device_code: self.device_code.clone(),
            interval: self.interval,
            expires_at: self.expires_at,
        }
    }
}

struct GitLabFlow {
    client_id: String,
    listener: TcpListener,
    verifier: String,
    state: String,
    redirect_uri: String,
    expires_at: Instant,
}

enum PendingFlow {
    GitHub(GitHubFlow),
    GitLab(GitLabFlow),
}

struct PendingState {
    flows: HashMap<String, PendingFlow>,
    cancelled: HashMap<String, Instant>,
}

fn pending_state() -> &'static Mutex<PendingState> {
    static STATE: OnceLock<Mutex<PendingState>> = OnceLock::new();
    STATE.get_or_init(|| {
        Mutex::new(PendingState {
            flows: HashMap::new(),
            cancelled: HashMap::new(),
        })
    })
}

fn lock_state() -> std::sync::MutexGuard<'static, PendingState> {
    pending_state()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn insert_flow(host_key: &str, flow: PendingFlow) {
    let mut state = lock_state();
    state.cancelled.remove(host_key);
    state.flows.insert(host_key.to_string(), flow);
}

fn take_flow(host_key: &str) -> Option<PendingFlow> {
    lock_state().flows.remove(host_key)
}

fn restore_flow(host_key: &str, flow: PendingFlow) -> bool {
    let mut state = lock_state();
    let now = Instant::now();
    state
        .cancelled
        .retain(|_, at| now.duration_since(*at) < Duration::from_secs(10));
    if state.cancelled.contains_key(host_key) {
        return false;
    }
    state.flows.insert(host_key.to_string(), flow);
    true
}

pub fn cancel(host_key: &str) {
    let mut state = lock_state();
    state.flows.remove(host_key);
    state.cancelled.insert(host_key.to_string(), Instant::now());
}

pub async fn start(host_key: &str) -> Result<GitOAuthStart> {
    let provider = provider_for_host(host_key)
        .ok_or_else(|| SvnError::Git("No sign-in is available for this host".into()))?;
    match provider {
        GitProvider::GitHub => {
            let client_id = github_client_id();
            if client_id.is_empty() {
                return Err(SvnError::Git(
                    "GitHub sign-in is not configured in this build".into(),
                ));
            }
            let device = request_github_device_code(client_id).await?;
            let start = GitOAuthStart {
                provider,
                user_code: Some(device.user_code.clone()),
                verification_uri: device.verification_uri.clone(),
                interval_seconds: device.interval.max(1),
                expires_in_seconds: device.expires_in,
            };
            insert_flow(
                host_key,
                PendingFlow::GitHub(GitHubFlow {
                    client_id: client_id.to_string(),
                    device_code: device.device_code,
                    interval: Duration::from_secs(device.interval.max(1)),
                    expires_at: Instant::now() + Duration::from_secs(device.expires_in),
                }),
            );
            Ok(start)
        }
        GitProvider::GitLab => {
            let client_id = gitlab_client_id();
            if client_id.is_empty() {
                return Err(SvnError::Git(
                    "GitLab sign-in is not configured in this build".into(),
                ));
            }
            let start = start_gitlab_flow(host_key, client_id)?;
            Ok(start)
        }
        GitProvider::Gitee => Err(SvnError::Git(
            "Gitee uses personal access tokens instead of browser sign-in".into(),
        )),
    }
}

pub async fn poll(host_key: &str) -> Result<OAuthPollOutcome> {
    let flow = take_flow(host_key)
        .ok_or_else(|| SvnError::Git("No sign-in is in progress".into()))?;
    match flow {
        PendingFlow::GitHub(flow) => poll_github(host_key, flow).await,
        PendingFlow::GitLab(flow) => poll_gitlab(host_key, flow).await,
    }
}

fn http_client() -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .user_agent("Whimbrel")
        .build()
        .map_err(|e| SvnError::Git(format!("Sign-in HTTP client error: {e}")))
}

#[derive(Debug, Deserialize)]
struct GitHubDeviceResponse {
    device_code: String,
    user_code: String,
    verification_uri: String,
    expires_in: u64,
    #[serde(default = "default_github_interval")]
    interval: u64,
}

fn default_github_interval() -> u64 {
    5
}

fn parse_github_device_response(body: &str) -> Result<GitHubDeviceResponse> {
    serde_json::from_str(body)
        .map_err(|_| SvnError::Git("GitHub sign-in returned an unexpected response".into()))
}

async fn request_github_device_code(client_id: &str) -> Result<GitHubDeviceResponse> {
    let client = http_client()?;
    let response = client
        .post(GITHUB_DEVICE_CODE_URL)
        .header("Accept", "application/json")
        .form(&[("client_id", client_id), ("scope", "repo")])
        .send()
        .await
        .map_err(|e| SvnError::Git(format!("GitHub sign-in request failed: {e}")))?;
    let status = response.status();
    let body = response
        .text()
        .await
        .map_err(|e| SvnError::Git(format!("GitHub sign-in response failed: {e}")))?;
    if !status.is_success() {
        return Err(SvnError::Git(format!("GitHub sign-in failed ({status})")));
    }
    let device = parse_github_device_response(&body)?;
    if device.verification_uri.is_empty() || device.user_code.is_empty() {
        return Err(SvnError::Git(
            "GitHub sign-in returned an unexpected response".into(),
        ));
    }
    Ok(device)
}

#[derive(Debug, PartialEq, Eq)]
enum GitHubTokenState {
    Authorized(String),
    Pending,
    SlowDown,
    Expired,
    Denied,
    Failed(String),
}

fn parse_github_token_response(body: &str) -> Result<GitHubTokenState> {
    #[derive(Deserialize, Default)]
    struct Body {
        access_token: Option<String>,
        error: Option<String>,
    }
    let body: Body = serde_json::from_str(body)
        .map_err(|_| SvnError::Git("GitHub sign-in returned an unexpected response".into()))?;
    if let Some(token) = body.access_token.filter(|token| !token.is_empty()) {
        return Ok(GitHubTokenState::Authorized(token));
    }
    match body.error.as_deref() {
        Some("authorization_pending") => Ok(GitHubTokenState::Pending),
        Some("slow_down") => Ok(GitHubTokenState::SlowDown),
        Some("expired_token") => Ok(GitHubTokenState::Expired),
        Some("access_denied") => Ok(GitHubTokenState::Denied),
        Some(other) => Ok(GitHubTokenState::Failed(format!(
            "GitHub sign-in failed: {other}"
        ))),
        None => Err(SvnError::Git(
            "GitHub sign-in returned an unexpected response".into(),
        )),
    }
}

async fn poll_github(host_key: &str, flow: GitHubFlow) -> Result<OAuthPollOutcome> {
    if Instant::now() >= flow.expires_at {
        return Ok(OAuthPollOutcome::Expired);
    }
    let client = http_client()?;
    let response = client
        .post(GITHUB_TOKEN_URL)
        .header("Accept", "application/json")
        .form(&[
            ("client_id", flow.client_id.as_str()),
            ("device_code", flow.device_code.as_str()),
            (
                "grant_type",
                "urn:ietf:params:oauth:grant-type:device_code",
            ),
        ])
        .send()
        .await
        .map_err(|e| SvnError::Git(format!("GitHub sign-in request failed: {e}")))?;
    let status = response.status();
    let body = response
        .text()
        .await
        .map_err(|e| SvnError::Git(format!("GitHub sign-in response failed: {e}")))?;
    if !status.is_success() {
        return Err(SvnError::Git(format!("GitHub sign-in failed ({status})")));
    }
    match parse_github_token_response(&body)? {
        GitHubTokenState::Authorized(token) => {
            let username = github_username(&client, &token).await;
            Ok(OAuthPollOutcome::Authorized { username, token })
        }
        GitHubTokenState::Pending => {
            if !restore_flow(host_key, PendingFlow::GitHub(flow)) {
                return Ok(OAuthPollOutcome::Denied);
            }
            Ok(OAuthPollOutcome::Pending)
        }
        GitHubTokenState::SlowDown => {
            let mut flow = flow;
            flow.interval += Duration::from_secs(5);
            if !restore_flow(host_key, PendingFlow::GitHub(flow)) {
                return Ok(OAuthPollOutcome::Denied);
            }
            Ok(OAuthPollOutcome::SlowDown)
        }
        GitHubTokenState::Expired => Ok(OAuthPollOutcome::Expired),
        GitHubTokenState::Denied => Ok(OAuthPollOutcome::Denied),
        GitHubTokenState::Failed(message) => Err(SvnError::Git(message)),
    }
}

async fn github_username(client: &reqwest::Client, token: &str) -> String {
    #[derive(Deserialize)]
    struct User {
        login: String,
    }
    let result = client
        .get(GITHUB_USER_URL)
        .header("Authorization", format!("Bearer {token}"))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await;
    if let Ok(response) = result {
        if response.status().is_success() {
            if let Ok(user) = response.json::<User>().await {
                if !user.login.trim().is_empty() {
                    return user.login;
                }
            }
        }
    }
    "x-access-token".into()
}

fn start_gitlab_flow(host_key: &str, client_id: &str) -> Result<GitOAuthStart> {
    let listener = TcpListener::bind(("127.0.0.1", GITLAB_LOOPBACK_PORT)).map_err(|e| {
        SvnError::Git(format!(
            "Could not start GitLab sign-in listener on port {GITLAB_LOOPBACK_PORT}: {e}"
        ))
    })?;
    listener
        .set_nonblocking(true)
        .map_err(SvnError::Io)?;
    let verifier = generate_pkce_verifier();
    let challenge = pkce_challenge(&verifier);
    let state = Uuid::new_v4().to_string();
    let redirect_uri = gitlab_redirect_uri(GITLAB_LOOPBACK_PORT);
    let authorization_url = gitlab_authorize_url(client_id, &redirect_uri, &state, &challenge);
    let expires_in = GITLAB_FLOW_TTL_SECONDS;
    insert_flow(
        host_key,
        PendingFlow::GitLab(GitLabFlow {
            client_id: client_id.to_string(),
            listener,
            verifier,
            state,
            redirect_uri,
            expires_at: Instant::now() + Duration::from_secs(expires_in),
        }),
    );
    Ok(GitOAuthStart {
        provider: GitProvider::GitLab,
        user_code: None,
        verification_uri: authorization_url,
        interval_seconds: 1,
        expires_in_seconds: expires_in,
    })
}

fn gitlab_redirect_uri(port: u16) -> String {
    format!("http://127.0.0.1:{port}/callback")
}

fn gitlab_authorize_url(
    client_id: &str,
    redirect_uri: &str,
    state: &str,
    code_challenge: &str,
) -> String {
    let mut url = reqwest::Url::parse(GITLAB_AUTHORIZE_URL).expect("static GitLab authorize URL");
    url.query_pairs_mut()
        .append_pair("client_id", client_id)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("state", state)
        .append_pair("code_challenge", code_challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("scope", GITLAB_SCOPE);
    url.to_string()
}

fn generate_pkce_verifier() -> String {
    let first = Uuid::new_v4().simple().to_string();
    let second = Uuid::new_v4().simple().to_string();
    format!("{first}{second}")
}

fn pkce_challenge(verifier: &str) -> String {
    let digest = Sha256::digest(verifier.as_bytes());
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(digest)
}

async fn poll_gitlab(host_key: &str, flow: GitLabFlow) -> Result<OAuthPollOutcome> {
    if Instant::now() >= flow.expires_at {
        return Ok(OAuthPollOutcome::Expired);
    }
    match flow.listener.accept() {
        Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
            if !restore_flow(host_key, PendingFlow::GitLab(flow)) {
                return Ok(OAuthPollOutcome::Denied);
            }
            Ok(OAuthPollOutcome::Pending)
        }
        Err(err) => Err(SvnError::Io(err)),
        Ok((mut stream, _)) => {
            let request = read_http_request(&mut stream);
            match parse_loopback_callback(&request, &flow.state) {
                LoopbackCallback::Code(code) => {
                    write_http_response(
                        &mut stream,
                        "200 OK",
                        "<!doctype html><meta charset=\"utf-8\"><title>Whimbrel</title><p>Sign-in complete. You can close this tab and return to Whimbrel.</p>",
                    );
                    let token = exchange_gitlab_code(
                        &flow.client_id,
                        &code,
                        &flow.verifier,
                        &flow.redirect_uri,
                    )
                    .await?;
                    let username = gitlab_username(&token).await;
                    Ok(OAuthPollOutcome::Authorized { username, token })
                }
                LoopbackCallback::Denied => {
                    write_http_response(
                        &mut stream,
                        "200 OK",
                        "<!doctype html><meta charset=\"utf-8\"><title>Whimbrel</title><p>Sign-in was cancelled. You can close this tab.</p>",
                    );
                    Ok(OAuthPollOutcome::Denied)
                }
                LoopbackCallback::Invalid => {
                    write_http_response(&mut stream, "404 Not Found", "Not found");
                    if !restore_flow(host_key, PendingFlow::GitLab(flow)) {
                        return Ok(OAuthPollOutcome::Denied);
                    }
                    Ok(OAuthPollOutcome::Pending)
                }
            }
        }
    }
}

fn read_http_request(stream: &mut TcpStream) -> String {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let mut buffer = [0u8; 4096];
    let count = stream.read(&mut buffer).unwrap_or(0);
    String::from_utf8_lossy(&buffer[..count]).into_owned()
}

fn write_http_response(stream: &mut TcpStream, status: &str, body: &str) {
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

#[derive(Debug, PartialEq, Eq)]
enum LoopbackCallback {
    Code(String),
    Denied,
    Invalid,
}

fn parse_loopback_callback(request: &str, expected_state: &str) -> LoopbackCallback {
    let Some(first_line) = request.lines().next() else {
        return LoopbackCallback::Invalid;
    };
    let mut parts = first_line.split_whitespace();
    let Some(method) = parts.next() else {
        return LoopbackCallback::Invalid;
    };
    let Some(target) = parts.next() else {
        return LoopbackCallback::Invalid;
    };
    if method != "GET" {
        return LoopbackCallback::Invalid;
    }
    let Ok(url) = reqwest::Url::parse(&format!("http://127.0.0.1{target}")) else {
        return LoopbackCallback::Invalid;
    };
    if url.path() != "/callback" {
        return LoopbackCallback::Invalid;
    }
    let mut code = None;
    let mut state = None;
    let mut error = None;
    for (key, value) in url.query_pairs() {
        match key.as_ref() {
            "code" => code = Some(value.into_owned()),
            "state" => state = Some(value.into_owned()),
            "error" => error = Some(value.into_owned()),
            _ => {}
        }
    }
    if state.as_deref() != Some(expected_state) {
        return LoopbackCallback::Invalid;
    }
    if error.is_some() {
        return LoopbackCallback::Denied;
    }
    match code {
        Some(code) if !code.is_empty() => LoopbackCallback::Code(code),
        _ => LoopbackCallback::Invalid,
    }
}

async fn exchange_gitlab_code(
    client_id: &str,
    code: &str,
    verifier: &str,
    redirect_uri: &str,
) -> Result<String> {
    let client = http_client()?;
    let response = client
        .post(GITLAB_TOKEN_URL)
        .header("Accept", "application/json")
        .form(&[
            ("client_id", client_id),
            ("code", code),
            ("grant_type", "authorization_code"),
            ("code_verifier", verifier),
            ("redirect_uri", redirect_uri),
        ])
        .send()
        .await
        .map_err(|e| SvnError::Git(format!("GitLab sign-in request failed: {e}")))?;
    let status = response.status();
    if !status.is_success() {
        return Err(SvnError::Git(format!("GitLab sign-in failed ({status})")));
    }
    #[derive(Deserialize)]
    struct Body {
        access_token: Option<String>,
    }
    let body: Body = response
        .json()
        .await
        .map_err(|_| SvnError::Git("GitLab sign-in returned an unexpected response".into()))?;
    body.access_token
        .filter(|token| !token.is_empty())
        .ok_or_else(|| SvnError::Git("GitLab sign-in returned no token".into()))
}

async fn gitlab_username(token: &str) -> String {
    #[derive(Deserialize)]
    struct User {
        username: String,
    }
    let client = match http_client() {
        Ok(client) => client,
        Err(_) => return "oauth2".into(),
    };
    let result = client
        .get(GITLAB_USER_URL)
        .header("Authorization", format!("Bearer {token}"))
        .send()
        .await;
    if let Ok(response) = result {
        if response.status().is_success() {
            if let Ok(user) = response.json::<User>().await {
                if !user.username.trim().is_empty() {
                    return user.username;
                }
            }
        }
    }
    "oauth2".into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_supported_providers_by_host_only() {
        assert_eq!(
            provider_for_host("https://github.com"),
            Some(GitProvider::GitHub)
        );
        assert_eq!(
            provider_for_host("https://GitHub.com:443"),
            Some(GitProvider::GitHub)
        );
        assert_eq!(
            provider_for_host("https://gitlab.com"),
            Some(GitProvider::GitLab)
        );
        assert_eq!(
            provider_for_host(&format!("https://{GITEE_HOST}")),
            Some(GitProvider::Gitee)
        );
        assert_eq!(provider_for_host("https://git.example.com"), None);
        assert_eq!(provider_for_host("https://github.com.example.com"), None);
        assert_eq!(provider_for_host("not a url"), None);
    }

    #[test]
    fn exposes_token_pages_for_all_three_providers() {
        let github = provider_info("https://github.com");
        assert_eq!(github.provider, Some(GitProvider::GitHub));
        assert_eq!(
            github.token_url.as_deref(),
            Some("https://github.com/settings/tokens")
        );
        let gitlab = provider_info("https://gitlab.com");
        assert_eq!(
            gitlab.token_url.as_deref(),
            Some("https://gitlab.com/-/user_settings/personal_access_tokens")
        );
        let gitee = provider_info(&format!("https://{GITEE_HOST}"));
        assert_eq!(
            gitee.token_url.as_deref(),
            Some(format!("https://{GITEE_HOST}/profile/personal_access_tokens").as_str())
        );
        assert!(!oauth_available(GitProvider::Gitee));
        let other = provider_info("https://code.example.com");
        assert_eq!(other.provider, None);
        assert_eq!(other.token_url, None);
        assert!(!other.oauth_available);
    }

    #[test]
    fn pkce_challenge_matches_rfc_7636_vector() {
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        assert_eq!(
            pkce_challenge(verifier),
            "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
        );
        let generated = generate_pkce_verifier();
        assert!((43..=128).contains(&generated.len()));
        assert!(generated
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '.' | '_' | '~')));
    }

    #[test]
    fn gitlab_authorize_url_carries_pkce_state_and_redirect() {
        let url = gitlab_authorize_url(
            "client-123",
            "http://127.0.0.1:45871/callback",
            "state-456",
            "challenge-789",
        );
        let parsed = reqwest::Url::parse(&url).unwrap();
        assert_eq!(parsed.host_str(), Some("gitlab.com"));
        assert_eq!(parsed.path(), "/oauth/authorize");
        let pairs: HashMap<_, _> = parsed.query_pairs().into_owned().collect();
        assert_eq!(pairs.get("client_id").map(String::as_str), Some("client-123"));
        assert_eq!(
            pairs.get("redirect_uri").map(String::as_str),
            Some("http://127.0.0.1:45871/callback")
        );
        assert_eq!(pairs.get("response_type").map(String::as_str), Some("code"));
        assert_eq!(pairs.get("state").map(String::as_str), Some("state-456"));
        assert_eq!(
            pairs.get("code_challenge").map(String::as_str),
            Some("challenge-789")
        );
        assert_eq!(
            pairs.get("code_challenge_method").map(String::as_str),
            Some("S256")
        );
        assert_eq!(
            pairs.get("scope").map(String::as_str),
            Some("read_repository write_repository")
        );
    }

    #[test]
    fn parses_loopback_callback_with_state_validation() {
        let request = "GET /callback?code=abc123&state=expected HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n";
        assert_eq!(
            parse_loopback_callback(request, "expected"),
            LoopbackCallback::Code("abc123".into())
        );
        let denied = "GET /callback?error=access_denied&state=expected HTTP/1.1\r\n\r\n";
        assert_eq!(
            parse_loopback_callback(denied, "expected"),
            LoopbackCallback::Denied
        );
        let wrong_state = "GET /callback?code=abc123&state=other HTTP/1.1\r\n\r\n";
        assert_eq!(
            parse_loopback_callback(wrong_state, "expected"),
            LoopbackCallback::Invalid
        );
        let favicon = "GET /favicon.ico HTTP/1.1\r\n\r\n";
        assert_eq!(
            parse_loopback_callback(favicon, "expected"),
            LoopbackCallback::Invalid
        );
        let post = "POST /callback?code=abc&state=expected HTTP/1.1\r\n\r\n";
        assert_eq!(
            parse_loopback_callback(post, "expected"),
            LoopbackCallback::Invalid
        );
        assert_eq!(parse_loopback_callback("", "expected"), LoopbackCallback::Invalid);
    }

    #[test]
    fn parses_github_device_code_and_token_responses() {
        let device = parse_github_device_response(
            r#"{"device_code":"dev","user_code":"ABCD-EFGH","verification_uri":"https://github.com/login/device","expires_in":900,"interval":5}"#,
        )
        .unwrap();
        assert_eq!(device.device_code, "dev");
        assert_eq!(device.user_code, "ABCD-EFGH");
        assert_eq!(device.verification_uri, "https://github.com/login/device");
        assert_eq!(device.expires_in, 900);
        assert_eq!(device.interval, 5);
        assert!(parse_github_device_response("not json").is_err());

        assert_eq!(
            parse_github_token_response(r#"{"access_token":"tok"}"#).unwrap(),
            GitHubTokenState::Authorized("tok".into())
        );
        assert_eq!(
            parse_github_token_response(r#"{"error":"authorization_pending"}"#).unwrap(),
            GitHubTokenState::Pending
        );
        assert_eq!(
            parse_github_token_response(r#"{"error":"slow_down"}"#).unwrap(),
            GitHubTokenState::SlowDown
        );
        assert_eq!(
            parse_github_token_response(r#"{"error":"expired_token"}"#).unwrap(),
            GitHubTokenState::Expired
        );
        assert_eq!(
            parse_github_token_response(r#"{"error":"access_denied"}"#).unwrap(),
            GitHubTokenState::Denied
        );
        assert_eq!(
            parse_github_token_response(r#"{"error":"incorrect_device_code"}"#).unwrap(),
            GitHubTokenState::Failed("GitHub sign-in failed: incorrect_device_code".into())
        );
        assert!(parse_github_token_response("{}").is_err());
        assert!(parse_github_token_response("not json").is_err());
    }
}
