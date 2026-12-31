//! What is open for the signed-in account and project.

use std::collections::{BTreeMap, HashMap};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, Weak};
use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use tokio::sync::Notify;
use tokio::sync::{mpsc, oneshot};
use tokio_util::sync::CancellationToken;

use super::chats::{ChatPlace, ChatStore};
use super::checks::MAX_CHECKS;
use super::llm::types::{LlmApi, LlmModelList, LlmOptions, LlmTurn};
use super::llm::{self, Image, Turn, models};
use super::log::{Framing, Log};
use super::model::{
    StreamCallAnswer, StreamCheck, StreamCheckResult, StreamDataChannel, StreamFault, StreamField,
    StreamIceServer, StreamKind, StreamMapping, StreamParticipant, StreamPayload, StreamPing,
    StreamProblem, StreamProblemReason, StreamRows, StreamSignaling, StreamSocketIo, StreamTarget,
    StreamVariables,
};
use super::peer::{Paths, PeerCommand, PeerPlan, Signaling, call_answer, delete_resource};
use super::practice::{self, Practice};
use super::prepare::{
    Prepared, filled, prepare, prepare_ice_servers, prepare_llm, prepare_message,
    prepare_signaling, prepare_websocket, secret_variables,
};
use super::problem::problem;
pub use super::session::{Events, Timing};
use super::session::{Session, Start, lock};
use super::socketio::SocketIoRun;
use super::ws_client::{Command, Outgoing, Ping, Socket, WebSocketRun, send_command};
use super::{MAX_LIVE, MAX_LOGS, MAX_MESSAGE_BYTES};
use crate::failure::Failure;
use crate::http::NetworkSettings;
use crate::item_secrets::Kind;
use crate::request::{HttpMethod, HttpRequestDraft};
use crate::secrets::SecretStore;
use crate::variables::VariableResolver;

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

/// Users one connection may test side by side.
const MAX_PARTICIPANTS: usize = 4;
/// How long an acknowledgement is waited for, when the connection says nothing.
const ACK_TIMEOUT_MS: u32 = 5_000;
/// The least a model server is waited for.
const MODEL_WAIT: Duration = Duration::from_secs(120);
/// Data channels one WebRTC connection may make.
const MAX_CHANNELS: usize = 8;

/// What a WebSocket is opened with, kept so that one participant can connect again.
struct Plan {
    prepared: Result<Prepared, StreamProblem>,
    settings: NetworkSettings,
    run: WebSocketRun,
    /// The practice server, while any socket still uses it.
    practice: Option<Weak<Practice>>,
}

/// One socket of a session; an event stream has one too.
struct Member {
    /// Set while a WebSocket is open.
    socket: Socket,
    running: Arc<AtomicBool>,
    cancel: CancellationToken,
    /// `None` for an event stream.
    plan: Option<Plan>,
    /// Cuts an event stream.
    dropped: Arc<Notify>,
    participant: StreamParticipant,
}

impl Member {
    fn running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }
}

/// A connection's session, live or ended. Its log stays until it is dropped here.
struct Entry {
    number: u64,
    log: Arc<Mutex<Log>>,
    cancel: CancellationToken,
    events: Events,
    /// One for each participant, in their order.
    members: Vec<Member>,
    /// The practice server this connection talks to.
    practice: Option<Weak<Practice>>,
    /// A WebRTC session, which its one member runs.
    peer: Option<mpsc::UnboundedSender<PeerCommand>>,
}

/// A file name for the export, from the connection's name.
pub fn export_name(connection: &str) -> String {
    let safe: String = connection
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || " -_.".contains(c) {
                c
            } else {
                '-'
            }
        })
        .take(60)
        .collect();
    let safe = safe.trim_matches([' ', '.', '-']);
    let safe = if safe.is_empty() { "session" } else { safe };
    format!("{safe}.jsonl")
}

impl Entry {
    fn live(&self) -> bool {
        self.members.iter().any(Member::running)
    }

    /// Where a session for the member at `index` records and reports.
    fn start(&self, index: usize, timing: Timing) -> Session {
        let member = &self.members[index];
        Session::new(Start {
            number: self.number,
            log: Arc::clone(&self.log),
            cancel: member.cancel.clone(),
            participant: u8::try_from(index).unwrap_or(u8::MAX),
            running: Arc::clone(&member.running),
            events: Arc::clone(&self.events),
            timing,
            dropped: Arc::clone(&member.dropped),
        })
    }

    /// Opens the WebSocket of the member at `index`.
    fn open(&self, index: usize, timing: Timing, server: Option<Arc<Practice>>) {
        let member = &self.members[index];
        let Some(plan) = &member.plan else { return };
        let mut run = plan.run.clone();
        run.socket = Arc::clone(&member.socket);
        let session = self.start(index, timing);
        let (prepared, settings) = (plan.prepared.clone(), plan.settings.clone());
        member.running.store(true, Ordering::SeqCst);
        tokio::spawn(async move {
            match run.socketio.take() {
                Some(options) => {
                    session.run_socketio(prepared, settings, run, options).await;
                }
                None => session.run_websocket(prepared, settings, run).await,
            }
            drop(server);
        });
    }
}

/// The variables as one participant sees them. A value may name a variable of the
/// environment, such as `{{saraToken}}`.
fn seen_by(variables: &StreamVariables, participant: &StreamParticipant) -> StreamVariables {
    let mut seen = variables.clone();
    let resolver = VariableResolver::new(&variables.values);
    for (name, value) in &participant.variables {
        let resolved = resolver.resolve(value);
        let of_secret =
            |used: &String| variables.secret_names.contains(used) && value.contains(used.as_str());
        let secret =
            participant.secret_names.contains(name) || variables.secret_names.iter().any(of_secret);
        seen.secret_names.retain(|n| n != name);
        seen.missing_secrets.remove(name);
        seen.values.remove(name);
        let missing = secret && value.is_empty()
            || resolved
                .unresolved
                .iter()
                .any(|used| variables.missing_secrets.contains(used));
        if missing {
            seen.missing_secrets.insert(name.clone());
            continue;
        }
        // Left undefined, so that connecting says which name has no value.
        if !resolved.unresolved.is_empty() {
            continue;
        }
        seen.values.insert(name.clone(), resolved.text);
        if secret {
            seen.secret_names.push(name.clone());
        }
    }
    seen
}

/// Every message of a socket is checked before anything is opened.
fn socket_run(
    run: &mut WebSocketRun,
    prepared: &mut Result<Prepared, StreamProblem>,
    on_connect: &[StreamPayload],
    ping: Option<&StreamPing>,
    variables: &StreamVariables,
) {
    let ping_message = ping
        .and_then(|p| p.message.clone())
        .filter(|text| !text.is_empty())
        .map(|text| StreamPayload::Text { text });
    let mut text_of_ping = None;
    for (payload, is_ping) in on_connect
        .iter()
        .map(|p| (p, false))
        .chain(ping_message.iter().map(|p| (p, true)))
    {
        match prepare_message(payload, variables) {
            Ok((message, secrets)) => {
                if let Ok(prepared) = prepared {
                    prepared.secrets.extend(secrets);
                }
                if !is_ping {
                    run.on_connect.push(message);
                } else if let Outgoing::Text(text) = message {
                    text_of_ping = Some(text);
                }
            }
            Err(problem) => {
                if prepared.is_ok() {
                    *prepared = Err(problem);
                }
            }
        }
    }
    run.ping = ping.map(|ping| Ping {
        every: Duration::from_millis(u64::from(ping.every_ms.max(10))),
        message: text_of_ping,
    });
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
    /// Where chats with models are kept.
    chats: Option<Arc<ChatStore>>,
}

/// The practice room shows each member by this name. The address is already filled in.
fn name_stream(request: &mut HttpRequestDraft, connection_id: &str) {
    if let Ok(mut url) = url::Url::parse(&request.url) {
        url.query_pairs_mut()
            .append_pair(practice::STREAM_PARAM, connection_id);
        request.url = url.into();
    }
}

fn name_member(request: &mut HttpRequestDraft, name: &str) {
    if name.is_empty() {
        return;
    }
    if let Ok(mut url) = url::Url::parse(&request.url) {
        url.query_pairs_mut().append_pair("name", name);
        request.url = url.into();
    }
}

/// The options with their variables filled in, and the defaults.
fn socketio_run(
    options: &StreamSocketIo,
    variables: &StreamVariables,
) -> Result<SocketIoRun, StreamProblem> {
    let chosen = |text: &str, usual: &str| {
        let text = filled(text.trim(), variables)?;
        Ok::<_, StreamProblem>(match text.as_str() {
            "" => usual.to_owned(),
            given if given.starts_with('/') => given.to_owned(),
            given => format!("/{given}"),
        })
    };
    let auth = filled(options.auth.trim(), variables)?;
    let auth = match auth.as_str() {
        "" => None,
        json => Some(
            serde_json::from_str::<serde_json::Value>(json)
                .ok()
                .filter(serde_json::Value::is_object)
                .ok_or_else(|| {
                    problem(
                        StreamProblemReason::InvalidMessage,
                        "The auth payload is not a JSON object.",
                    )
                })?,
        ),
    };
    let secrets = auth
        .as_ref()
        .and_then(serde_json::Value::as_object)
        .into_iter()
        .flatten()
        .filter(|(name, _)| credential(name))
        .filter_map(|(_, value)| value.as_str().map(str::to_owned))
        .collect();
    let ack_timeout_ms = match options.ack_timeout_ms {
        0 => ACK_TIMEOUT_MS,
        given => given.max(10),
    };
    Ok(SocketIoRun {
        namespace: chosen(&options.namespace, "/")?,
        path: chosen(&options.path, "/socket.io/")?,
        transport: options.transport,
        auth,
        ack_timeout: Duration::from_millis(u64::from(ack_timeout_ms)),
        secrets,
        recovery: Default::default(),
    })
}

/// What a WebRTC session is started with. A problem with a value is reported by the
/// session; only too many channels are refused here.
fn peer_plan(
    signaling: &StreamSignaling,
    ice_servers: &[StreamIceServer],
    relay_only: bool,
    channels: &[StreamDataChannel],
    secret_keys: &[String],
    device: &BTreeMap<String, String>,
    variables: &StreamVariables,
) -> Result<Result<PeerPlan, StreamProblem>, Failure> {
    if channels.len() > MAX_CHANNELS {
        return Err(Failure::Validation(format!(
            "A connection can have {MAX_CHANNELS} channels."
        )));
    }
    let plan = || {
        let (ice_servers, mut secrets) = prepare_ice_servers(ice_servers, device, variables)?;
        let mut posted = |request: &HttpRequestDraft| {
            let prepared = prepare_signaling(request, secret_keys, device, variables)?;
            secrets.extend(prepared.secrets.iter().cloned());
            Ok::<_, StreamProblem>(prepared.request)
        };
        let signaling = match signaling {
            StreamSignaling::Practice => Signaling::Practice,
            StreamSignaling::Manual { offers } => Signaling::Manual { offers: *offers },
            StreamSignaling::Http { request, json } => Signaling::Http {
                request: posted(request)?,
                json: *json,
            },
            StreamSignaling::Whip { request } | StreamSignaling::Whep { request } => {
                Signaling::Media {
                    request: posted(request)?,
                }
            }
            StreamSignaling::WebSocket {
                request,
                offer_path,
                answer_path,
                candidate_path,
            } => {
                let prepared = prepare_websocket(request, secret_keys, device, variables)?;
                secrets.extend(prepared.secrets.iter().cloned());
                Signaling::WebSocket {
                    request: prepared.request,
                    paths: Paths::new(offer_path, answer_path, candidate_path),
                }
            }
        };
        Ok(PeerPlan {
            signaling,
            ice_servers,
            relay_only,
            channels: channels.to_vec(),
            secrets,
        })
    };
    Ok(plan())
}

/// A field that holds a credential, by its name.
fn credential(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    [
        "token", "secret", "password", "apikey", "api_key", "api-key",
    ]
    .iter()
    .any(|part| name.contains(part))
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

/// The body to send, and the same with the images left out, for the log.
fn bodies(
    chats: &ChatStore,
    place: &ChatPlace,
    options: &LlmOptions,
    chat_id: &str,
    messages: &[LlmTurn],
) -> Result<(String, String), Failure> {
    let mut sent = Vec::new();
    let mut shown = Vec::new();
    for message in messages {
        let turn = |images| Turn {
            role: message.role,
            text: message.text.clone(),
            images,
        };
        let mut full = Vec::new();
        let mut short = Vec::new();
        for image in &message.images {
            let bytes = chats.image(place, chat_id, image)?;
            short.push(Image {
                media_type: image.media_type.clone(),
                base64: format!("<{} KB>", bytes.len().div_ceil(1024)),
            });
            full.push(Image {
                media_type: image.media_type.clone(),
                base64: STANDARD.encode(bytes),
            });
        }
        sent.push(turn(full));
        shown.push(turn(short));
    }
    let body = llm::build(options, &sent)?.to_string();
    let limit_mb: usize = if options.api == LlmApi::Gemini {
        20
    } else {
        32
    };
    if body.len() > limit_mb * 1024 * 1024 {
        return Err(Failure::ResourceLimit(format!(
            "This chat is larger than the {limit_mb} MB the API takes. Start a new chat."
        )));
    }
    Ok((body, llm::build(options, &shown)?.to_string()))
}

fn not_a_call() -> Failure {
    Failure::Validation("This connection cannot make a call.".to_owned())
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

    /// Keeps chats in `chats`.
    pub fn keeping_chats(mut self, chats: ChatStore) -> Registry {
        self.chats = Some(Arc::new(chats));
        self
    }

    /// The chats of one connection, if it belongs to the open project.
    pub fn chats(
        &self,
        project_id: &str,
        connection_id: &str,
    ) -> Result<(Arc<ChatStore>, ChatPlace), Failure> {
        let place = ChatPlace {
            user_id: self.user_of(project_id)?,
            project_id: project_id.to_owned(),
            connection_id: connection_id.to_owned(),
        };
        let chats = self
            .chats
            .clone()
            .ok_or_else(|| Failure::Storage("Chats cannot be kept on this device.".to_owned()))?;
        Ok((chats, place))
    }

    /// Deletes every chat of the signed-in account.
    pub fn clear_chats(&self, project_id: &str) -> Result<(), Failure> {
        let user_id = self.user_of(project_id)?;
        self.chats.as_ref().map_or(Ok(()), |c| c.clear(&user_id))
    }

    /// The models the server of a chat connection offers.
    pub async fn llm_models(
        &self,
        store: &dyn SecretStore,
        target: StreamTarget,
        variables: &StreamVariables,
        mut settings: NetworkSettings,
    ) -> Result<LlmModelList, Failure> {
        let StreamKind::Llm {
            request, options, ..
        } = &target.kind
        else {
            return Err(Failure::Validation(
                "This connection has no models.".to_owned(),
            ));
        };
        let device = self.device_of(store, &target)?;
        let mut request = request.clone();
        let server = self.aim_at_practice(&mut request, &mut settings)?;
        let prepared = found(&request).and_then(|()| {
            prepare_llm(
                &request,
                HttpMethod::Get,
                options.api,
                &target.secret_keys,
                &device,
                variables,
            )
        });
        let list = match prepared {
            Ok(prepared) => models::list(prepared, options.api, &settings).await,
            Err(problem) => LlmModelList {
                models: Vec::new(),
                problem: Some(problem),
            },
        };
        drop(server);
        Ok(list)
    }

    /// Ends every session and drops every log, then opens the new account and project
    /// (`None`: signed out or no project).
    pub fn set_scope(&self, scope: Option<(String, String)>) {
        // Chats of connections that were never saved belong to what is being left.
        if let Some(chats) = &self.chats {
            chats.clear_unsaved();
        }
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
        let mut stream = None;
        let mut plans = Vec::new();
        let mut webrtc = None;
        let mut question = None;
        match &target.kind {
            StreamKind::Llm {
                request,
                options,
                chat_id,
                messages,
            } => {
                let mut request = request.clone();
                server = self.aim_at_practice(&mut request, &mut settings)?;
                // A redirect would take the key header along to another host.
                settings.follow_redirects = false;
                // A local server loads the model before it answers.
                settings.timeout = settings.timeout.max(MODEL_WAIT);
                let (chats, place) = self.chats(&target.project_id, &target.id)?;
                let resolver = VariableResolver::new(&variables.values);
                let model = resolver.resolve(&options.model);
                let mut options = options.clone();
                options.model = model.text;
                let (body, shown) = bodies(&chats, &place, &options, chat_id, messages)?;
                let prepared = found(&request)
                    .and_then(|()| {
                        if let Some(name) = model.unresolved.first() {
                            return Err(problem(
                                StreamProblemReason::MissingVariable,
                                format!("Undefined variable: {{{{{name}}}}}."),
                            ));
                        }
                        prepare_llm(
                            &request,
                            HttpMethod::Post,
                            options.api,
                            &target.secret_keys,
                            &device,
                            variables,
                        )
                    })
                    .map(|mut prepared| {
                        let headers = &mut prepared.request.headers;
                        headers.retain(|(name, _)| !name.eq_ignore_ascii_case("content-type"));
                        headers.push(("Content-Type".to_owned(), "application/json".to_owned()));
                        prepared.request.body = Some(body);
                        prepared
                    });
                stream = Some((prepared, false));
                question = Some((options.api, shown));
            }
            StreamKind::WebRtc {
                signaling,
                ice_servers,
                relay_only,
                channels,
            } => {
                server = None;
                webrtc = Some(peer_plan(
                    signaling,
                    ice_servers,
                    *relay_only,
                    channels,
                    &target.secret_keys,
                    &device,
                    variables,
                )?);
            }
            StreamKind::Sse { request, reconnect } => {
                let mut request = request.clone();
                server = self.aim_at_practice(&mut request, &mut settings)?;
                if let Some(server) = &server {
                    // So the server knows which stream is asked to misbehave.
                    server.forget(&target.id);
                    name_stream(&mut request, &target.id);
                }
                let prepared = found(&request)
                    .and_then(|()| prepare(&request, &target.secret_keys, &device, variables));
                stream = Some((prepared, *reconnect));
            }
            StreamKind::WebSocket {
                request,
                reconnect,
                subprotocols,
                on_connect,
                ping,
                max_message_bytes,
                participants,
                socketio,
            } => {
                if participants.len() > MAX_PARTICIPANTS {
                    return Err(Failure::Validation(
                        "Four participants is the limit.".to_owned(),
                    ));
                }
                let mut request = request.clone();
                server = self.aim_at_practice(&mut request, &mut settings)?;
                let alone = [StreamParticipant::default()];
                let participants = if participants.is_empty() {
                    &alone[..]
                } else {
                    participants
                };
                // One socket may hear what another sent, so each masks the secrets of all.
                let mut secrets = Vec::new();
                for participant in participants {
                    let variables = seen_by(variables, participant);
                    let mut request = request.clone();
                    if server.is_some() {
                        name_member(&mut request, &participant.name);
                    }
                    let mut prepared = found(&request).and_then(|()| {
                        prepare_websocket(&request, &target.secret_keys, &device, &variables)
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
                        socketio: None,
                    };
                    if let Some(options) = socketio {
                        match socketio_run(options, &variables) {
                            Ok(options) => run.socketio = Some(options),
                            Err(problem) => {
                                if prepared.is_ok() {
                                    prepared = Err(problem);
                                }
                            }
                        }
                    }
                    socket_run(
                        &mut run,
                        &mut prepared,
                        on_connect,
                        ping.as_ref(),
                        &variables,
                    );
                    if let Ok(prepared) = &prepared {
                        secrets.extend(prepared.secrets.iter().cloned());
                    }
                    secrets.extend(secret_variables(&variables));
                    plans.push((participant.clone(), prepared, run));
                }
                for (_, prepared, _) in &mut plans {
                    if let Ok(prepared) = prepared {
                        prepared.secrets.clone_from(&secrets);
                    }
                }
            }
        }

        let framing = match &target.kind {
            StreamKind::Sse { .. } | StreamKind::Llm { .. } => Framing::EventStream,
            StreamKind::WebSocket { socketio: None, .. } | StreamKind::WebRtc { .. } => {
                Framing::Plain
            }
            StreamKind::WebSocket { .. } => Framing::SocketIo,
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
        let cancel = CancellationToken::new();
        let member = |participant, plan| Member {
            socket: Socket::default(),
            running: Arc::new(AtomicBool::new(true)),
            cancel: cancel.child_token(),
            plan,
            participant,
            dropped: Arc::default(),
        };
        let members = if stream.is_some() || webrtc.is_some() {
            vec![member(StreamParticipant::default(), None)]
        } else {
            plans
                .into_iter()
                .map(|(participant, prepared, run)| {
                    let plan = Plan {
                        prepared,
                        settings: settings.clone(),
                        run,
                        practice: server.as_ref().map(Arc::downgrade),
                    };
                    member(participant, Some(plan))
                })
                .collect()
        };
        let mut entry = Entry {
            number,
            log: Arc::new(Mutex::new(Log::new(target.mapping, framing))),
            cancel,
            events,
            members,
            practice: server.as_ref().map(Arc::downgrade),
            peer: None,
        };
        if let Some(plan) = webrtc {
            let (sender, commands) = mpsc::unbounded_channel();
            entry.peer = Some(sender);
            let session = entry.start(0, self.timing);
            tokio::spawn(session.run_peer(plan, settings, commands));
        } else if let Some((prepared, reconnect)) = stream {
            let mut session = entry.start(0, self.timing);
            if let Some((api, shown)) = question {
                session = session.answering(api, shown);
            }
            tokio::spawn(async move {
                session.run(prepared, settings, reconnect).await;
                drop(server);
            });
        } else {
            for index in 0..entry.members.len() {
                entry.open(index, self.timing, server.clone());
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

    /// Ends the session, open WebSockets with a normal close. Its messages stay.
    pub fn disconnect(&self, connection_id: &str) {
        if let Some(entry) = self.state().sessions.get(connection_id) {
            for member in &entry.members {
                let (done, _) = oneshot::channel();
                let close = Command::Close {
                    code: Some(1000),
                    reason: String::new(),
                    done,
                };
                if member.plan.is_none() || !send_command(&member.socket, close) {
                    member.cancel.cancel();
                }
            }
        }
    }

    /// Hands `command` to the open WebSocket of this participant. One that is still
    /// connecting is stopped instead, when `stops`.
    fn command(
        &self,
        connection_id: &str,
        session: u64,
        participant: u8,
        command: Command,
        stops: bool,
    ) -> Result<(), Failure> {
        let state = self.state();
        let member = state
            .sessions
            .get(connection_id)
            .filter(|entry| entry.number == session)
            .and_then(|entry| entry.members.get(usize::from(participant)))
            .ok_or_else(not_connected)?;
        if send_command(&member.socket, command) {
            Ok(())
        } else if stops && member.running() {
            member.cancel.cancel();
            Ok(())
        } else {
            Err(not_connected())
        }
    }

    pub async fn send(
        &self,
        connection_id: &str,
        session: u64,
        participant: u8,
        payload: StreamPayload,
        variables: &StreamVariables,
    ) -> Result<(), Failure> {
        if let Some(peer) = self.peer_of(connection_id, session) {
            // A data channel takes the place of a participant.
            let (message, secrets) = prepare_message(&payload, variables)
                .map_err(|problem| Failure::Validation(problem.message))?;
            let (done, answer) = oneshot::channel();
            let send = PeerCommand::Send {
                channel: participant,
                message,
                secrets,
                done,
            };
            peer.send(send).map_err(|_| not_connected())?;
            return answer.await.unwrap_or_else(|_| Err(not_connected()));
        }
        let variables = {
            let state = self.state();
            let entry = state
                .sessions
                .get(connection_id)
                .filter(|entry| entry.number == session);
            match entry.and_then(|e| e.members.get(usize::from(participant))) {
                Some(member) => seen_by(variables, &member.participant),
                None => return Err(not_connected()),
            }
        };
        let (message, secrets) = prepare_message(&payload, &variables)
            .map_err(|problem| Failure::Validation(problem.message))?;
        // The others are told first, so they know the secrets before any echo.
        if let Some(entry) = self.state().sessions.get(connection_id) {
            for (index, member) in entry.members.iter().enumerate() {
                if index != usize::from(participant) && !secrets.is_empty() {
                    send_command(&member.socket, Command::Mask(secrets.clone()));
                }
            }
        }
        let (done, answer) = oneshot::channel();
        let send = Command::Send {
            message,
            secrets,
            done,
        };
        self.command(connection_id, session, participant, send, false)?;
        answer.await.unwrap_or_else(|_| Err(not_connected()))
    }

    fn peer_of(
        &self,
        connection_id: &str,
        session: u64,
    ) -> Option<mpsc::UnboundedSender<PeerCommand>> {
        self.state()
            .sessions
            .get(connection_id)
            .filter(|entry| entry.number == session)
            .and_then(|entry| entry.peer.clone())
    }

    /// Takes the other side's pasted offer or answer.
    pub async fn describe(
        &self,
        connection_id: &str,
        session: u64,
        text: String,
    ) -> Result<(), Failure> {
        let peer = self
            .peer_of(connection_id, session)
            .ok_or_else(not_connected)?;
        let (done, answer) = oneshot::channel();
        peer.send(PeerCommand::Describe { text, done })
            .map_err(|_| not_connected())?;
        answer.await.unwrap_or_else(|_| Err(not_connected()))
    }

    /// Closes one WebSocket with this code; the status tells how the server answered.
    pub async fn close(
        &self,
        connection_id: &str,
        session: u64,
        participant: u8,
        code: Option<u16>,
        reason: String,
    ) -> Result<(), Failure> {
        let (done, answer) = oneshot::channel();
        let close = Command::Close { code, reason, done };
        self.command(connection_id, session, participant, close, true)?;
        // A socket that was only connecting has no answer to give.
        answer.await.unwrap_or(Ok(()))
    }

    /// Cuts one WebSocket without a close frame.
    pub fn drop_socket(
        &self,
        connection_id: &str,
        session: u64,
        participant: u8,
    ) -> Result<(), Failure> {
        if let Some(entry) = self.state().sessions.get(connection_id)
            && entry.number == session
            && let Some(member) = entry.members.get(usize::from(participant))
            && member.plan.is_none()
            && member.running()
        {
            member.dropped.notify_waiters();
            return Ok(());
        }
        self.command(connection_id, session, participant, Command::Drop, true)
    }

    /// Makes one connection misbehave.
    pub fn fault(
        &self,
        connection_id: &str,
        session: u64,
        participant: u8,
        fault: StreamFault,
    ) -> Result<(), Failure> {
        let (socket, socketio, practice) = {
            let state = self.state();
            let entry = state
                .sessions
                .get(connection_id)
                .filter(|entry| entry.number == session)
                .ok_or_else(not_connected)?;
            let plan = entry
                .members
                .get(usize::from(participant))
                .ok_or_else(not_connected)?
                .plan
                .as_ref();
            (
                plan.is_some(),
                plan.is_some_and(|plan| plan.run.socketio.is_some()),
                entry.practice.clone(),
            )
        };
        let refused = |why: &str| Err(Failure::Validation(why.to_owned()));
        match fault {
            StreamFault::Practice { act } => match practice.and_then(|p| p.upgrade()) {
                Some(server) if !socket => {
                    server.ask(connection_id, act);
                    Ok(())
                }
                _ => refused("Only a practice event stream can be asked that."),
            },
            StreamFault::IgnorePings if !socketio => {
                refused("Only Socket.IO pings can be ignored.")
            }
            StreamFault::StopReading { .. } if !socket => {
                refused("Only a socket can stop reading.")
            }
            _ => {
                let command = Command::Fault(fault);
                self.command(connection_id, session, participant, command, false)
            }
        }
    }

    /// Connects one participant again, while the others stay connected.
    pub fn join(&self, connection_id: &str, session: u64, participant: u8) -> Result<(), Failure> {
        let mut state = self.state();
        let entry = state
            .sessions
            .get_mut(connection_id)
            .filter(|entry| entry.number == session && entry.live())
            .ok_or_else(not_connected)?;
        let index = usize::from(participant);
        let cancel = entry.cancel.child_token();
        let member = entry.members.get_mut(index).ok_or_else(not_connected)?;
        if member.running() {
            return Err(Failure::Validation("Already connected.".to_owned()));
        }
        let practice = match &member.plan {
            Some(plan) => plan.practice.clone(),
            None => return Err(not_connected()),
        };
        let server = match practice {
            Some(server) => Some(server.upgrade().ok_or_else(not_connected)?),
            None => None,
        };
        member.cancel = cancel;
        entry.open(index, self.timing, server);
        Ok(())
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

    /// Pass or fail for each check, on what the session received so far.
    pub fn check(
        &self,
        connection_id: &str,
        session: u64,
        checks: Vec<StreamCheck>,
    ) -> Result<Vec<StreamCheckResult>, Failure> {
        if checks.len() > MAX_CHECKS {
            return Err(Failure::Validation(format!(
                "A connection can have {MAX_CHECKS} checks."
            )));
        }
        let (log, live) = self
            .state()
            .sessions
            .get(connection_id)
            .filter(|entry| entry.number == session)
            .map(|entry| (Arc::clone(&entry.log), entry.live()))
            .ok_or_else(gone)?;
        let results = lock(&log).check(checks, live);
        Ok(results)
    }

    /// Uses other field paths for the messages already kept and those to come.
    /// The session as JSON Lines (FR-16).
    pub fn export(&self, connection_id: &str, session: u64) -> Result<String, Failure> {
        let log = self.log_of(connection_id, session)?;
        let names: Vec<String> = self
            .state()
            .sessions
            .get(connection_id)
            .map(|entry| {
                let members = entry.members.iter();
                members.map(|m| m.participant.name.clone()).collect()
            })
            .unwrap_or_default();
        let names: Vec<&str> = names.iter().map(String::as_str).collect();
        Ok(lock(&log).export(&names))
    }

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

    /// The STUN and TURN servers of a call, which the webview makes itself, with the
    /// device's passwords filled in.
    pub fn call_servers(
        &self,
        store: &dyn SecretStore,
        target: &StreamTarget,
        variables: &StreamVariables,
    ) -> Result<Vec<StreamIceServer>, Failure> {
        let device = self.device_of(store, target)?;
        let StreamKind::WebRtc { ice_servers, .. } = &target.kind else {
            return Err(not_a_call());
        };
        prepare_ice_servers(ice_servers, &device, variables)
            .map(|(servers, _)| servers)
            .map_err(|problem| Failure::Validation(problem.message))
    }

    /// Signals a call's offer as the connection's own would be. Everything from the
    /// device is read before the future is returned.
    pub fn call_offer(
        &self,
        store: &dyn SecretStore,
        target: &StreamTarget,
        variables: &StreamVariables,
        settings: NetworkSettings,
        offer: String,
    ) -> Result<impl Future<Output = Result<StreamCallAnswer, Failure>> + Send + use<>, Failure>
    {
        let (signaling, secrets) = self.call_signaling(store, target, variables)?;
        Ok(async move {
            call_answer(&signaling, &offer, &settings, &secrets)
                .await
                .map_err(|problem| Failure::Validation(problem.message))
        })
    }

    /// Ends the WHIP or WHEP session that an offer opened.
    pub fn call_close(
        &self,
        store: &dyn SecretStore,
        target: &StreamTarget,
        variables: &StreamVariables,
        settings: NetworkSettings,
        resource: String,
    ) -> Result<impl Future<Output = Result<(), Failure>> + Send + use<>, Failure> {
        let (Signaling::Media { request }, _) = self.call_signaling(store, target, variables)?
        else {
            return Err(not_a_call());
        };
        Ok(async move {
            delete_resource(&request, &resource, &settings)
                .await
                .map_err(|problem| Failure::Validation(problem.message))
        })
    }

    fn call_signaling(
        &self,
        store: &dyn SecretStore,
        target: &StreamTarget,
        variables: &StreamVariables,
    ) -> Result<(Signaling, Vec<String>), Failure> {
        let device = self.device_of(store, target)?;
        let StreamKind::WebRtc { signaling, .. } = &target.kind else {
            return Err(not_a_call());
        };
        // No ICE servers here: the call has asked for them itself.
        let plan = peer_plan(
            signaling,
            &[],
            false,
            &[],
            &target.secret_keys,
            &device,
            variables,
        )?
        .map_err(|problem| Failure::Validation(problem.message))?;
        Ok((plan.signaling, plan.secrets))
    }

    fn device_of(
        &self,
        store: &dyn SecretStore,
        target: &StreamTarget,
    ) -> Result<BTreeMap<String, String>, Failure> {
        let user_id = self.user_of(&target.project_id)?;
        if target.secret_keys.is_empty() {
            return Ok(BTreeMap::new());
        }
        CONNECTION.read(store, &user_id, &target.id)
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

    #[test]
    fn an_export_is_named_after_the_connection_without_path_characters() {
        assert_eq!(export_name("Orders: live"), "Orders- live.jsonl");
        assert_eq!(export_name("../a\\b:c"), "a-b-c.jsonl");
        assert_eq!(export_name(" ... "), "session.jsonl");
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
