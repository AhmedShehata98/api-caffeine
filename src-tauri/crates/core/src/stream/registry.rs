//! What is open for the signed-in account and project.

use std::collections::{BTreeMap, HashMap};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, Weak};
use std::time::Duration;

use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;

use super::log::Log;
use super::model::{
    StreamField, StreamKind, StreamMapping, StreamPayload, StreamProblem, StreamProblemReason,
    StreamRows, StreamTarget, StreamVariables,
};
use super::practice::{self, Practice};
use super::prepare::{prepare, prepare_message, prepare_websocket};
use super::problem::problem;
pub use super::session::{Events, Timing};
use super::session::{Session, Start, lock};
use super::ws_client::{Command, Outgoing, Ping, Socket, WebSocketRun, send_command};
use super::{MAX_LIVE, MAX_LOGS, MAX_MESSAGE_BYTES};
use crate::failure::Failure;
use crate::http::NetworkSettings;
use crate::item_secrets::Kind;
use crate::request::HttpRequestDraft;
use crate::secrets::SecretStore;

/// Rows one call may return.
const PAGE_LIMIT: usize = 1_000;

const CONNECTION: Kind = Kind {
    prefix: "stream-secrets",
    unknown: "Unknown connection.",
    unavailable: "Could not access the connection's secrets on this device.",
};

struct Scope {
    user_id: String,
    project_id: String,
}

/// A connection's session, live or ended. Its log stays until it is dropped here.
struct Entry {
    number: u64,
    log: Arc<Mutex<Log>>,
    cancel: CancellationToken,
    done: Arc<AtomicBool>,
    /// Set while a WebSocket is open.
    socket: Socket,
}

impl Entry {
    fn live(&self) -> bool {
        !self.done.load(Ordering::SeqCst)
    }
}

impl Drop for Entry {
    fn drop(&mut self) {
        self.cancel.cancel();
    }
}

#[derive(Default)]
struct State {
    scope: Option<Scope>,
    /// By connection id.
    sessions: HashMap<String, Entry>,
    last_number: u64,
    /// Held by the practice sessions; the server stops with the last one.
    practice: Weak<Practice>,
}

#[derive(Default)]
pub struct Registry {
    state: Mutex<State>,
    timing: Timing,
}

fn found(request: &HttpRequestDraft) -> Result<(), StreamProblem> {
    if request.url.trim().starts_with(practice::SCHEME) {
        return Err(problem(
            StreamProblemReason::InvalidAddress,
            "There is no such practice example.",
        ));
    }
    Ok(())
}

fn not_connected() -> Failure {
    Failure::Validation("Not connected.".to_owned())
}

fn gone() -> Failure {
    Failure::Validation("These messages are no longer available. Connect again.".to_owned())
}

impl Registry {
    fn state(&self) -> MutexGuard<'_, State> {
        // A panic while holding it leaves plain data; keep going.
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Shorter waits, for tests.
    pub fn with_timing(timing: Timing) -> Registry {
        Registry {
            timing,
            ..Registry::default()
        }
    }

    /// Ends every session and drops every log, then opens the new account and project
    /// (`None`: signed out or no project).
    pub fn set_scope(&self, scope: Option<(String, String)>) {
        let mut state = self.state();
        state.sessions.clear();
        state.scope = scope.map(|(user_id, project_id)| Scope {
            user_id,
            project_id,
        });
    }

    /// Starts a session and returns its number; the events tell what became of it.
    /// Fails only when nothing was tried. Must run inside a Tokio runtime.
    pub fn connect(
        &self,
        store: &dyn SecretStore,
        target: StreamTarget,
        variables: &StreamVariables,
        mut settings: NetworkSettings,
        events: Events,
    ) -> Result<u64, Failure> {
        let user_id = self.user_of(&target.project_id)?;
        let device = if target.secret_keys.is_empty() {
            BTreeMap::new()
        } else {
            CONNECTION.read(store, &user_id, &target.id)?
        };
        let server;
        let (prepared, reconnect, socket_run) = match &target.kind {
            StreamKind::Sse { request, reconnect } => {
                let mut request = request.clone();
                server = self.aim_at_practice(&mut request, &mut settings)?;
                let prepared = found(&request)
                    .and_then(|()| prepare(&request, &target.secret_keys, &device, variables));
                (prepared, *reconnect, None)
            }
            StreamKind::WebSocket {
                request,
                reconnect,
                subprotocols,
                on_connect,
                ping,
                max_message_bytes,
            } => {
                let mut request = request.clone();
                server = self.aim_at_practice(&mut request, &mut settings)?;
                let mut prepared = found(&request).and_then(|()| {
                    prepare_websocket(&request, &target.secret_keys, &device, variables)
                });
                let mut run = WebSocketRun {
                    subprotocols: subprotocols.clone(),
                    reconnect: *reconnect,
                    socket: Socket::default(),
                    on_connect: Vec::new(),
                    ping: None,
                    max_message_bytes: max_message_bytes
                        .map_or(MAX_MESSAGE_BYTES, |m| (m as usize).min(MAX_MESSAGE_BYTES))
                        .max(1),
                };
                // Every message is checked before anything is opened.
                let ping_message = ping
                    .as_ref()
                    .and_then(|p| p.message.clone())
                    .filter(|text| !text.is_empty())
                    .map(|text| StreamPayload::Text { text });
                for (payload, is_ping) in on_connect
                    .iter()
                    .map(|p| (p, false))
                    .chain(ping_message.iter().map(|p| (p, true)))
                {
                    match prepare_message(payload, variables) {
                        Ok((message, secrets)) => {
                            if let Ok(prepared) = &mut prepared {
                                prepared.secrets.extend(secrets);
                            }
                            if !is_ping {
                                run.on_connect.push(message);
                            } else if let Outgoing::Text(text) = message {
                                run.ping = Some(Ping {
                                    every: Duration::ZERO,
                                    message: Some(text),
                                });
                            }
                        }
                        Err(problem) => prepared = prepared.and(Err(problem)),
                    }
                }
                if let Some(ping) = ping {
                    let every = Duration::from_millis(u64::from(ping.every_ms.max(10)));
                    let message = run.ping.take().and_then(|p| p.message);
                    run.ping = Some(Ping { every, message });
                }
                (prepared, *reconnect, Some(run))
            }
        };

        let mut state = self.state();
        let others = |id: &String| *id != target.id;
        if state
            .sessions
            .iter()
            .filter(|(id, entry)| others(id) && entry.live())
            .count()
            >= MAX_LIVE
        {
            return Err(Failure::Validation(format!(
                "{MAX_LIVE} connections are already open. Disconnect one first."
            )));
        }
        state.sessions.remove(&target.id);
        if state.sessions.len() >= MAX_LOGS {
            let oldest = state
                .sessions
                .iter()
                .filter(|(_, entry)| !entry.live())
                .min_by_key(|(_, entry)| entry.number)
                .map(|(id, _)| id.clone());
            if let Some(id) = oldest {
                state.sessions.remove(&id);
            }
        }
        state.last_number += 1;
        let number = state.last_number;
        let entry = Entry {
            number,
            log: Arc::new(Mutex::new(Log::new(target.mapping, socket_run.is_none()))),
            cancel: CancellationToken::new(),
            done: Arc::new(AtomicBool::new(false)),
            socket: Socket::default(),
        };
        let session = Session::new(Start {
            number,
            log: Arc::clone(&entry.log),
            cancel: entry.cancel.clone(),
            done: Arc::clone(&entry.done),
            events,
            timing: self.timing,
        });
        match socket_run {
            None => {
                tokio::spawn(async move {
                    session.run(prepared, settings, reconnect).await;
                    drop(server);
                });
            }
            Some(mut run) => {
                run.socket = Arc::clone(&entry.socket);
                tokio::spawn(async move {
                    session.run_websocket(prepared, settings, run).await;
                    drop(server);
                });
            }
        }
        state.sessions.insert(target.id, entry);
        Ok(number)
    }

    /// Fills in where the practice server listens, when the address names one of its
    /// examples. An unknown name is left as it is, for `found` to refuse.
    fn aim_at_practice(
        &self,
        request: &mut HttpRequestDraft,
        settings: &mut NetworkSettings,
    ) -> Result<Option<Arc<Practice>>, Failure> {
        let Some(example) = request.url.trim().strip_prefix(practice::SCHEME) else {
            return Ok(None);
        };
        let server = self.practice()?;
        if let Some(url) = server.url(example) {
            request.url = url;
        }
        // The one address that never goes through a proxy: it is on this computer.
        settings.proxy_url = None;
        Ok(Some(server))
    }

    /// The running practice server, or a new one.
    fn practice(&self) -> Result<Arc<Practice>, Failure> {
        let mut state = self.state();
        if let Some(server) = state.practice.upgrade() {
            return Ok(server);
        }
        let server = Practice::start()?;
        state.practice = Arc::downgrade(&server);
        Ok(server)
    }

    /// Ends the session, an open WebSocket with a normal close. Its messages stay.
    pub fn disconnect(&self, connection_id: &str) {
        if let Some(entry) = self.state().sessions.get(connection_id) {
            let (done, _) = oneshot::channel();
            let close = Command::Close {
                code: Some(1000),
                reason: String::new(),
                done,
            };
            if !send_command(&entry.socket, close) {
                entry.cancel.cancel();
            }
        }
    }

    /// Hands `command` to the open WebSocket of this session.
    fn command(&self, connection_id: &str, session: u64, command: Command) -> Result<(), Failure> {
        let state = self.state();
        let entry = state
            .sessions
            .get(connection_id)
            .filter(|entry| entry.number == session);
        match entry {
            Some(entry) if send_command(&entry.socket, command) => Ok(()),
            _ => Err(not_connected()),
        }
    }

    pub async fn send(
        &self,
        connection_id: &str,
        session: u64,
        payload: StreamPayload,
        variables: &StreamVariables,
    ) -> Result<(), Failure> {
        let (message, secrets) = prepare_message(&payload, variables)
            .map_err(|problem| Failure::Validation(problem.message))?;
        let (done, answer) = oneshot::channel();
        let send = Command::Send {
            message,
            secrets,
            done,
        };
        self.command(connection_id, session, send)?;
        answer.await.unwrap_or_else(|_| Err(not_connected()))
    }

    /// Closes the WebSocket with this code; the status tells how the server answered.
    pub async fn close(
        &self,
        connection_id: &str,
        session: u64,
        code: Option<u16>,
        reason: String,
    ) -> Result<(), Failure> {
        let (done, answer) = oneshot::channel();
        let close = Command::Close { code, reason, done };
        self.command(connection_id, session, close)?;
        answer.await.unwrap_or_else(|_| Err(not_connected()))
    }

    /// Cuts the WebSocket without a close frame.
    pub fn drop_socket(&self, connection_id: &str, session: u64) -> Result<(), Failure> {
        self.command(connection_id, session, Command::Drop)
    }

    /// Ends the session and drops its messages.
    pub fn forget(&self, connection_id: &str) {
        self.state().sessions.remove(connection_id);
    }

    fn log_of(&self, connection_id: &str, session: u64) -> Result<Arc<Mutex<Log>>, Failure> {
        self.state()
            .sessions
            .get(connection_id)
            .filter(|entry| entry.number == session)
            .map(|entry| Arc::clone(&entry.log))
            .ok_or_else(gone)
    }

    pub fn rows(
        &self,
        connection_id: &str,
        session: u64,
        after: u64,
        limit: usize,
    ) -> Result<StreamRows, Failure> {
        let log = self.log_of(connection_id, session)?;
        let rows = lock(&log).rows(after, limit.min(PAGE_LIMIT));
        Ok(rows)
    }

    /// One message, `raw` as it came or `pretty`.
    pub fn message(
        &self,
        connection_id: &str,
        session: u64,
        sequence: u64,
        view: &str,
    ) -> Result<String, Failure> {
        let log = self.log_of(connection_id, session)?;
        let text = match view {
            "raw" => lock(&log).raw(sequence),
            "pretty" => lock(&log).pretty(sequence),
            _ => return Err(Failure::Validation("Unknown message view.".to_owned())),
        };
        text.ok_or_else(|| Failure::Validation("This message was dropped.".to_owned()))
    }

    pub fn search(
        &self,
        connection_id: &str,
        session: u64,
        text: &str,
    ) -> Result<Vec<u64>, Failure> {
        let log = self.log_of(connection_id, session)?;
        let found = lock(&log).search(text);
        Ok(found)
    }

    /// Uses other field paths for the messages already kept and those to come.
    pub fn set_mapping(
        &self,
        connection_id: &str,
        session: u64,
        mapping: StreamMapping,
    ) -> Result<(), Failure> {
        let log = self.log_of(connection_id, session)?;
        lock(&log).set_mapping(mapping);
        Ok(())
    }

    pub fn suggest_fields(
        &self,
        connection_id: &str,
        session: u64,
    ) -> Result<Vec<StreamField>, Failure> {
        let log = self.log_of(connection_id, session)?;
        let fields = lock(&log).fields();
        Ok(fields)
    }

    /// The signed-in user, only while `project_id` is the open project.
    fn user_of(&self, project_id: &str) -> Result<String, Failure> {
        self.state()
            .scope
            .as_ref()
            .filter(|scope| scope.project_id == project_id)
            .map(|scope| scope.user_id.clone())
            .ok_or_else(|| {
                Failure::Validation("The account or project changed. Try again.".to_owned())
            })
    }

    /// Only the setup sheet reads values back.
    pub fn read_secrets(
        &self,
        store: &dyn SecretStore,
        project_id: &str,
        connection_id: &str,
    ) -> Result<BTreeMap<String, String>, Failure> {
        CONNECTION.read(store, &self.user_of(project_id)?, connection_id)
    }

    pub fn write_secrets(
        &self,
        store: &dyn SecretStore,
        project_id: &str,
        connection_id: &str,
        values: &BTreeMap<String, String>,
    ) -> Result<(), Failure> {
        CONNECTION.write(store, &self.user_of(project_id)?, connection_id, values)
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;

    #[derive(Default)]
    struct Memory(Mutex<HashMap<String, String>>);

    impl SecretStore for Memory {
        fn get(&self, key: &str) -> Result<Option<String>, Failure> {
            Ok(self.0.lock().unwrap().get(key).cloned())
        }
        fn set(&self, key: &str, value: &str) -> Result<(), Failure> {
            self.0.lock().unwrap().insert(key.into(), value.into());
            Ok(())
        }
        fn remove(&self, key: &str) -> Result<(), Failure> {
            self.0.lock().unwrap().remove(key);
            Ok(())
        }
    }

    fn values() -> BTreeMap<String, String> {
        BTreeMap::from([("auth.token".to_owned(), "abc".to_owned())])
    }

    #[test]
    fn secrets_are_kept_under_the_user_of_the_open_project() {
        let registry = Registry::default();
        let store = Memory::default();
        assert!(
            registry
                .write_secrets(&store, "p1", "c1", &values())
                .is_err()
        );

        registry.set_scope(Some(("u1".into(), "p1".into())));
        registry
            .write_secrets(&store, "p1", "c1", &values())
            .unwrap();
        assert!(store.0.lock().unwrap().contains_key("stream-secrets:u1:c1"));
        assert_eq!(registry.read_secrets(&store, "p1", "c1").unwrap(), values());
        assert!(registry.read_secrets(&store, "p2", "c1").is_err());

        registry
            .write_secrets(&store, "p1", "c1", &BTreeMap::new())
            .unwrap();
        assert!(store.0.lock().unwrap().is_empty());
    }

    #[test]
    fn an_id_that_could_reach_another_key_is_refused() {
        let registry = Registry::default();
        registry.set_scope(Some(("u1".into(), "p1".into())));
        let failure = registry
            .read_secrets(&Memory::default(), "p1", "x:u2:c1")
            .unwrap_err();
        assert_eq!(failure.message(), "Unknown connection.");
    }
}
