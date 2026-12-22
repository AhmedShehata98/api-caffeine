//! What the monitor keeps of a session's traffic. Ports `McpDiagnosticBuffer`,
//! `McpSessionDiagnostics`, `mcp_monitor_presentation.dart` and the monitor actions of
//! `mcp_diagnostic_providers.dart`. Everything stored here is already sanitized.
//!
//! The webview never gets the retained bodies: it asks for rows, one entry at a time, or a
//! copy. Fixtures: `migration/fixtures/mcp_8g.json`.

use std::collections::{BTreeMap, HashMap};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use super::diagnostics::{ConsoleLine, Event, NetworkEntry, RpcDirection, RpcFrame, RpcFrameKind};
use super::error::McpError;
use crate::json_format::{Json, dart_double, parse_json, print_json, with_stack_for};

pub const CAPACITY: usize = 10_000;
pub const PREVIEW_BYTES: usize = 256 * 1024;
pub const BODY_BUDGET_BYTES: usize = 64 * 1024 * 1024;
const EXPORT_TEXT_UNITS: usize = 64 * 1024;
const EXPORT_BUDGET: usize = 1024 * 1024;
const TITLE_UNITS: usize = 1024;
const PUBLISH_DELAY: Duration = Duration::from_millis(16);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpMonitorKind")]
pub enum Kind {
    Protocol,
    Network,
    Console,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpNetworkBodySide")]
pub enum Side {
    Request,
    Response,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpMonitorBody")]
pub struct Body {
    /// At most the preview size.
    pub text: String,
    #[ts(type = "number")]
    pub size: usize,
    pub truncated: bool,
    pub full_available: bool,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpMonitorEntry")]
pub struct Entry {
    #[ts(type = "number")]
    pub sequence: u64,
    pub text: String,
    #[ts(type = "number")]
    pub size: usize,
    pub truncated: bool,
    pub frame: Option<RpcFrame>,
    pub network: Option<NetworkEntry>,
    pub console: Option<ConsoleLine>,
    #[ts(type = "number | null")]
    pub paired_sequence: Option<u64>,
    #[ts(type = "number | null")]
    pub duration_ms: Option<u64>,
    pub full_available: bool,
    pub request_body: Option<Body>,
}

impl Entry {
    fn body_for(&self, side: Side) -> Body {
        match (side, &self.request_body) {
            (Side::Request, Some(body)) => body.clone(),
            _ => Body {
                text: self.text.clone(),
                size: self.size,
                truncated: self.truncated,
                full_available: self.full_available,
            },
        }
    }
}

/// The search box and the two protocol drop-downs.
#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpMonitorFilter")]
pub struct Filter {
    pub text: String,
    pub direction: Option<RpcDirection>,
    pub frame_kind: Option<RpcFrameKind>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpMonitorRowNetwork")]
pub struct RowNetwork {
    pub status: Option<u16>,
    #[ts(type = "number")]
    pub duration_ms: u64,
}

/// One line of the list: enough to draw it, nothing of the body.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpMonitorRow")]
pub struct Row {
    #[ts(type = "number")]
    pub sequence: u64,
    pub title: String,
    #[ts(type = "number | null")]
    pub timestamp: Option<u64>,
    pub frame_kind: Option<RpcFrameKind>,
    pub network: Option<RowNetwork>,
    #[ts(type = "number | null")]
    pub duration_ms: Option<u64>,
    #[ts(type = "number | null")]
    pub paired_sequence: Option<u64>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpMonitorSnapshot")]
pub struct Snapshot {
    pub rows: Vec<Row>,
    #[ts(type = "number")]
    pub total: usize,
    #[ts(type = "number")]
    pub dropped: u64,
}

fn unavailable() -> McpError {
    McpError::invalid("This diagnostic body is no longer retained.")
}

fn stale() -> McpError {
    McpError::invalid("This diagnostic session is no longer active.")
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
enum IdKey {
    Text(String),
    Int(i64),
}

/// Only text and integer ids pair; a float id never does.
fn id_key(id: &Option<Value>) -> Option<IdKey> {
    match id.as_ref()? {
        Value::String(text) => Some(IdKey::Text(text.clone())),
        Value::Number(number) => number.as_i64().map(IdKey::Int),
        _ => None,
    }
}

fn opposite(direction: RpcDirection) -> RpcDirection {
    match direction {
        RpcDirection::Incoming => RpcDirection::Outgoing,
        RpcDirection::Outgoing => RpcDirection::Incoming,
    }
}

/// The preview ends on a code point boundary.
fn preview(text: &str, limit: usize) -> String {
    if text.len() <= limit {
        return text.to_owned();
    }
    let mut end = limit;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    text[..end].to_owned()
}

/// One kind of capture, newest last, with a bounded memory footprint.
pub struct Buffer {
    capacity: usize,
    preview_bytes: usize,
    body_budget: usize,
    entries: BTreeMap<u64, Entry>,
    full: HashMap<u64, String>,
    requests: HashMap<u64, String>,
    pending: HashMap<(RpcDirection, IdKey), u64>,
    next: u64,
    bytes: usize,
    epoch: u64,
    pub dropped: u64,
}

impl Default for Buffer {
    fn default() -> Buffer {
        Buffer::new(CAPACITY, PREVIEW_BYTES, BODY_BUDGET_BYTES)
    }
}

impl Buffer {
    pub fn new(capacity: usize, preview_bytes: usize, body_budget: usize) -> Buffer {
        assert!(capacity > 0 && preview_bytes > 0 && body_budget > 0);
        Buffer {
            capacity,
            preview_bytes,
            body_budget,
            entries: BTreeMap::new(),
            full: HashMap::new(),
            requests: HashMap::new(),
            pending: HashMap::new(),
            next: 0,
            bytes: 0,
            epoch: 0,
            dropped: 0,
        }
    }

    pub fn entries(&self) -> impl Iterator<Item = &Entry> {
        self.entries.values()
    }

    pub fn retained_body_bytes(&self) -> usize {
        self.bytes
    }

    pub fn add_frame(&mut self, frame: RpcFrame) {
        let text = frame.raw_json.clone();
        self.add(text, Some(frame), None, None);
    }

    pub fn add_network(&mut self, entry: NetworkEntry) {
        let text = entry.body.clone().unwrap_or_default();
        self.add(text, None, Some(entry), None);
    }

    pub fn add_console(&mut self, line: ConsoleLine) {
        let text = line.text.clone();
        self.add(text, None, None, Some(line));
    }

    fn add(
        &mut self,
        text: String,
        frame: Option<RpcFrame>,
        network: Option<NetworkEntry>,
        console: Option<ConsoleLine>,
    ) {
        let request = network
            .as_ref()
            .and_then(|n| n.request_body.clone())
            .unwrap_or_default();
        let retained = text.len() + request.len();
        if retained > self.body_budget {
            self.dropped += 1;
            return;
        }
        let truncated = text.len() > self.preview_bytes;
        let shown = preview(&text, self.preview_bytes);
        let request_shown = preview(&request, self.preview_bytes);
        let request_truncated = request.len() > self.preview_bytes
            || network.as_ref().is_some_and(|n| n.request_truncated);
        let sequence = self.next;
        self.next += 1;
        let response_cut = network.as_ref().is_some_and(|n| n.truncated);
        let request_body = network.as_ref().map(|n| Body {
            text: request_shown.clone(),
            size: request.len(),
            truncated: request_truncated,
            full_available: !n.request_truncated,
        });
        let mut entry = Entry {
            sequence,
            text: shown.clone(),
            size: text.len(),
            truncated: truncated || response_cut,
            full_available: !response_cut,
            request_body,
            paired_sequence: None,
            duration_ms: None,
            frame: frame.clone().map(|f| RpcFrame {
                raw_json: shown.clone(),
                ..f
            }),
            network: network.map(|n| NetworkEntry {
                body: Some(shown.clone()),
                truncated: truncated || n.truncated,
                request_body: Some(request_shown),
                request_truncated,
                ..n
            }),
            console: console.map(|c| ConsoleLine {
                text: shown.clone(),
                ..c
            }),
        };
        while self.entries.len() >= self.capacity || self.bytes + retained > self.body_budget {
            self.evict();
        }
        if let Some(frame) = &frame {
            self.pair(frame, sequence, &mut entry);
        }
        self.entries.insert(sequence, entry);
        self.full.insert(sequence, text);
        if self.entries[&sequence].network.is_some() {
            self.requests.insert(sequence, request);
        }
        self.bytes += retained;
    }

    /// A request waits for the response with the same id from the other side.
    fn pair(&mut self, frame: &RpcFrame, sequence: u64, entry: &mut Entry) {
        let Some(key) = id_key(&frame.id) else {
            return;
        };
        match frame.kind {
            RpcFrameKind::Request => {
                self.pending.insert((frame.direction, key), sequence);
            }
            RpcFrameKind::Response => {
                let Some(request_sequence) = self.pending.remove(&(opposite(frame.direction), key))
                else {
                    return;
                };
                let Some(request) = self.entries.get_mut(&request_sequence) else {
                    return;
                };
                let started = request.frame.as_ref().map_or(0, |f| f.timestamp);
                let elapsed = frame.timestamp.saturating_sub(started);
                request.paired_sequence = Some(sequence);
                request.duration_ms = Some(elapsed);
                entry.paired_sequence = Some(request_sequence);
                entry.duration_ms = Some(elapsed);
            }
            _ => {}
        }
    }

    fn evict(&mut self) {
        let Some((sequence, first)) = self.entries.pop_first() else {
            return;
        };
        if let Some(partner) = first.paired_sequence.and_then(|p| self.entries.get_mut(&p)) {
            partner.paired_sequence = None;
            partner.duration_ms = None;
        }
        self.full.remove(&sequence);
        self.requests.remove(&sequence);
        let request = first.request_body.as_ref().map_or(0, |b| b.size);
        self.bytes = self.bytes.saturating_sub(first.size + request);
        if let Some(frame) = &first.frame
            && let Some(key) = id_key(&frame.id)
        {
            let key = (frame.direction, key);
            if self.pending.get(&key) == Some(&sequence) {
                self.pending.remove(&key);
            }
        }
        self.dropped += 1;
    }

    /// The sanitized text, whole.
    pub fn copy_text(&self, sequence: u64, side: Side) -> Result<String, McpError> {
        match side {
            Side::Request => self.requests.get(&sequence),
            Side::Response => self.full.get(&sequence),
        }
        .cloned()
        .ok_or_else(unavailable)
    }

    /// The text to parse for `load_full`, or the reason there is none.
    fn full_text(&self, sequence: u64, side: Side) -> Result<(String, bool, u64), McpError> {
        let entry = self.entries.get(&sequence);
        if entry.is_some_and(|e| !e.body_for(side).full_available) {
            return Err(McpError::invalid(
                "The transport retained only a partial body.",
            ));
        }
        let text = self.copy_text(sequence, side)?;
        let event_stream = side == Side::Response
            && entry.and_then(|e| e.network.as_ref()).is_some_and(|n| {
                n.response_headers.iter().any(|(name, values)| {
                    name.eq_ignore_ascii_case("content-type")
                        && values.iter().any(|value| is_event_stream(value))
                })
            });
        Ok((text, event_stream, self.epoch))
    }

    pub fn clear(&mut self) {
        self.epoch += 1;
        self.entries.clear();
        self.full.clear();
        self.requests.clear();
        self.pending.clear();
        self.bytes = 0;
        self.dropped = 0;
    }
}

fn is_event_stream(value: &str) -> bool {
    value
        .split(';')
        .next()
        .is_some_and(|kind| kind.trim().to_lowercase() == "text/event-stream")
}

/// Network event-stream captures hold sanitized JSON data frames, not SSE envelopes. A frame
/// can span lines and contain brackets inside strings.
fn decode_captured_frames(text: &str) -> Option<Vec<Json>> {
    let bytes = text.as_bytes();
    let mut frames = Vec::new();
    let (mut start, mut depth) = (None, 0usize);
    let (mut quoted, mut escaped) = (false, false);
    for (index, &unit) in bytes.iter().enumerate() {
        if start.is_none() {
            if matches!(unit, b' ' | b'\t' | b'\n' | b'\r') {
                continue;
            }
            if unit != b'{' {
                return None;
            }
            start = Some(index);
        }
        if quoted {
            if escaped {
                escaped = false;
            } else if unit == b'\\' {
                escaped = true;
            } else if unit == b'"' {
                quoted = false;
            }
        } else if unit == b'"' {
            quoted = true;
        } else if unit == b'{' || unit == b'[' {
            depth += 1;
        } else if unit == b'}' || unit == b']' {
            depth = depth.saturating_sub(1);
            if depth == 0 {
                frames.push(parse_json(&text[start?..=index])?);
                start = None;
            }
        }
    }
    start.is_none().then_some(frames)
}

/// The parsed body, printed with two-space indents.
fn format_body(text: &str, event_stream: bool) -> Result<String, McpError> {
    let invalid = || McpError::invalid("This diagnostic body is not valid JSON.");
    let cannot = || McpError::unexpected("Could not format this diagnostic body.");
    let printed = with_stack_for(text, || {
        let value = if event_stream {
            Json::Array(decode_captured_frames(text)?)
        } else {
            parse_json(text)?
        };
        Some(print_json(&value))
    })
    .ok_or_else(invalid)?;
    printed.ok_or_else(cannot)
}

// ---- titles and filters ------------------------------------------------------------------

/// The first `units` UTF-16 code units; a pair cut in two is dropped.
fn utf16_prefix(text: &str, units: usize) -> String {
    let mut count = 0;
    let mut end = 0;
    for (at, c) in text.char_indices() {
        count += c.len_utf16();
        if count > units {
            break;
        }
        end = at + c.len_utf8();
    }
    text[..end].to_owned()
}

fn kind_name(kind: RpcFrameKind) -> &'static str {
    match kind {
        RpcFrameKind::Request => "request",
        RpcFrameKind::Response => "response",
        RpcFrameKind::Notification => "notification",
        RpcFrameKind::Warning => "warning",
    }
}

/// `jsonEncode` of an id.
fn encode_id(id: &Value) -> String {
    match id {
        Value::Number(n) if n.is_i64() => n.to_string(),
        Value::Number(n) => n.as_f64().map_or_else(|| n.to_string(), dart_double),
        other => serde_json::to_string(other).unwrap_or_default(),
    }
}

pub fn title(entry: &Entry) -> String {
    if let Some(frame) = &entry.frame {
        if frame.kind == RpcFrameKind::Warning {
            return "Protocol warning: non-JSON or malformed stdout".to_owned();
        }
        let arrow = match frame.direction {
            RpcDirection::Outgoing => '→',
            RpcDirection::Incoming => '←',
        };
        let name = frame
            .method
            .as_deref()
            .unwrap_or_else(|| kind_name(frame.kind));
        let id = frame
            .id
            .as_ref()
            .map_or_else(String::new, |id| format!(" · id {}", encode_id(id)));
        return format!("{arrow} {name}{id}");
    }
    if let Some(network) = &entry.network {
        return format!("{} {}", network.method, network.url);
    }
    let shown = utf16_prefix(&entry.text, TITLE_UNITS);
    shown.split('\n').next().unwrap_or_default().to_owned()
}

pub fn matches(entry: &Entry, filter: &Filter) -> bool {
    if filter
        .direction
        .is_some_and(|d| entry.frame.as_ref().map(|f| f.direction) != Some(d))
    {
        return false;
    }
    if filter
        .frame_kind
        .is_some_and(|k| entry.frame.as_ref().map(|f| f.kind) != Some(k))
    {
        return false;
    }
    if filter.text.is_empty() {
        return true;
    }
    // Metadata only, never every retained body.
    let shown = utf16_prefix(&title(entry), TITLE_UNITS);
    shown.to_lowercase().contains(&filter.text.to_lowercase())
}

fn row(entry: &Entry) -> Row {
    Row {
        sequence: entry.sequence,
        title: title(entry),
        timestamp: entry
            .frame
            .as_ref()
            .map(|f| f.timestamp)
            .or_else(|| entry.console.as_ref().map(|c| c.timestamp)),
        frame_kind: entry.frame.as_ref().map(|f| f.kind),
        network: entry.network.as_ref().map(|n| RowNetwork {
            status: n.status,
            duration_ms: n.duration_ms,
        }),
        duration_ms: entry.duration_ms,
        paired_sequence: entry.paired_sequence,
    }
}

/// A header value the sanitizer wrapped in base64.
pub fn header_display(value: &str) -> String {
    use base64::Engine;
    let Some(inner) = value
        .strip_prefix("=?base64?")
        .and_then(|rest| rest.strip_suffix("?="))
    else {
        return value.to_owned();
    };
    base64::engine::general_purpose::STANDARD
        .decode(inner)
        .ok()
        .and_then(|bytes| String::from_utf8(bytes).ok())
        .unwrap_or_else(|| value.to_owned())
}

// ---- export ------------------------------------------------------------------------------

fn text_json(text: &str) -> Json {
    Json::Str(text.encode_utf16().collect())
}

fn opt_text(text: &Option<String>) -> Json {
    text.as_deref().map_or(Json::Null, text_json)
}

fn object(members: Vec<(&str, Json)>) -> Json {
    Json::Object(
        members
            .into_iter()
            .map(|(key, value)| (key.encode_utf16().collect(), value))
            .collect(),
    )
}

fn int(value: u64) -> Json {
    Json::Int(i64::try_from(value).unwrap_or(i64::MAX))
}

fn value_json(value: &Value) -> Json {
    match value {
        Value::Null => Json::Null,
        Value::Bool(b) => Json::Bool(*b),
        Value::Number(n) => n
            .as_i64()
            .map(Json::Int)
            .unwrap_or_else(|| Json::Double(n.as_f64().unwrap_or(0.0))),
        Value::String(s) => text_json(s),
        Value::Array(items) => Json::Array(items.iter().map(value_json).collect()),
        Value::Object(map) => Json::Object(
            map.iter()
                .map(|(key, value)| (key.encode_utf16().collect(), value_json(value)))
                .collect(),
        ),
    }
}

/// `DateTime.toUtc().toIso8601String()`.
pub fn iso_time(millis: u64) -> String {
    let days = (millis / 86_400_000) as i64;
    let rest = millis % 86_400_000;
    // Days since 1970-01-01 to a calendar date (proleptic Gregorian).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let day_of_era = z.rem_euclid(146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let shifted = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * shifted + 2) / 5 + 1;
    let month = if shifted < 10 {
        shifted + 3
    } else {
        shifted - 9
    };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        rest / 3_600_000,
        rest / 60_000 % 60,
        rest / 1000 % 60,
        rest % 1000
    )
}

fn headers_json(headers: &BTreeMap<String, Vec<String>>) -> Json {
    Json::Object(
        headers
            .iter()
            .map(|(name, values)| {
                (
                    name.encode_utf16().collect(),
                    Json::Array(values.iter().map(|v| text_json(v)).collect()),
                )
            })
            .collect(),
    )
}

fn frame_json(frame: &RpcFrame) -> Json {
    object(vec![
        (
            "direction",
            text_json(match frame.direction {
                RpcDirection::Incoming => "incoming",
                RpcDirection::Outgoing => "outgoing",
            }),
        ),
        ("timestamp", text_json(&iso_time(frame.timestamp))),
        ("kind", text_json(kind_name(frame.kind))),
        ("id", frame.id.as_ref().map_or(Json::Null, value_json)),
        ("method", opt_text(&frame.method)),
        ("raw_json", text_json(&frame.raw_json)),
        ("size", int(frame.size as u64)),
        (
            "paired_id",
            frame.paired_id.as_ref().map_or(Json::Null, value_json),
        ),
        ("meta", value_json(&Value::Object(frame.meta.clone()))),
        ("redacted", Json::Bool(frame.redacted)),
    ])
}

fn network_json(network: &NetworkEntry) -> Json {
    object(vec![
        ("method", text_json(&network.method)),
        ("url", text_json(&network.url)),
        (
            "status",
            network.status.map_or(Json::Null, |s| Json::Int(s.into())),
        ),
        ("request_headers", headers_json(&network.request_headers)),
        ("response_headers", headers_json(&network.response_headers)),
        ("request_body", opt_text(&network.request_body)),
        ("request_truncated", Json::Bool(network.request_truncated)),
        ("body", opt_text(&network.body)),
        ("truncated", Json::Bool(network.truncated)),
        // A Dart `Duration` serializes as microseconds.
        ("duration", int(network.duration_ms.saturating_mul(1000))),
    ])
}

fn console_json(line: &ConsoleLine) -> Json {
    object(vec![
        ("timestamp", text_json(&iso_time(line.timestamp))),
        ("text", text_json(&line.text)),
    ])
}

fn kind_label(kind: Kind) -> &'static str {
    match kind {
        Kind::Protocol => "protocol",
        Kind::Network => "network",
        Kind::Console => "console",
    }
}

// ---- one session's monitor ---------------------------------------------------------------

struct Buffers {
    protocol: Buffer,
    network: Buffer,
    console: Buffer,
    disposed: bool,
}

impl Buffers {
    fn get(&mut self, kind: Kind) -> &mut Buffer {
        match kind {
            Kind::Protocol => &mut self.protocol,
            Kind::Network => &mut self.network,
            Kind::Console => &mut self.console,
        }
    }
}

type Tick = Arc<dyn Fn() + Send + Sync>;

/// Three buffers for one connection. It subscribes from the transport's first byte, so the
/// handshake and the startup output are kept too.
pub struct Monitor {
    buffers: Mutex<Buffers>,
    waiting: AtomicBool,
    tick: Tick,
}

impl Monitor {
    pub fn new(tick: Tick) -> Arc<Monitor> {
        Monitor::with_buffers(
            tick,
            Buffer::default(),
            Buffer::default(),
            Buffer::default(),
        )
    }

    pub fn with_buffers(
        tick: Tick,
        protocol: Buffer,
        network: Buffer,
        console: Buffer,
    ) -> Arc<Monitor> {
        Arc::new(Monitor {
            buffers: Mutex::new(Buffers {
                protocol,
                network,
                console,
                disposed: false,
            }),
            waiting: AtomicBool::new(false),
            tick,
        })
    }

    fn lock(&self) -> MutexGuard<'_, Buffers> {
        self.buffers
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// Takes what a session reports. Status events are not the monitor's.
    pub fn add(self: &Arc<Self>, event: Event) {
        {
            let mut buffers = self.lock();
            if buffers.disposed {
                return;
            }
            match event {
                Event::Frame(frame) => buffers.protocol.add_frame(frame),
                Event::Network(entry) => buffers.network.add_network(entry),
                Event::Console(line) => buffers.console.add_console(line),
                Event::Status(_) | Event::Monitor => return,
            }
        }
        self.publish();
    }

    /// At most one tick per frame, however fast the traffic.
    fn publish(self: &Arc<Self>) {
        if self.waiting.swap(true, Ordering::AcqRel) {
            return;
        }
        let monitor = self.clone();
        let fire = move || {
            monitor.waiting.store(false, Ordering::Release);
            if !monitor.lock().disposed {
                (monitor.tick)();
            }
        };
        match tokio::runtime::Handle::try_current() {
            Ok(runtime) => {
                runtime.spawn(async move {
                    tokio::time::sleep(PUBLISH_DELAY).await;
                    fire();
                });
            }
            Err(_) => fire(),
        }
    }

    pub fn snapshot(&self, kind: Kind, filter: &Filter) -> Snapshot {
        let mut buffers = self.lock();
        let buffer = buffers.get(kind);
        let rows = buffer
            .entries()
            .filter(|entry| matches(entry, filter))
            .map(row)
            .collect();
        Snapshot {
            rows,
            total: buffer.entries.len(),
            dropped: buffer.dropped,
        }
    }

    pub fn entry(&self, kind: Kind, sequence: u64) -> Option<Entry> {
        self.lock().get(kind).entries.get(&sequence).cloned()
    }

    pub fn copy(&self, kind: Kind, sequence: u64, side: Side) -> Result<String, McpError> {
        let mut buffers = self.lock();
        if buffers.disposed {
            return Err(unavailable());
        }
        buffers.get(kind).copy_text(sequence, side)
    }

    pub fn clear(&self, kind: Kind) {
        {
            let mut buffers = self.lock();
            if buffers.disposed {
                return;
            }
            buffers.get(kind).clear();
        }
        // The list should show the empty state now, not a frame later.
        (self.tick)();
    }

    /// Console lines and warnings come back as they are; the rest is parsed and printed.
    pub fn load_full(&self, kind: Kind, sequence: u64, side: Side) -> Result<String, McpError> {
        let (text, event_stream, epoch) = {
            let mut buffers = self.lock();
            if buffers.disposed {
                return Err(stale());
            }
            let buffer = buffers.get(kind);
            let warning = buffer
                .entries
                .get(&sequence)
                .and_then(|e| e.frame.as_ref())
                .is_some_and(|f| f.kind == RpcFrameKind::Warning);
            if kind == Kind::Console || warning {
                return buffer.copy_text(sequence, Side::Response);
            }
            buffer.full_text(sequence, side)?
        };
        let formatted = format_body(&text, event_stream)?;
        // A clear while this ran invalidates the answer.
        let mut buffers = self.lock();
        let buffer = buffers.get(kind);
        if buffer.epoch != epoch || !buffer.full.contains_key(&sequence) {
            return Err(unavailable());
        }
        Ok(formatted)
    }

    /// The filtered captures as indented JSON. Refuses more than 1 MiB.
    pub fn export(&self, kind: Kind, filter: &Filter) -> Result<String, McpError> {
        let records = {
            let mut buffers = self.lock();
            if buffers.disposed {
                return Err(stale());
            }
            let buffer = buffers.get(kind);
            let mut budget = 0usize;
            let mut records = Vec::new();
            for entry in buffer.entries().filter(|e| matches(e, filter)) {
                let units: Vec<u16> = entry.text.encode_utf16().collect();
                let shown = units.len().min(EXPORT_TEXT_UNITS);
                budget += shown * 4;
                if budget > EXPORT_BUDGET {
                    return Err(McpError::invalid(
                        "The filtered export exceeds 1 MiB. Narrow the filter and try again.",
                    ));
                }
                records.push(object(vec![
                    ("sequence", int(entry.sequence)),
                    ("text", Json::Str(units[..shown].to_vec())),
                    ("frame", entry.frame.as_ref().map_or(Json::Null, frame_json)),
                    (
                        "network",
                        entry.network.as_ref().map_or(Json::Null, network_json),
                    ),
                    (
                        "console",
                        entry.console.as_ref().map_or(Json::Null, console_json),
                    ),
                    (
                        "truncated",
                        Json::Bool(entry.truncated || units.len() > shown),
                    ),
                ]));
            }
            records
        };
        let document = object(vec![
            ("monitor", text_json(kind_label(kind))),
            ("captures", Json::Array(records)),
        ]);
        print_json(&document).ok_or_else(|| McpError::unexpected("Could not format this export."))
    }

    /// Frees every retained body. Later reads find nothing.
    pub fn dispose(&self) {
        let mut buffers = self.lock();
        buffers.disposed = true;
        for kind in [Kind::Protocol, Kind::Network, Kind::Console] {
            buffers.get(kind).clear();
        }
    }
}
