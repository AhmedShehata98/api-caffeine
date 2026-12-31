//! The types that cross to the UI.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::llm::types::{LlmOptions, LlmStop, LlmTurn};
use crate::request::HttpRequestDraft;
use crate::send::HeaderEntry;

/// What to connect to. Typed secret values are filled in; empty ones come from the device.
/// No `Debug`: it holds secrets.
#[derive(Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamTarget {
    /// Made by the app; the row id once saved.
    pub id: String,
    pub project_id: String,
    /// Fields whose value is a secret, such as `auth.token` or `header.x-api-key`.
    pub secret_keys: Vec<String>,
    pub kind: StreamKind,
    #[serde(default)]
    pub mapping: StreamMapping,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum StreamPreview {
    Answer,
    Notices,
    Values,
    /// WebSocket only.
    Chat,
}

/// Where a preview finds its fields. An empty path means: the usual ones.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, export_to = "stream.ts")]
pub struct StreamMapping {
    /// `None`: decided by the first message.
    pub preview: Option<StreamPreview>,
    pub text: String,
    pub title: String,
    pub level: String,
    pub values: Vec<String>,
    /// Chat: who wrote a message.
    pub sender: String,
    /// Chat: `path = value`; other messages are not shown.
    pub when: String,
    /// Chat: what goes out, with `{{text}}` and `{{$id}}`. Empty: the usual message.
    pub send: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamUsage {
    pub input: Option<u32>,
    pub output: Option<u32>,
    /// The part of the output spent thinking, when the server counts it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub reasoning: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamPoint {
    pub name: String,
    pub value: f64,
}

/// What one message adds to a preview.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum StreamPreviewItem {
    Answer {
        text: String,
        reasoning: String,
        usage: Option<StreamUsage>,
        end: bool,
    },
    Notice {
        title: String,
        text: String,
        level: Option<String>,
    },
    Values {
        points: Vec<StreamPoint>,
    },
    Chat {
        text: String,
        sender: Option<String>,
        /// The sender's own ID for it, which tells an echo from a new message.
        id: Option<String>,
    },
    Typing {
        sender: Option<String>,
    },
}

/// A path found in the messages, with what was there.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamField {
    pub path: String,
    pub sample: String,
}

#[derive(Clone, Deserialize, TS)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export, export_to = "stream.ts")]
pub enum StreamKind {
    Sse {
        request: HttpRequestDraft,
        reconnect: bool,
    },
    /// One question to a language model. The body and the method of `request` are not
    /// used; its address is the whole endpoint.
    Llm {
        request: HttpRequestDraft,
        options: LlmOptions,
        /// Where the images of the messages are kept.
        chat_id: String,
        messages: Vec<LlmTurn>,
    },
    /// The body and the method of `request` are not used.
    WebSocket {
        request: HttpRequestDraft,
        reconnect: bool,
        /// Offered to the server, in order of preference.
        subprotocols: Vec<String>,
        /// Sent after each connect, in order.
        on_connect: Vec<StreamPayload>,
        /// `None`: the app sends no pings of its own.
        ping: Option<StreamPing>,
        /// The largest message either side may send; never more than the app's own limit.
        max_message_bytes: Option<u32>,
        /// Users tested side by side, each with a socket of its own. Empty: one socket.
        participants: Vec<StreamParticipant>,
        /// Given: the server speaks Socket.IO, and the address is that of the server.
        #[serde(default)]
        #[ts(optional)]
        socketio: Option<StreamSocketIo>,
    },
    /// Data channels to one WebRTC peer.
    #[serde(rename = "webrtc")]
    WebRtc {
        signaling: StreamSignaling,
        ice_servers: Vec<StreamIceServer>,
        /// Only through a TURN server, to prove that it works.
        relay_only: bool,
        /// Made by this side. A side that answers takes the other side's channels.
        channels: Vec<StreamDataChannel>,
    },
}

/// The one-time link of a call page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct CallPageLink {
    pub url: String,
    /// The user's browser was asked to open it.
    pub opened: bool,
}

/// What a signaling server answered to the offer of a call.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamCallAnswer {
    pub sdp: String,
    /// Addresses the other side sent apart from its answer.
    pub candidates: Vec<StreamRemoteCandidate>,
    /// WHIP and WHEP: what to DELETE to end the session.
    pub resource: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamRemoteCandidate {
    pub candidate: String,
    pub sdp_mid: Option<String>,
    pub sdp_m_line_index: Option<u16>,
}

/// How offer and answer reach the other side.
#[derive(Clone, Deserialize, TS)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export, export_to = "stream.ts")]
pub enum StreamSignaling {
    /// A peer of the app's own, which sends every message back.
    Practice,
    /// Copy and paste.
    Manual {
        /// This side makes the offer; else it answers a pasted one.
        offers: bool,
    },
    /// The offer is POSTed to the address of `request`; the reply holds the answer.
    Http {
        request: Box<HttpRequestDraft>,
        /// `{"type":"offer","sdp":…}` instead of the SDP alone.
        json: bool,
    },
    /// The offer is sent as JSON over a WebSocket to the address of `request`. Each
    /// path names a field, such as `sdp` or `data.sdp`.
    WebSocket {
        request: Box<HttpRequestDraft>,
        offer_path: String,
        answer_path: String,
        candidate_path: String,
    },
    /// Publishing to a media server (RFC 9725). A call only: there are no channels.
    Whip { request: Box<HttpRequestDraft> },
    /// Playing from a media server (a draft). A call only: there are no channels.
    Whep { request: Box<HttpRequestDraft> },
}

/// A STUN or TURN server. No `Debug`: the credential is a secret.
#[derive(Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamIceServer {
    pub id: String,
    pub url: String,
    pub username: String,
    /// Empty with a user name: read from the device.
    pub credential: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamDataChannel {
    pub label: String,
    pub ordered: bool,
    /// `None`: sent again until it arrives.
    pub max_retransmits: Option<u16>,
    pub protocol: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum StreamStepState {
    Pending,
    Active,
    Done,
    Failed,
}

/// One of signaling, network path, encryption and channels.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamStep {
    pub state: StreamStepState,
    /// Since connecting began, once done or failed.
    pub ms: Option<u32>,
    /// What happened, or why it failed and what to try.
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamCandidate {
    pub local: bool,
    /// `host`, `srflx`, `prflx` or `relay`.
    pub kind: String,
    pub address: String,
    pub protocol: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum StreamPairState {
    InUse,
    Works,
    Trying,
    NoAnswer,
    NotTried,
}

/// A way between the two sides that was considered.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamPair {
    pub local: String,
    pub remote: String,
    pub state: StreamPairState,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamChannelState {
    pub label: String,
    pub open: bool,
    pub ordered: bool,
    pub max_retransmits: Option<u16>,
}

/// Everything known about the way to a WebRTC peer.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamPeer {
    /// Signaling, network path, encryption, channels.
    pub steps: Vec<StreamStep>,
    pub candidates: Vec<StreamCandidate>,
    pub pairs: Vec<StreamPair>,
    pub offer: Option<String>,
    pub answer: Option<String>,
    /// With copy and paste: what the other side must be given, or is waited for.
    pub waiting: Option<StreamWaiting>,
    pub channels: Vec<StreamChannelState>,
    /// Round-trip time of the way in use.
    pub rtt_ms: Option<f64>,
    #[ts(type = "number")]
    pub bytes_sent: u64,
    #[ts(type = "number")]
    pub bytes_received: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum StreamWaiting {
    /// Give the other side the offer and paste its answer.
    Answer,
    /// Paste the other side's offer.
    Offer,
    /// Give the other side the answer.
    Peer,
}

/// The options of a Socket.IO connection.
#[derive(Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, export_to = "stream.ts")]
pub struct StreamSocketIo {
    /// Empty: `/`.
    pub namespace: String,
    /// Empty: `/socket.io/`.
    pub path: String,
    pub transport: SocketIoTransport,
    /// A JSON object sent as the namespace is joined. Empty: none.
    pub auth: String,
    /// How long to wait for an acknowledgement; 0 for the usual 5 s.
    pub ack_timeout_ms: u32,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum SocketIoTransport {
    /// Long-polling first, then a WebSocket, as the official client does.
    #[default]
    Upgrade,
    Websocket,
    Polling,
}

/// A user of a WebSocket test. No `Debug`: the values may be secrets.
#[derive(Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamParticipant {
    pub name: String,
    /// Used instead of the environment's variables of the same names.
    pub variables: HashMap<String, String>,
    /// Which of them are secret; an empty one has no value on this device.
    pub secret_names: Vec<String>,
}

/// What keeps a WebSocket busy, so a dead connection is noticed.
#[derive(Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamPing {
    pub every_ms: u32,
    /// Sent as a text message instead of a ping frame, for servers that need one.
    pub message: Option<String>,
}

/// A way to misbehave on purpose, to see how the server takes it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export, export_to = "stream.ts")]
pub enum StreamFault {
    /// Read nothing from the server for this long, so what it sends piles up.
    StopReading { ms: u32 },
    /// Socket.IO only: answer no more pings until the connection ends.
    IgnorePings,
    /// Practice event streams only: ask the practice server to misbehave.
    Practice { act: StreamPracticeAct },
}

/// How the practice server can be asked to misbehave.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum StreamPracticeAct {
    /// Turn away the next request.
    Refuse,
    CloseEarly,
    /// Send nothing for a while.
    Delay,
    SkipId,
}

/// What to send over an open WebSocket.
#[derive(Clone, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum StreamPayload {
    Text {
        text: String,
    },
    Base64 {
        data: String,
    },
    /// Socket.IO only. Each argument is written as JSON.
    Event {
        name: String,
        args: Vec<String>,
        ack: bool,
    },
}

/// The variables of the active environment, as for sending a request.
#[derive(Clone, Default)]
pub struct StreamVariables {
    pub values: HashMap<String, String>,
    /// Which of the values are secret, so they are masked in what is shown.
    pub secret_names: Vec<String>,
    /// Secret variables with no value on this device.
    pub missing_secrets: HashSet<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export, export_to = "stream.ts")]
pub enum StreamEvent {
    Status {
        #[ts(type = "number")]
        session: u64,
        /// Which participant it is about; 0 when there is one socket.
        participant: u8,
        status: StreamStatus,
    },
    /// How the way to a WebRTC peer stands.
    Peer {
        #[ts(type = "number")]
        session: u64,
        peer: StreamPeer,
    },
    /// What a model's answer gained. `text` and `reasoning` are only what is new.
    Answer {
        #[ts(type = "number")]
        session: u64,
        text: String,
        reasoning: String,
        usage: Option<StreamUsage>,
        stop: Option<LlmStop>,
        error: Option<String>,
        /// The format's end marker arrived.
        ended: bool,
        first_text_ms: Option<u32>,
    },
    /// Something new to pull. At most one for each interval.
    Tick {
        #[ts(type = "number")]
        session: u64,
        /// The last row's sequence number.
        #[ts(type = "number")]
        head: u64,
        #[ts(type = "number")]
        sent: u64,
        #[ts(type = "number")]
        received: u64,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(
    tag = "state",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export, export_to = "stream.ts")]
pub enum StreamStatus {
    Connecting,
    Live {
        handshake: StreamHandshake,
        /// A WebSocket ping has not been answered in time.
        unresponsive: bool,
    },
    Reconnecting {
        attempt: u32,
        delay_ms: u32,
        problem: StreamProblem,
    },
    Closed {
        by: StreamClosedBy,
        /// The close code of a WebSocket, if there was one.
        code: Option<u16>,
        reason: String,
    },
    /// It was live.
    Lost {
        problem: StreamProblem,
    },
    /// It was never live, or the server refused to resume it.
    Failed {
        problem: StreamProblem,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum StreamClosedBy {
    User,
    Server,
    /// The server answered 204.
    ServerAskedToStop,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamHandshake {
    pub status: u16,
    pub headers: Vec<HeaderEntry>,
    pub url: String,
    pub duration_ms: u32,
    /// The WebSocket subprotocol the server chose.
    pub subprotocol: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamProblem {
    pub reason: StreamProblemReason,
    pub message: String,
    pub reply: Option<StreamReply>,
}

/// What a server answered instead of a stream.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamReply {
    pub status: u16,
    pub headers: Vec<HeaderEntry>,
    /// The first 64 KB.
    pub body: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum StreamProblemReason {
    NotAStream,
    Unauthorized,
    HttpStatus,
    HostNotFound,
    NoAnswer,
    TimedOut,
    Certificate,
    Proxy,
    MissingVariable,
    MissingSecret,
    InvalidAddress,
    MessageTooLarge,
    ConnectionLost,
    /// The server would not open a WebSocket.
    Refused,
    /// The server broke the WebSocket protocol.
    Protocol,
    /// A message set to send on connect cannot be sent.
    InvalidMessage,
    /// The connection worked, but Socket.IO would not let us into the namespace.
    NamespaceRefused,
    /// A plain WebSocket address that turned out to be a Socket.IO server.
    SocketIoServer,
    /// A Socket.IO version that is not supported.
    UnsupportedVersion,
    /// An offer, answer or ICE server that cannot be used.
    InvalidDescription,
    /// No way between the two sides worked.
    NoPath,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum StreamDirection {
    Sent,
    Received,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum StreamRowKind {
    Message,
    Comment,
    Drop,
    Wait,
    Resume,
    /// A WebSocket opened.
    Open,
    /// A WebSocket closed with a close frame, or was dropped by the user.
    Close,
    /// A ping, sent or received.
    Ping,
    /// The answer to our ping.
    Pong,
    /// The acknowledgement of a Socket.IO event.
    Ack,
    /// None came in time.
    NoAck,
    /// An offer or an answer.
    Signal,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum StreamFormat {
    Text,
    /// Shown as hex.
    Binary,
}

/// A check the core works out from the received messages.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamCheck {
    pub id: String,
    pub rule: StreamCheckRule,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export, export_to = "stream.ts")]
pub enum StreamCheckRule {
    /// A message is received this soon after connecting.
    FirstMessage { within_ms: u32 },
    /// No longer than this passes without a received message.
    Silence { max_ms: u32 },
    /// A message whose `path` holds `equals` is received in time.
    /// An empty path means the whole message.
    Match {
        path: String,
        equals: String,
        within_ms: u32,
    },
    /// Every received message is JSON.
    Json,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum StreamCheckState {
    Passed,
    Failed,
    Waiting,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamCheckResult {
    pub id: String,
    pub state: StreamCheckState,
    /// What was measured, in one sentence.
    pub note: String,
}

/// One line of the traffic, without the whole message.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamRow {
    #[ts(type = "number")]
    pub sequence: u64,
    /// Since the session began.
    #[ts(type = "number")]
    pub at_ms: u64,
    pub direction: StreamDirection,
    pub kind: StreamRowKind,
    pub format: StreamFormat,
    /// Whose socket it went over.
    pub participant: u8,
    pub event: Option<String>,
    pub event_id: Option<String>,
    pub retry_ms: Option<u32>,
    #[ts(type = "number")]
    pub size: u64,
    /// One line of the content.
    pub extract: String,
    /// `None`: not a message, or it does not fit the preview.
    pub item: Option<StreamPreviewItem>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub struct StreamRows {
    pub rows: Vec<StreamRow>,
    /// The oldest row still kept; earlier ones were dropped.
    #[ts(type = "number")]
    pub first: u64,
    #[ts(type = "number")]
    pub head: u64,
}
