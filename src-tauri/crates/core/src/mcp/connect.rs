//! Resolve, check approval, start and shake hands. Ports `McpTargetService`,
//! `McpTargetRepositoryImpl` and `McpConnectService`.

use std::collections::BTreeMap;
use std::time::Duration;

use super::error::McpError;
use super::http;
use super::launcher;
use super::model::{ServerDraft, Transport};
use super::negotiation::{Negotiation, negotiate};
use super::proxy;
use super::sanitizer::Sanitizer;
use super::session::Session;
use super::stdio::{self, Sink};
use super::trust::{self, LaunchSnapshot, Owner};
use super::validator;
use crate::failure::Failure;
use crate::secrets::SecretStore;
use url::Url;

#[derive(Debug, Clone)]
pub struct ServerIds {
    pub user_id: String,
    pub project_id: String,
    pub server_id: String,
}

impl ServerIds {
    fn owner(&self) -> Owner<'_> {
        Owner {
            user_id: &self.user_id,
            project_id: &self.project_id,
            server_id: &self.server_id,
        }
    }
}

/// A resolved server, ready to start. Holds credentials: never log or persist it.
pub struct Target {
    pub ids: ServerIds,
    pub draft: ServerDraft,
    pub timeout: Duration,
    pub endpoint: Endpoint,
}

pub enum Endpoint {
    Stdio(LaunchSnapshot),
    Http { url: Url, proxy: Option<Url> },
}

/// The value of a `env.NAME` or `header.NAME` secret key.
fn secret_value<'a>(
    key: &str,
    environment: &'a BTreeMap<String, String>,
    headers: &'a BTreeMap<String, String>,
) -> Option<&'a String> {
    match key.strip_prefix("env.") {
        Some(name) => environment.get(name),
        None => key
            .strip_prefix("header.")
            .and_then(|name| headers.get(name)),
    }
}

/// `draft` is the saved server with its device secrets filled in.
pub async fn resolve(
    ids: ServerIds,
    draft: &ServerDraft,
    default_timeout: Duration,
    proxy_url: Option<&str>,
    inherited: &BTreeMap<String, String>,
) -> Result<Target, McpError> {
    // A saved plaintext header was already confirmed when the server was saved.
    let confirmed: Vec<String> = draft
        .headers
        .keys()
        .filter(|k| !draft.secret_keys.contains(&format!("header.{k}")))
        .cloned()
        .collect();
    let clean = validator::validate(draft, &confirmed)
        .map_err(|f| McpError::invalid(f.message().to_owned()))?;
    if clean.transport != draft.transport {
        return Err(McpError::invalid(
            "The saved transport does not match its target.",
        ));
    }
    for key in &clean.secret_keys {
        if secret_value(key, &clean.env, &clean.headers).is_none_or(String::is_empty) {
            return Err(McpError::invalid(format!(
                "Set the missing device secret \"{key}\" before connecting."
            )));
        }
    }
    let timeout = clean
        .settings
        .timeout_seconds
        .map_or(default_timeout, |s| Duration::from_secs(s.unsigned_abs()));
    if timeout.is_zero() {
        return Err(McpError::invalid("Timeout must be greater than zero."));
    }
    let endpoint = if clean.transport == Transport::Stdio {
        let launch = launcher::resolve(
            clean.command.as_deref().unwrap_or_default(),
            &clean.args,
            clean.cwd.as_deref(),
            &clean.env,
            inherited,
        )
        .await?;
        Endpoint::Stdio(launch)
    } else {
        http_endpoint(clean.url.as_deref(), proxy_url, inherited)?
    };
    Ok(Target {
        ids,
        draft: clean,
        timeout,
        endpoint,
    })
}

fn http_endpoint(
    url: Option<&str>,
    proxy_url: Option<&str>,
    inherited: &BTreeMap<String, String>,
) -> Result<Endpoint, McpError> {
    let text = url.unwrap_or_default();
    let url = Url::parse(text)
        .ok()
        .filter(|u| {
            matches!(u.scheme(), "http" | "https")
                && u.host_str().is_some_and(|h| !h.is_empty())
                && !http::has_user_info(text)
        })
        .ok_or_else(|| {
            McpError::invalid("Use an HTTP(S) server URL without embedded credentials.")
        })?;
    let proxy = proxy::resolve(&url, proxy_url, inherited)?;
    if proxy.as_ref().is_some_and(|p| p.scheme() == "https") {
        return Err(McpError::invalid(
            "TLS proxy endpoints are not supported yet. Configure an HTTP proxy endpoint.",
        ));
    }
    Ok(Endpoint::Http { url, proxy })
}

pub struct Connected {
    pub session: Session,
    pub negotiation: Negotiation,
    /// The launch was approved, but the approval could not be remembered.
    pub remember_failure: Option<Failure>,
}

/// The exact target the user is asked to approve. Approving consumes it, and
/// nothing is resolved again in between.
pub struct Ticket {
    pub target: Target,
    pub changed_fields: Vec<String>,
    pub storage_failure: Option<Failure>,
}

pub enum Outcome {
    NeedsApproval(Box<Ticket>),
    Connected(Box<Connected>),
}

pub async fn connect(
    store: &dyn SecretStore,
    target: Target,
    client_version: &str,
    sink: Sink,
) -> Result<Outcome, McpError> {
    // Only starting a local process needs approval.
    let Endpoint::Stdio(launch) = &target.endpoint else {
        return open(target, client_version, sink, None).await;
    };
    let (changed_fields, storage_failure) = match trust::check(store, &target.ids.owner(), launch) {
        Ok(check) if check.approved => {
            return open(target, client_version, sink, None).await;
        }
        Ok(check) => (check.changed_fields, None),
        Err(failure) => (Vec::new(), Some(failure)),
    };
    Ok(Outcome::NeedsApproval(Box::new(Ticket {
        target,
        changed_fields,
        storage_failure,
    })))
}

/// Call only after the user approved this ticket.
pub async fn approve(
    store: &dyn SecretStore,
    ticket: Ticket,
    remember: bool,
    client_version: &str,
    sink: Sink,
) -> Result<Outcome, McpError> {
    let target = ticket.target;
    let remember_failure = match &target.endpoint {
        Endpoint::Stdio(launch) if remember => {
            trust::approve(store, &target.ids.owner(), launch).err()
        }
        _ => None,
    };
    open(target, client_version, sink, remember_failure).await
}

async fn open(
    target: Target,
    client_version: &str,
    sink: Sink,
    remember_failure: Option<Failure>,
) -> Result<Outcome, McpError> {
    let environment = match &target.endpoint {
        Endpoint::Stdio(launch) => &launch.environment,
        Endpoint::Http { .. } => &target.draft.env,
    };
    let secrets: Vec<String> = target
        .draft
        .secret_keys
        .iter()
        .filter_map(|key| secret_value(key, environment, &target.draft.headers))
        .cloned()
        .collect();
    let session = match &target.endpoint {
        Endpoint::Stdio(launch) => Session::Stdio(stdio::Session::open(
            launcher::start(launch)?,
            Sanitizer::new(&secrets),
            target.timeout,
            client_version,
            sink,
        )?),
        Endpoint::Http { url, proxy } => {
            let options = http::Options {
                url: url.clone(),
                proxy: proxy.clone(),
                headers: target.draft.headers.clone(),
                secrets,
                timeout: target.timeout,
                client_version: client_version.to_owned(),
                deprecated_sse: target.draft.transport == Transport::Sse,
                listen_for_notifications: true,
            };
            Session::Http(http::Session::open(options, sink).await?)
        }
    };
    let negotiation =
        negotiate(&session, target.draft.settings.protocol_era, client_version).await?;
    Ok(Outcome::Connected(Box::new(Connected {
        session,
        negotiation,
        remember_failure,
    })))
}
