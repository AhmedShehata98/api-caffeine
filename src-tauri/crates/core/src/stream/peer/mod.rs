//! A WebRTC session: exchange offer and answer, find a way, open the data channels and
//! pass messages both ways. Each step reports how it went.

mod echo;
mod report;
mod signaling;
mod websocket_signaling;

pub(super) use signaling::{call_answer, delete_resource};
pub use websocket_signaling::Paths;

use std::sync::Arc;
use std::time::{Duration, Instant};

use bytes::BytesMut;
use rtc::ice::mdns::MulticastDnsMode;
use tokio::sync::{mpsc, oneshot};
use tokio::task::JoinSet;
use webrtc::data_channel::{DataChannel, DataChannelEvent, RTCDataChannelInit};
use webrtc::peer_connection::{
    PeerConnection, PeerConnectionBuilder, PeerConnectionEventHandler, RTCConfigurationBuilder,
    RTCIceGatheringState, RTCIceServer, RTCIceTransportPolicy, RTCPeerConnectionIceErrorEvent,
    RTCPeerConnectionState, SettingEngineBuilder,
};

use super::log::NewRow;
use super::model::{
    StreamChannelState, StreamDataChannel, StreamDirection, StreamFormat, StreamHandshake,
    StreamIceServer, StreamPeer, StreamProblem, StreamProblemReason as Reason, StreamRowKind,
    StreamStatus, StreamStep, StreamStepState as StepState,
};
use super::problem;
use super::session::Session;
use super::ws_client::{Outgoing, by_user, closed, hex};
use crate::failure::Failure;
use crate::http::NetworkSettings;
use crate::request::PreparedRequest;

pub enum Signaling {
    Practice,
    Manual {
        offers: bool,
    },
    Http {
        request: PreparedRequest,
        json: bool,
    },
    WebSocket {
        request: PreparedRequest,
        paths: Paths,
    },
    /// WHIP or WHEP: media only, so only a call uses it.
    Media {
        request: PreparedRequest,
    },
}

impl Signaling {
    fn offers(&self) -> bool {
        !matches!(self, Signaling::Manual { offers: false })
    }

    fn name(&self) -> String {
        match self {
            Signaling::Practice => "Practice peer".to_owned(),
            Signaling::Manual { .. } => "Copy and paste".to_owned(),
            Signaling::Http { request, .. }
            | Signaling::WebSocket { request, .. }
            | Signaling::Media { request } => request.url.to_string(),
        }
    }
}

/// Everything a session is started with. No `Debug`: it holds secrets.
pub struct PeerPlan {
    pub signaling: Signaling,
    pub ice_servers: Vec<StreamIceServer>,
    pub relay_only: bool,
    pub channels: Vec<StreamDataChannel>,
    pub secrets: Vec<String>,
}

pub enum PeerCommand {
    /// The other side's pasted offer or answer.
    Describe {
        text: String,
        done: oneshot::Sender<Result<(), Failure>>,
    },
    Send {
        channel: u8,
        message: Outgoing,
        secrets: Vec<String>,
        done: oneshot::Sender<Result<(), Failure>>,
    },
}

/// How long gathering addresses may take; what was found by then is used.
const GATHER_WAIT: Duration = Duration::from_secs(10);
/// How long connecting may take once both sides have both descriptions.
const CONNECT_WAIT: Duration = Duration::from_secs(30);
/// How often the way and its counters are reported.
const REPORT_EVERY: Duration = Duration::from_secs(1);

const SIGNALING: usize = 0;
const PATH: usize = 1;
const ENCRYPTION: usize = 2;
const CHANNELS: usize = 3;

/// What the connection and its channels tell the session.
enum Heard {
    Gathered,
    State(RTCPeerConnectionState),
    Channel(Arc<dyn DataChannel>),
    ServerError(String),
    Data(u8, DataChannelEvent),
}

struct Handler(mpsc::UnboundedSender<Heard>);

#[async_trait::async_trait]
impl PeerConnectionEventHandler for Handler {
    async fn on_ice_gathering_state_change(&self, state: RTCIceGatheringState) {
        if state == RTCIceGatheringState::Complete {
            let _ = self.0.send(Heard::Gathered);
        }
    }

    async fn on_connection_state_change(&self, state: RTCPeerConnectionState) {
        let _ = self.0.send(Heard::State(state));
    }

    async fn on_data_channel(&self, channel: Arc<dyn DataChannel>) {
        let _ = self.0.send(Heard::Channel(channel));
    }

    async fn on_ice_candidate_error(&self, event: RTCPeerConnectionIceErrorEvent) {
        let text = format!("{}: {} ({})", event.url, event.error_text, event.error_code);
        let _ = self.0.send(Heard::ServerError(text));
    }
}

fn ice_servers(servers: &[StreamIceServer]) -> Vec<RTCIceServer> {
    servers
        .iter()
        .map(|server| RTCIceServer {
            urls: vec![server.url.clone()],
            username: server.username.clone(),
            credential: server.credential.clone(),
        })
        .collect()
}

/// A connection that listens on every interface, this computer's own included.
async fn connection(
    servers: &[StreamIceServer],
    policy: RTCIceTransportPolicy,
    handler: Arc<dyn PeerConnectionEventHandler>,
) -> Result<Arc<dyn PeerConnection>, webrtc::error::Error> {
    let configuration = RTCConfigurationBuilder::new()
        .with_ice_servers(ice_servers(servers))
        .with_ice_transport_policy(policy)
        .build();
    // Browsers hide their local addresses behind `.local` names.
    let settings = SettingEngineBuilder::new()
        .with_multicast_dns_mode(MulticastDnsMode::QueryOnly)
        .build();
    let connection = PeerConnectionBuilder::new()
        .with_configuration(configuration)
        .with_setting_engine(settings)
        .with_handler(handler)
        .with_udp_addrs(vec!["0.0.0.0:0".to_owned(), "127.0.0.1:0".to_owned()])
        .build()
        .await?;
    Ok(Arc::new(connection))
}

struct Channel {
    handle: Arc<dyn DataChannel>,
    state: StreamChannelState,
}

fn has_turn(servers: &[StreamIceServer]) -> bool {
    servers.iter().any(|server| {
        server
            .url
            .get(..5)
            .is_some_and(|start| start.eq_ignore_ascii_case("turn:"))
    })
}

/// The state of one attempt.
struct Peer {
    began: Instant,
    connection: Arc<dyn PeerConnection>,
    heard: mpsc::UnboundedSender<Heard>,
    channels: Vec<Channel>,
    /// The channels' reading tasks; they end with the session.
    readers: JoinSet<()>,
    shown: StreamPeer,
    /// The last thing an ICE server complained about.
    server_error: Option<String>,
}

fn step(state: StepState) -> StreamStep {
    StreamStep {
        state,
        ms: None,
        note: String::new(),
    }
}

impl Peer {
    fn elapsed(&self) -> u32 {
        u32::try_from(self.began.elapsed().as_millis()).unwrap_or(u32::MAX)
    }

    fn done(&mut self, index: usize, note: impl Into<String>) {
        if self.shown.steps[index].state == StepState::Done {
            return;
        }
        let ms = self.elapsed();
        self.shown.steps[index] = StreamStep {
            state: StepState::Done,
            ms: Some(ms),
            note: note.into(),
        };
        if let Some(next) = self.shown.steps.get_mut(index + 1)
            && next.state == StepState::Pending
        {
            next.state = StepState::Active;
        }
    }

    /// Marks the first step that is not done, and says why.
    fn fail(&mut self, problem: &StreamProblem) {
        let ms = self.elapsed();
        if let Some(step) = self
            .shown
            .steps
            .iter_mut()
            .find(|step| step.state != StepState::Done)
        {
            *step = StreamStep {
                state: StepState::Failed,
                ms: Some(ms),
                note: problem.message.clone(),
            };
        }
    }

    /// Reads a channel and forwards what it says.
    async fn watch(&mut self, handle: Arc<dyn DataChannel>) {
        let index = u8::try_from(self.channels.len()).unwrap_or(u8::MAX);
        let state = StreamChannelState {
            label: handle.label().await.unwrap_or_default(),
            open: false,
            ordered: handle.ordered().await.unwrap_or(true),
            max_retransmits: handle.max_retransmits().await.unwrap_or_default(),
        };
        let (reader, heard) = (Arc::clone(&handle), self.heard.clone());
        self.readers.spawn(async move {
            while let Some(event) = reader.poll().await {
                if heard.send(Heard::Data(index, event)).is_err() {
                    break;
                }
            }
        });
        self.shown.channels.push(state.clone());
        self.channels.push(Channel { handle, state });
    }

    fn all_open(&self) -> bool {
        self.channels.iter().all(|channel| channel.state.open)
    }

    fn set_open(&mut self, index: u8, open: bool) {
        let index = usize::from(index);
        if let Some(channel) = self.channels.get_mut(index) {
            channel.state.open = open;
            self.shown.channels[index].open = open;
        }
    }

    /// Why no way was found, and what to try.
    fn no_path(&self, relay_only: bool, has_turn: bool) -> StreamProblem {
        let mut message = if relay_only && !has_turn {
            "Relay only needs a TURN server. Add one under Set up.".to_owned()
        } else if relay_only {
            "No way through the TURN server worked. Check its address, user name and password."
                .to_owned()
        } else if has_turn {
            "No way to the other side worked, not even through the TURN server.".to_owned()
        } else {
            "No way to the other side worked. If it is on another network, add a STUN or TURN server."
                .to_owned()
        };
        if let Some(error) = &self.server_error {
            message = format!("{message} The server said: {error}");
        }
        problem::problem(Reason::NoPath, message)
    }
}

fn description_problem(message: impl Into<String>) -> StreamProblem {
    problem::problem(Reason::InvalidDescription, message)
}

impl Session {
    fn report(&mut self, peer: &Peer) {
        let mut shown = peer.shown.clone();
        if let Some(error) = &peer.server_error {
            let path = &mut shown.steps[PATH];
            if path.state == StepState::Active {
                path.note = self.sanitizer.known(error);
            }
        }
        self.peer(shown);
    }

    /// Keeps an offer or answer as a row, without its password.
    fn record_description(&mut self, direction: StreamDirection, sdp: &str, kind: &str) {
        let shown = signaling::without_password(sdp);
        self.push_to(
            0,
            NewRow {
                direction,
                raw: self.sanitizer.known(&shown),
                extract: match direction {
                    StreamDirection::Sent => format!("Sent the {kind}"),
                    StreamDirection::Received => format!("Received the {kind}"),
                },
                ..NewRow::new(StreamRowKind::Signal)
            },
        );
    }

    fn record_channel(&mut self, channel: u8, kind: StreamRowKind, text: String) {
        self.push_to(
            channel,
            NewRow {
                extract: self.sanitizer.known(&text),
                ..NewRow::new(kind)
            },
        );
    }

    fn record_data(&mut self, channel: u8, direction: StreamDirection, is_text: bool, data: &[u8]) {
        let (format, raw) = if is_text {
            let text = String::from_utf8_lossy(data);
            (StreamFormat::Text, self.sanitizer.known(&text))
        } else {
            (StreamFormat::Binary, hex(data, &self.sanitizer))
        };
        self.push_to(
            channel,
            NewRow {
                direction,
                format,
                size: Some(data.len() as u64),
                extract: raw.clone(),
                raw,
                ..NewRow::new(StreamRowKind::Message)
            },
        );
    }

    async fn send_on(
        &mut self,
        peer: &Peer,
        channel: u8,
        message: Outgoing,
    ) -> Result<(), Failure> {
        let not_open = || Failure::Validation("This channel is not open.".to_owned());
        let open = peer
            .channels
            .get(usize::from(channel))
            .filter(|c| c.state.open)
            .ok_or_else(not_open)?;
        let too_large = |_| {
            Failure::Validation("The message could not be sent. It may be too large.".to_owned())
        };
        match &message {
            Outgoing::Text(text) => {
                open.handle.try_send_text(text).await.map_err(too_large)?;
                self.record_data(channel, StreamDirection::Sent, true, text.as_bytes());
            }
            Outgoing::Binary(data) => {
                let bytes = BytesMut::from(&data[..]);
                open.handle.try_send(bytes).await.map_err(too_large)?;
                self.record_data(channel, StreamDirection::Sent, false, data);
            }
            Outgoing::Event { .. } => {
                return Err(Failure::Validation(
                    "Events need a Socket.IO connection.".to_owned(),
                ));
            }
        }
        Ok(())
    }

    pub async fn run_peer(
        mut self,
        plan: Result<PeerPlan, StreamProblem>,
        settings: NetworkSettings,
        commands: mpsc::UnboundedReceiver<PeerCommand>,
    ) {
        self.status(StreamStatus::Connecting);
        let end = match plan {
            Err(problem) => StreamStatus::Failed { problem },
            Ok(plan) => {
                self.sanitizer.add_secrets(&plan.secrets);
                self.talk_to_peer(plan, settings, commands).await
            }
        };
        self.finish(end);
    }

    async fn talk_to_peer(
        &mut self,
        plan: PeerPlan,
        settings: NetworkSettings,
        mut commands: mpsc::UnboundedReceiver<PeerCommand>,
    ) -> StreamStatus {
        let (heard, mut hearing) = mpsc::unbounded_channel();
        // Without a TURN server the connection is not used, but must still be made.
        let policy = if plan.relay_only && has_turn(&plan.ice_servers) {
            RTCIceTransportPolicy::Relay
        } else {
            RTCIceTransportPolicy::All
        };
        let handler = Arc::new(Handler(heard.clone()));
        let connection = match connection(&plan.ice_servers, policy, handler).await {
            Ok(connection) => connection,
            Err(error) => {
                return StreamStatus::Failed {
                    problem: description_problem(format!(
                        "The connection could not be prepared: {}",
                        self.sanitizer.known(&error.to_string())
                    )),
                };
            }
        };
        let mut peer = Peer {
            began: Instant::now(),
            connection: Arc::clone(&connection),
            heard,
            channels: Vec::new(),
            readers: JoinSet::new(),
            shown: StreamPeer {
                steps: vec![
                    step(StepState::Active),
                    step(StepState::Pending),
                    step(StepState::Pending),
                    step(StepState::Pending),
                ],
                candidates: Vec::new(),
                pairs: Vec::new(),
                offer: None,
                answer: None,
                waiting: None,
                channels: Vec::new(),
                rtt_ms: None,
                bytes_sent: 0,
                bytes_received: 0,
            },
            server_error: None,
        };
        let end = self
            .drive(&mut peer, &plan, &settings, &mut commands, &mut hearing)
            .await;
        if let StreamStatus::Failed { problem } | StreamStatus::Lost { problem } = &end {
            peer.fail(problem);
        }
        peer.shown.waiting = None;
        self.report(&peer);
        let _ = connection.close().await;
        end
    }

    /// Offer and answer, then the traffic, until something ends it.
    async fn drive(
        &mut self,
        peer: &mut Peer,
        plan: &PeerPlan,
        settings: &NetworkSettings,
        commands: &mut mpsc::UnboundedReceiver<PeerCommand>,
        hearing: &mut mpsc::UnboundedReceiver<Heard>,
    ) -> StreamStatus {
        let has_turn = has_turn(&plan.ice_servers);
        if plan.relay_only && !has_turn {
            // Nothing to signal for: no address could be offered.
            peer.done(SIGNALING, "Not needed");
            return StreamStatus::Failed {
                problem: peer.no_path(true, false),
            };
        }
        self.report(peer);

        let cancel = self.cancel.clone();
        let exchanged = tokio::select! {
            biased;
            () = cancel.cancelled() => return by_user(),
            exchanged = self.exchange_descriptions(peer, plan, settings, commands, hearing) => exchanged,
        };
        // Lives as long as the session, so the practice peer can answer.
        let _practice = match exchanged {
            Ok(practice) => practice,
            Err(problem) => return StreamStatus::Failed { problem },
        };
        self.report(peer);

        // With copy and paste, a person carries the answer across: no hurry.
        let answering_by_hand = !plan.signaling.offers();
        let deadline = tokio::time::Instant::now() + CONNECT_WAIT;
        let mut reported = tokio::time::Instant::now();
        let mut live = false;
        let mut connected = false;
        loop {
            if !live && connected && peer.all_open() {
                peer.done(PATH, "Connected");
                peer.done(ENCRYPTION, "Encrypted");
                let count = peer.channels.len();
                let plural = if count == 1 { "channel" } else { "channels" };
                peer.done(CHANNELS, format!("{count} {plural} open"));
                peer.shown.waiting = None;
                live = true;
                report::fill(&mut peer.shown, &*peer.connection).await;
                self.report(peer);
                self.status(StreamStatus::Live {
                    handshake: StreamHandshake {
                        status: 0,
                        headers: Vec::new(),
                        url: self.sanitizer.text(&plan.signaling.name()),
                        duration_ms: peer.elapsed(),
                        subprotocol: None,
                    },
                    unresponsive: false,
                });
            }
            let report_due = reported + REPORT_EVERY;
            let tick_due = self.ticked + self.timing.tick;
            tokio::select! {
                biased;
                () = cancel.cancelled() => return by_user(),
                Some(command) = commands.recv() => match command {
                    PeerCommand::Send { channel, message, secrets, done } => {
                        self.sanitizer.add_secrets(&secrets);
                        let sent = self.send_on(peer, channel, message).await;
                        let _ = done.send(sent);
                    }
                    PeerCommand::Describe { done, .. } => {
                        let _ = done.send(Err(Failure::Validation(
                            "Offer and answer are already exchanged.".to_owned(),
                        )));
                    }
                },
                Some(heard) = hearing.recv() => match heard {
                    Heard::Gathered => {}
                    Heard::ServerError(error) => peer.server_error = Some(self.sanitizer.known(&error)),
                    Heard::Channel(handle) => peer.watch(handle).await,
                    Heard::State(RTCPeerConnectionState::Connected) => {
                        connected = true;
                        peer.done(PATH, "Connected");
                        peer.done(ENCRYPTION, "Encrypted");
                        peer.shown.waiting = None;
                        self.report(peer);
                    }
                    Heard::State(RTCPeerConnectionState::Failed) => {
                        return if live {
                            StreamStatus::Lost { problem: problem::lost() }
                        } else {
                            StreamStatus::Failed { problem: peer.no_path(plan.relay_only, has_turn) }
                        };
                    }
                    Heard::State(RTCPeerConnectionState::Closed) => {
                        return closed(super::model::StreamClosedBy::Server, None, String::new());
                    }
                    Heard::State(_) => {}
                    Heard::Data(channel, event) => {
                        let label = peer
                            .channels
                            .get(usize::from(channel))
                            .map(|c| c.state.label.clone())
                            .unwrap_or_default();
                        match event {
                            DataChannelEvent::OnOpen => {
                                peer.set_open(channel, true);
                                self.record_channel(
                                    channel,
                                    StreamRowKind::Open,
                                    format!("Channel {label} opened"),
                                );
                            }
                            DataChannelEvent::OnMessage(message) => self.record_data(
                                channel,
                                StreamDirection::Received,
                                message.is_string,
                                &message.data,
                            ),
                            DataChannelEvent::OnClose => {
                                peer.set_open(channel, false);
                                self.record_channel(
                                    channel,
                                    StreamRowKind::Close,
                                    format!("Channel {label} closed"),
                                );
                                self.report(peer);
                                if peer.channels.iter().all(|c| !c.state.open) {
                                    return closed(
                                        super::model::StreamClosedBy::Server,
                                        None,
                                        String::new(),
                                    );
                                }
                            }
                            _ => {}
                        }
                        // A channel that never pauses must still be announced.
                        if self.dirty && tokio::time::Instant::now() >= self.ticked + self.timing.tick {
                            self.tick();
                        }
                    }
                },
                () = tokio::time::sleep_until(deadline), if !live && !answering_by_hand => {
                    return StreamStatus::Failed { problem: peer.no_path(plan.relay_only, has_turn) };
                }
                () = tokio::time::sleep_until(report_due) => {
                    reported = tokio::time::Instant::now();
                    report::fill(&mut peer.shown, &*peer.connection).await;
                    self.report(peer);
                }
                () = tokio::time::sleep_until(tick_due), if self.dirty => self.tick(),
            }
        }
    }
}
