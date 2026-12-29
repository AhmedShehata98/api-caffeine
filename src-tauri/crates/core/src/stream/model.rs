//! The types that cross to the UI.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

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
}

#[derive(Clone, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum StreamKind {
    Sse {
        request: HttpRequestDraft,
        reconnect: bool,
    },
}

/// The variables of the active environment, as for sending a request.
#[derive(Default)]
pub struct StreamVariables {
    pub values: HashMap<String, String>,
    /// Which of the values are secret, so they are masked in what is shown.
    pub secret_names: Vec<String>,
    /// Secret variables with no value on this device.
    pub missing_secrets: HashSet<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum StreamEvent {
    Status {
        #[ts(type = "number")]
        session: u64,
        status: StreamStatus,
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
    },
    Reconnecting {
        attempt: u32,
        delay_ms: u32,
        problem: StreamProblem,
    },
    Closed {
        by: StreamClosedBy,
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
}

/// One line of the traffic, without the whole message.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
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
    pub event: Option<String>,
    pub event_id: Option<String>,
    pub retry_ms: Option<u32>,
    #[ts(type = "number")]
    pub size: u64,
    /// One line of the content.
    pub extract: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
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
