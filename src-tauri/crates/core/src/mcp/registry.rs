//! Owns live sessions and launch approval tickets for the open account and project.
//! Ports `McpSessionOwner`, and the parts of `McpCatalogService` that need the
//! device secrets, so hydrated values stay in Rust while connecting.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use tokio::task::JoinSet;
use tokio_util::sync::CancellationToken;
use ts_rs::TS;

use super::approval::mask;
use super::connect::{self, Outcome, ServerIds, Ticket};
use super::diagnostics::{Event, NegotiatedEra};
use super::error::{Code, Kind, McpError};
use super::model::ServerDraft;
use super::monitor::Monitor;
use super::secrets;
use super::session::Session;
use super::stdio::Sink;
use super::trust::LaunchSnapshot;
use crate::failure::Failure;
use crate::secrets::SecretStore;

pub const SESSION_LIMIT: usize = 8;

/// A saved server as the webview holds it: secret values are empty placeholders.
#[derive(Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpServerRef")]
pub struct ServerRef {
    pub id: String,
    pub project_id: String,
    pub draft: ServerDraft,
}

/// What the approval dialog shows. Never environment or header values.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpApprovalSummary")]
pub struct ApprovalSummary {
    pub executable: String,
    /// The argument list as JSON text.
    pub arguments: String,
    pub directory: String,
    pub environment_keys: Vec<String>,
    pub changed_fields: Vec<String>,
    /// Approvals cannot be remembered on this device right now.
    pub storage_unavailable: bool,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(
    tag = "outcome",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export, export_to = "mcp.ts", rename = "McpConnectReply")]
pub enum ConnectReply {
    NeedsApproval {
        approval: ApprovalSummary,
    },
    Connected {
        era: NegotiatedEra,
        /// The server's advertised capabilities that carry settings, such as `tools`.
        capabilities: Vec<String>,
        remember_failure: Option<String>,
    },
}

/// The saved target with this device's secrets masked, for display.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpInspection")]
pub struct Inspection {
    pub command: Option<String>,
    pub url: Option<String>,
    pub args: Vec<String>,
    pub cwd: Option<String>,
    pub missing_secret_keys: Vec<String>,
}

/// Settings and process facts a connection needs.
pub struct Environment {
    pub default_timeout: Duration,
    pub proxy_url: Option<String>,
    pub inherited: BTreeMap<String, String>,
    pub client_version: String,
}

#[derive(Clone)]
struct Scope {
    user_id: String,
    project_id: String,
}

enum Entry {
    /// Opening. The serial tells a finished attempt whether it is still wanted.
    Busy {
        serial: u64,
        cancel: CancellationToken,
    },
    Pending {
        ticket: Box<Ticket>,
        sink: Sink,
    },
    Connected(Arc<Live>),
    Closing {
        serial: u64,
    },
}

/// A connected server: its session and what it advertised in the handshake.
struct Live {
    session: Session,
    discovery: Map<String, Value>,
}

impl Live {
    fn capabilities(&self) -> Vec<String> {
        self.discovery
            .get("capabilities")
            .and_then(Value::as_object)
            .map(|all| {
                all.iter()
                    .filter(|(_, value)| value.is_object())
                    .map(|(name, _)| name.clone())
                    .collect()
            })
            .unwrap_or_default()
    }

    fn supports(&self, capability: &str) -> bool {
        self.discovery
            .get("capabilities")
            .and_then(Value::as_object)
            .is_some_and(|all| all.get(capability).is_some_and(Value::is_object))
    }
}

#[derive(Default)]
struct State {
    scope: Option<Scope>,
    entries: HashMap<String, Entry>,
    /// What each server's connection captured. Kept until disconnect or reconnect.
    monitors: HashMap<String, Arc<Monitor>>,
    serial: u64,
}

#[derive(Default)]
pub struct Registry {
    state: Mutex<State>,
}

fn changed() -> McpError {
    McpError::new(
        Kind::Auth,
        None,
        "The account or project changed. Reconnect from the current project.",
    )
}

fn stale() -> McpError {
    McpError::new(
        Kind::Auth,
        None,
        "This MCP session is no longer active. Reconnect to continue.",
    )
}

fn busy() -> McpError {
    McpError::invalid("This server is busy or the session limit has been reached.")
}

fn storage(failure: Failure) -> McpError {
    McpError::new(
        Kind::Storage,
        Some(Code::StoreUnavailable),
        failure.message().to_owned(),
    )
}

/// Fills the draft's secret placeholders with the values kept on this device.
fn hydrate(draft: &ServerDraft, local: &BTreeMap<String, String>) -> ServerDraft {
    let mut draft = draft.clone();
    for key in &draft.secret_keys {
        let value = local.get(key).cloned().unwrap_or_default();
        let slot = match key.strip_prefix("env.") {
            Some(name) => draft.env.get_mut(name),
            None => key
                .strip_prefix("header.")
                .and_then(|name| draft.headers.get_mut(name)),
        };
        if let Some(slot) = slot {
            *slot = value;
        }
    }
    draft
}

fn summary(ticket: &Ticket, launch: &LaunchSnapshot) -> ApprovalSummary {
    let masked = |text: &str| mask(&ticket.target.draft, text);
    let args: Vec<String> = launch.args.iter().map(|a| masked(a)).collect();
    ApprovalSummary {
        executable: masked(&launch.executable),
        arguments: serde_json::json!(args).to_string(),
        directory: masked(&launch.cwd),
        environment_keys: launch.environment.keys().cloned().collect(),
        changed_fields: ticket.changed_fields.clone(),
        storage_unavailable: ticket.storage_failure.is_some(),
    }
}

async fn close_all(sessions: Vec<Arc<Live>>) -> Result<(), McpError> {
    let mut closing: JoinSet<_> = sessions
        .into_iter()
        .map(|live| async move { live.session.close().await })
        .collect();
    let mut result = Ok(());
    while let Some(closed) = closing.join_next().await {
        if let Ok(Err(failure)) = closed {
            result = Err(failure);
        }
    }
    result
}

impl Registry {
    fn state(&self) -> MutexGuard<'_, State> {
        // A panic while holding it leaves plain data; keep going and clean up.
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The signed-in user, only while `project_id` is the open project.
    fn user_of(&self, project_id: &str) -> Result<String, McpError> {
        self.state()
            .scope
            .as_ref()
            .filter(|scope| scope.project_id == project_id)
            .map(|scope| scope.user_id.clone())
            .ok_or_else(changed)
    }

    /// Ends every session, then opens the new account and project (`None`: signed out).
    pub async fn set_scope(&self, scope: Option<(String, String)>) -> Result<(), McpError> {
        let sessions = {
            let mut state = self.state();
            state.scope = scope.map(|(user_id, project_id)| Scope {
                user_id,
                project_id,
            });
            let ids: Vec<String> = state
                .entries
                .keys()
                .chain(state.monitors.keys())
                .cloned()
                .collect();
            drop_entries(&mut state, &ids)
        };
        close_all(sessions).await
    }

    /// The catalog no longer lists the other servers, so their sessions end.
    pub async fn retain(&self, project_id: &str, ids: &[String]) -> Result<(), McpError> {
        self.user_of(project_id)?;
        let keep: HashSet<&String> = ids.iter().collect();
        let sessions = {
            let mut state = self.state();
            let gone: Vec<String> = state
                .entries
                .keys()
                .chain(state.monitors.keys())
                .filter(|id| !keep.contains(id))
                .cloned()
                .collect();
            drop_entries(&mut state, &gone)
        };
        close_all(sessions).await
    }

    pub async fn disconnect(&self, server_id: &str) -> Result<(), McpError> {
        let (session, serial) = {
            let mut state = self.state();
            if !matches!(
                state.entries.get(server_id),
                Some(Entry::Busy { .. } | Entry::Closing { .. })
            ) && let Some(monitor) = state.monitors.remove(server_id)
            {
                monitor.dispose();
            }
            match state.entries.get(server_id) {
                Some(Entry::Busy { .. } | Entry::Closing { .. }) => {
                    return Err(McpError::invalid(
                        "Wait for this server operation to finish.",
                    ));
                }
                Some(Entry::Connected(live)) => {
                    let session = live.clone();
                    state.serial += 1;
                    let serial = state.serial;
                    state
                        .entries
                        .insert(server_id.to_owned(), Entry::Closing { serial });
                    (session, serial)
                }
                Some(Entry::Pending { .. }) | None => {
                    state.entries.remove(server_id);
                    return Ok(());
                }
            }
        };
        let result = session.session.close().await;
        let mut state = self.state();
        if matches!(state.entries.get(server_id), Some(Entry::Closing { serial: s }) if *s == serial)
        {
            state.entries.remove(server_id);
        }
        result
    }

    /// The capture of the server's latest connection.
    pub fn monitor(&self, server_id: &str) -> Result<Arc<Monitor>, McpError> {
        self.state()
            .monitors
            .get(server_id)
            .cloned()
            .ok_or_else(|| McpError::invalid("This diagnostic session is no longer active."))
    }

    fn live(&self, server_id: &str) -> Result<Arc<Live>, McpError> {
        match self.state().entries.get(server_id) {
            Some(Entry::Connected(live)) => Ok(live.clone()),
            _ => Err(stale()),
        }
    }

    /// Whether the connected server advertised `capability`.
    pub fn supports(&self, server_id: &str, capability: &str) -> Result<bool, McpError> {
        Ok(self.live(server_id)?.supports(capability))
    }

    /// One request on a connected server. The answer is dropped as stale when the
    /// session ended or was replaced meanwhile. Nothing is retried or replayed.
    pub async fn request(
        &self,
        server_id: &str,
        capability: &str,
        method: &str,
        params: Map<String, Value>,
    ) -> Result<Map<String, Value>, McpError> {
        let live = self.live(server_id)?;
        if !live.supports(capability) {
            return Err(McpError::new(
                Kind::Validation,
                Some(Code::MissingCapability),
                "This server does not advertise the required capability.",
            ));
        }
        let reply = live.session.request(method, params, None, None).await;
        let current = matches!(
            self.state().entries.get(server_id),
            Some(Entry::Connected(now)) if Arc::ptr_eq(now, &live)
        );
        if current { reply } else { Err(stale()) }
    }

    pub fn read_secrets(
        &self,
        store: &dyn SecretStore,
        project_id: &str,
        server_id: &str,
    ) -> Result<BTreeMap<String, String>, McpError> {
        let user_id = self.user_of(project_id)?;
        secrets::read(store, &user_id, server_id).map_err(storage)
    }

    /// An empty map clears the entry.
    pub fn write_secrets(
        &self,
        store: &dyn SecretStore,
        project_id: &str,
        server_id: &str,
        values: &BTreeMap<String, String>,
    ) -> Result<(), McpError> {
        let user_id = self.user_of(project_id)?;
        secrets::write(store, &user_id, server_id, values).map_err(storage)
    }

    pub fn inspect(
        &self,
        store: &dyn SecretStore,
        server: &ServerRef,
    ) -> Result<Inspection, McpError> {
        let local = if server.draft.secret_keys.is_empty() {
            BTreeMap::new()
        } else {
            self.read_secrets(store, &server.project_id, &server.id)?
        };
        let draft = hydrate(&server.draft, &local);
        Ok(Inspection {
            command: draft.command.as_deref().map(|t| mask(&draft, t)),
            url: draft.url.as_deref().map(|t| mask(&draft, t)),
            args: draft.args.iter().map(|t| mask(&draft, t)).collect(),
            cwd: draft.cwd.as_deref().map(|t| mask(&draft, t)),
            missing_secret_keys: draft
                .secret_keys
                .iter()
                .filter(|key| local.get(*key).is_none_or(String::is_empty))
                .cloned()
                .collect(),
        })
    }

    /// Claims the server's slot for one opening attempt.
    fn claim(&self, state: &mut State, server_id: &str) -> (u64, CancellationToken) {
        state.serial += 1;
        let cancel = CancellationToken::new();
        state.entries.insert(
            server_id.to_owned(),
            Entry::Busy {
                serial: state.serial,
                cancel: cancel.clone(),
            },
        );
        (state.serial, cancel)
    }

    pub async fn connect(
        &self,
        store: &dyn SecretStore,
        server: ServerRef,
        environment: Environment,
        sink: Sink,
    ) -> Result<ConnectReply, McpError> {
        let user_id = self.user_of(&server.project_id)?;
        let (serial, cancel, sink) = {
            let mut state = self.state();
            match state.entries.get(&server.id) {
                Some(Entry::Pending { .. }) => {}
                Some(_) => return Err(busy()),
                None if state.entries.len() >= SESSION_LIMIT => return Err(busy()),
                None => {}
            }
            // A new attempt starts a new capture; the old one is gone.
            let monitor = monitor_for(&sink);
            let wrapped = capture(&sink, &monitor);
            if let Some(old) = state.monitors.insert(server.id.clone(), monitor) {
                old.dispose();
            }
            let (serial, cancel) = self.claim(&mut state, &server.id);
            (serial, cancel, wrapped)
        };
        let ids = ServerIds {
            user_id,
            project_id: server.project_id.clone(),
            server_id: server.id.clone(),
        };
        let attempt = async {
            let local = if server.draft.secret_keys.is_empty() {
                BTreeMap::new()
            } else {
                secrets::read(store, &ids.user_id, &ids.server_id).map_err(storage)?
            };
            let target = connect::resolve(
                ids.clone(),
                &hydrate(&server.draft, &local),
                environment.default_timeout,
                environment.proxy_url.as_deref(),
                &environment.inherited,
            )
            .await?;
            connect::connect(store, target, &environment.client_version, sink.clone()).await
        };
        // Dropping the attempt closes whatever it had already started.
        let result = tokio::select! {
            () = cancel.cancelled() => Err(changed()),
            result = attempt => result,
        };
        self.finish(&server.id, serial, result, sink).await
    }

    /// Call only after the user approved the summary `connect` returned.
    pub async fn approve(
        &self,
        store: &dyn SecretStore,
        server_id: &str,
        remember: bool,
        client_version: &str,
    ) -> Result<ConnectReply, McpError> {
        let (ticket, sink, serial, cancel) = {
            let mut state = self.state();
            if !matches!(state.entries.get(server_id), Some(Entry::Pending { .. })) {
                return Err(McpError::invalid("Request a fresh launch approval."));
            }
            let Some(Entry::Pending { ticket, sink }) = state.entries.remove(server_id) else {
                return Err(McpError::invalid("Request a fresh launch approval."));
            };
            let (serial, cancel) = self.claim(&mut state, server_id);
            (ticket, sink, serial, cancel)
        };
        let result = tokio::select! {
            () = cancel.cancelled() => Err(changed()),
            result = connect::approve(store, *ticket, remember, client_version, sink.clone()) => result,
        };
        self.finish(server_id, serial, result, sink).await
    }

    /// Stores the outcome, unless the attempt was revoked while it ran.
    async fn finish(
        &self,
        server_id: &str,
        serial: u64,
        result: Result<Outcome, McpError>,
        sink: Sink,
    ) -> Result<ConnectReply, McpError> {
        let stale_result = {
            let mut state = self.state();
            let current = matches!(state.entries.get(server_id), Some(Entry::Busy { serial: s, .. }) if *s == serial);
            if !current {
                result
            } else {
                state.entries.remove(server_id);
                return match result? {
                    Outcome::Connected(connected) => {
                        let live = Live {
                            session: connected.session,
                            discovery: connected.negotiation.discovery,
                        };
                        let reply = ConnectReply::Connected {
                            era: connected.negotiation.era,
                            capabilities: live.capabilities(),
                            remember_failure: connected
                                .remember_failure
                                .map(|f| f.message().to_owned()),
                        };
                        state
                            .entries
                            .insert(server_id.to_owned(), Entry::Connected(Arc::new(live)));
                        Ok(reply)
                    }
                    Outcome::NeedsApproval(ticket) => {
                        let approval = match &ticket.target.endpoint {
                            connect::Endpoint::Stdio(launch) => summary(&ticket, launch),
                            connect::Endpoint::Http { .. } => {
                                return Err(McpError::unexpected(
                                    "Only local servers need approval.",
                                ));
                            }
                        };
                        state
                            .entries
                            .insert(server_id.to_owned(), Entry::Pending { ticket, sink });
                        Ok(ConnectReply::NeedsApproval { approval })
                    }
                };
            }
        };
        if let Ok(Outcome::Connected(connected)) = stale_result {
            connected.session.close().await?;
        }
        Err(changed())
    }
}

/// A monitor that tells the webview, through `sink`, when it has something new.
fn monitor_for(sink: &Sink) -> Arc<Monitor> {
    let sink = sink.clone();
    Monitor::new(Arc::new(move || sink(Event::Monitor)))
}

/// Frames, network exchanges and console lines go to the monitor; status goes on.
fn capture(sink: &Sink, monitor: &Arc<Monitor>) -> Sink {
    let sink = sink.clone();
    let monitor = monitor.clone();
    Arc::new(move |event| match event {
        Event::Status(_) => sink(event),
        other => monitor.add(other),
    })
}

/// Removes entries, cancels openings and hands back the sessions to close.
fn drop_entries(state: &mut State, ids: &[String]) -> Vec<Arc<Live>> {
    for id in ids {
        if let Some(monitor) = state.monitors.remove(id) {
            monitor.dispose();
        }
    }
    ids.iter()
        .filter_map(|id| match state.entries.remove(id) {
            Some(Entry::Connected(live)) => Some(live),
            Some(Entry::Busy { cancel, .. }) => {
                cancel.cancel();
                None
            }
            _ => None,
        })
        .collect()
}
