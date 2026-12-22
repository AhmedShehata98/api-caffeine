//! What a session tells the monitor. Ports `mcp_diagnostics.dart`.
//! Everything here is already sanitized.

use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use ts_rs::TS;

use super::error::McpError;
use super::sanitizer::{Headers, Sanitizer};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts")]
pub enum RpcDirection {
    Incoming,
    Outgoing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts")]
pub enum RpcFrameKind {
    Request,
    Response,
    Notification,
    Warning,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts")]
pub enum NegotiatedEra {
    Legacy,
    Modern,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts")]
pub struct RpcFrame {
    pub direction: RpcDirection,
    /// Milliseconds since the Unix epoch.
    #[ts(type = "number")]
    pub timestamp: u64,
    pub kind: RpcFrameKind,
    #[ts(type = "string | number | null")]
    pub id: Option<Value>,
    pub method: Option<String>,
    pub raw_json: String,
    #[ts(type = "number")]
    pub size: usize,
    #[ts(type = "string | number | null")]
    pub paired_id: Option<Value>,
    #[ts(type = "Record<string, unknown>")]
    pub meta: Map<String, Value>,
    pub redacted: bool,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts")]
pub struct ConsoleLine {
    #[ts(type = "number")]
    pub timestamp: u64,
    pub text: String,
}

/// One HTTP exchange.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts")]
pub struct NetworkEntry {
    pub method: String,
    pub url: String,
    pub status: Option<u16>,
    #[ts(type = "Record<string, string[]>")]
    pub request_headers: Headers,
    #[ts(type = "Record<string, string[]>")]
    pub response_headers: Headers,
    pub request_body: Option<String>,
    pub request_truncated: bool,
    /// The response; `truncated` also describes it.
    pub body: Option<String>,
    pub truncated: bool,
    #[ts(type = "number")]
    pub duration_ms: u64,
}

const MAX_BODY_BYTES: usize = 16 * 1024 * 1024;

/// Bounded capture of sanitized frames, one per line.
#[derive(Debug)]
pub struct DiagnosticBody {
    limit: usize,
    pub text: String,
    pub truncated: bool,
}

impl Default for DiagnosticBody {
    fn default() -> DiagnosticBody {
        DiagnosticBody::new(MAX_BODY_BYTES)
    }
}

impl DiagnosticBody {
    pub fn new(limit: usize) -> DiagnosticBody {
        DiagnosticBody {
            limit,
            text: String::new(),
            truncated: false,
        }
    }

    pub fn add(&mut self, sanitized: &str) {
        if self.truncated {
            return;
        }
        let remaining = self.limit - self.text.len();
        if sanitized.len() < remaining {
            self.text.push_str(sanitized);
            self.text.push('\n');
            return;
        }
        self.truncated = true;
        let mut end = remaining.min(sanitized.len());
        while !sanitized.is_char_boundary(end) {
            end -= 1;
        }
        self.text.push_str(&sanitized[..end]);
    }
}

/// A protocol frame as the monitor shows it.
pub fn frame(
    sanitizer: &mut Sanitizer,
    wire: &str,
    direction: RpcDirection,
    warning: bool,
) -> RpcFrame {
    let (raw_json, redacted) = sanitizer.frame(wire);
    let value: Map<String, Value> = if warning {
        Map::new()
    } else {
        serde_json::from_str(&raw_json).unwrap_or_default()
    };
    let id = value.get("id").filter(|id| !id.is_null()).cloned();
    let method = value
        .get("method")
        .and_then(Value::as_str)
        .map(str::to_owned);
    let kind = match (warning, &method, &id) {
        (true, ..) => RpcFrameKind::Warning,
        (false, Some(_), None) => RpcFrameKind::Notification,
        (false, Some(_), Some(_)) => RpcFrameKind::Request,
        (false, None, _) => RpcFrameKind::Response,
    };
    let meta = value
        .get("params")
        .filter(|p| !p.is_null())
        .or_else(|| value.get("result"))
        .and_then(|p| p.get("_meta"))
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    RpcFrame {
        direction,
        timestamp: now_ms(),
        kind,
        paired_id: id.clone().filter(|_| kind == RpcFrameKind::Response),
        id,
        method,
        size: raw_json.len(),
        raw_json,
        meta,
        redacted,
    }
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(tag = "state", rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts")]
pub enum ConnectionStatus {
    Connecting,
    #[serde(rename_all = "camelCase")]
    Connected {
        era: NegotiatedEra,
        #[ts(type = "Record<string, unknown>")]
        server_info: Map<String, Value>,
    },
    Disconnected {
        failure: Option<McpError>,
    },
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(tag = "type", content = "data", rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpEvent")]
pub enum Event {
    Frame(RpcFrame),
    Network(NetworkEntry),
    Console(ConsoleLine),
    Status(ConnectionStatus),
    /// The monitor has new captures; fetch them.
    Monitor,
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}
