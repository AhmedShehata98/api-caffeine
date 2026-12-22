//! Streamable HTTP and the deprecated HTTP+SSE transport. Ports
//! `McpHttpConnectionRepository`.
//!
//! As in `stdio`, the webview owns the account and project boundary.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde_json::{Map, Value, json};
use tokio::sync::{OnceCell, oneshot};
use tokio::task::JoinHandle;
use tokio::time::{sleep, timeout};
use tokio_util::sync::CancellationToken;
use url::Url;

use super::diagnostics::{
    ConnectionStatus, ConsoleLine, DiagnosticBody, Event, NegotiatedEra, NetworkEntry,
    RpcDirection, frame, now_ms,
};
use super::error::McpError;
use super::negotiation::{LEGACY_VERSIONS, STABLE_VERSION, unsupported};
use super::sanitizer::{Headers, Sanitizer};
use super::sse::{SseEvent, SseParser};
use super::stdio::{MAX_FRAME_BYTES, Sink};

type Reply = Result<Map<String, Value>, McpError>;
type RequestHeaders = BTreeMap<String, String>;

const MAX_SAFE_INTEGER: i64 = 9_007_199_254_740_991;
/// Never taken from the server's saved headers.
const RESERVED: [&str; 7] = [
    "mcp-session-id",
    "mcp-protocol-version",
    "last-event-id",
    "mcp-method",
    "mcp-name",
    "content-type",
    "accept",
];

fn cancelled() -> McpError {
    McpError::unreachable("Request cancelled because the MCP session closed.")
}

fn unreachable() -> McpError {
    McpError::unreachable("Cannot reach the MCP server.")
}

fn timed_out() -> McpError {
    McpError::unreachable("MCP request timed out.")
}

fn stream_lost() -> McpError {
    McpError::unreachable("Stream lost. Retry with a new request ID.")
}

fn old_stream_lost() -> McpError {
    McpError::unreachable("Deprecated SSE stream lost. Reconnect to continue.")
}

fn cleanup_failed() -> McpError {
    McpError::unexpected("MCP HTTP operations did not finish cleanup.")
}

/// 401, 403 and 404 end the session.
fn ends_session(status: u16) -> bool {
    matches!(status, 401 | 403 | 404)
}

fn status_failure(status: u16, headers: &Headers) -> McpError {
    let retry_after = headers.get("retry-after").and_then(|v| v.first());
    McpError::http(status, retry_after.map(String::as_str))
}

fn response_headers(response: &reqwest::Response) -> Headers {
    let mut headers = Headers::new();
    for (name, value) in response.headers() {
        headers
            .entry(name.as_str().to_owned())
            .or_default()
            .push(String::from_utf8_lossy(value.as_bytes()).into_owned());
    }
    headers
}

fn single<'a>(headers: &'a Headers, name: &str) -> Option<&'a str> {
    headers
        .get(name)
        .and_then(|v| v.first())
        .map(String::as_str)
}

fn content_type(headers: &Headers) -> String {
    let value = single(headers, "content-type").unwrap_or_default();
    let kind = value.split(';').next().unwrap_or_default();
    kind.trim().to_lowercase()
}

fn as_lists(headers: &RequestHeaders) -> Headers {
    headers
        .iter()
        .map(|(k, v)| (k.clone(), vec![v.clone()]))
        .collect()
}

fn sentinel(value: &str) -> String {
    format!("=?base64?{}?=", STANDARD.encode(value))
}

/// A method or name as a header value.
fn encode_header(value: &str) -> String {
    let plain = !value.is_empty()
        && value.trim() == value
        && !value.starts_with("=?base64?")
        && value.bytes().all(|b| b == b'\t' || (32..=126).contains(&b));
    if plain {
        value.to_owned()
    } else {
        sentinel(value)
    }
}

/// A tool argument the server asked to see in a header.
struct HeaderParameter {
    path: Vec<String>,
    name: String,
    kind: String,
}

fn parameter_value(value: &Value, kind: &str) -> Option<String> {
    let text = match (kind, value) {
        ("string", Value::String(text)) => text.clone(),
        ("boolean", Value::Bool(flag)) => flag.to_string(),
        ("integer", number) => number
            .as_i64()
            .filter(|n| (-MAX_SAFE_INTEGER..=MAX_SAFE_INTEGER).contains(n))?
            .to_string(),
        _ => return None,
    };
    let edge = |c: char| c == ' ' || c == '\t';
    let plain = !text.starts_with(edge)
        && !text.ends_with(edge)
        && text.bytes().all(|b| (32..=126).contains(&b))
        && !(text.starts_with("=?base64?") && text.ends_with("?="));
    Some(if plain { text } else { sentinel(&text) })
}

/// False when the tool's `x-mcp-header` annotations are invalid.
fn header_parameters(
    schema: &Map<String, Value>,
    path: &mut Vec<String>,
    found: &mut Vec<HeaderParameter>,
    names: &mut HashSet<String>,
) -> bool {
    let Some(properties) = schema.get("properties").and_then(Value::as_object) else {
        return true;
    };
    for (key, property) in properties {
        let Some(property) = property.as_object() else {
            continue;
        };
        path.push(key.clone());
        if let Some(header) = property.get("x-mcp-header") {
            let token = |b: u8| b.is_ascii_alphanumeric() || b"!#$%&'*+.^_`|~-".contains(&b);
            let name = header
                .as_str()
                .filter(|h| !h.is_empty() && h.bytes().all(token));
            let kind = property
                .get("type")
                .and_then(Value::as_str)
                .filter(|k| matches!(*k, "string" | "integer" | "boolean"));
            let (Some(name), Some(kind)) = (name, kind) else {
                return false;
            };
            if !names.insert(name.to_lowercase()) {
                return false;
            }
            found.push(HeaderParameter {
                path: path.clone(),
                name: name.to_owned(),
                kind: kind.to_owned(),
            });
        }
        let valid = header_parameters(property, path, found, names);
        path.pop();
        if !valid {
            return false;
        }
    }
    true
}

/// What a response is matched against.
struct Operation {
    id: Option<Value>,
    method: String,
    list_continuation: bool,
}

/// One HTTP exchange, recorded when it ends however it ends.
struct Capture {
    method: &'static str,
    url: Url,
    request_headers: RequestHeaders,
    wire: Option<String>,
    status: Option<u16>,
    response_headers: Headers,
    body: DiagnosticBody,
    started: Instant,
}

impl Capture {
    fn new(
        method: &'static str,
        url: &Url,
        request_headers: RequestHeaders,
        wire: Option<String>,
    ) -> Capture {
        Capture {
            method,
            url: url.clone(),
            request_headers,
            wire,
            status: None,
            response_headers: Headers::new(),
            body: DiagnosticBody::default(),
            started: Instant::now(),
        }
    }
}

/// A call waiting for the deprecated event stream to answer it.
struct Waiting {
    method: String,
    id: Value,
    reply: oneshot::Sender<Reply>,
}

#[derive(Default)]
struct State {
    /// Every ID ever sent; none is used twice.
    issued: HashSet<String>,
    next_id: u64,
    version: Option<String>,
    era: Option<NegotiatedEra>,
    initialized: bool,
    session_id: Option<String>,
    closing: bool,
    terminal: Option<McpError>,
    disconnected: bool,
    server_info: Map<String, Value>,
    sanitizer: Sanitizer,
    tool_headers: HashMap<String, Vec<HeaderParameter>>,
    endpoint: Option<Url>,
    waiting: HashMap<String, Waiting>,
    notifications_attempted: bool,
    listener: Option<(CancellationToken, JoinHandle<()>)>,
}

pub struct Options {
    pub url: Url,
    pub proxy: Option<Url>,
    /// The server's saved headers, secrets filled in.
    pub headers: BTreeMap<String, String>,
    pub secrets: Vec<String>,
    pub timeout: Duration,
    pub client_version: String,
    pub deprecated_sse: bool,
    /// Legacy servers may push messages on an optional `GET` stream.
    pub listen_for_notifications: bool,
}

struct Inner {
    state: Mutex<State>,
    client: reqwest::Client,
    url: Url,
    headers: RequestHeaders,
    sink: Sink,
    stop: CancellationToken,
    closed: OnceCell<Result<(), McpError>>,
    timeout: Duration,
    client_version: String,
    deprecated: bool,
    listen: bool,
}

pub struct Session {
    inner: Arc<Inner>,
}

impl Drop for Session {
    fn drop(&mut self) {
        let inner = self.inner.clone();
        inner.state().closing = true;
        inner.stop.cancel();
        if let Ok(runtime) = tokio::runtime::Handle::try_current() {
            runtime.spawn(async move { inner.close().await });
        }
    }
}

fn client(options: &Options) -> Option<reqwest::Client> {
    let mut builder = reqwest::Client::builder()
        .http1_only()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(options.timeout)
        // Only the proxy chosen at resolve time; reqwest's own lookup is off.
        .no_proxy();
    if let Some(proxy) = &options.proxy {
        let decode = crate::request::percent_decode;
        let mut through = reqwest::Proxy::all(proxy.as_str()).ok()?;
        if !proxy.username().is_empty() || proxy.password().is_some() {
            through = through.basic_auth(
                &decode(proxy.username())?,
                &decode(proxy.password().unwrap_or_default())?,
            );
        }
        builder = builder.proxy(through);
    }
    builder.build().ok()
}

impl Session {
    /// Must run inside a tokio runtime. The deprecated transport also opens its
    /// event stream here and waits for the server to announce where to post.
    pub async fn open(options: Options, sink: Sink) -> Result<Session, McpError> {
        let failed = || McpError::unreachable("Could not configure the MCP HTTP client.");
        let client = client(&options).ok_or_else(failed)?;
        let headers: RequestHeaders = options
            .headers
            .iter()
            .map(|(k, v)| (k.to_lowercase(), v.clone()))
            .collect();
        let mut sanitizer = Sanitizer::new(&options.secrets);
        sanitizer.headers(&as_lists(&headers));
        let inner = Arc::new(Inner {
            state: Mutex::new(State {
                next_id: 1,
                sanitizer,
                ..State::default()
            }),
            client,
            url: options.url,
            headers,
            sink,
            stop: CancellationToken::new(),
            closed: OnceCell::new(),
            timeout: options.timeout,
            client_version: options.client_version,
            deprecated: options.deprecated_sse,
            listen: options.listen_for_notifications,
        });
        (inner.sink)(Event::Status(ConnectionStatus::Connecting));
        let session = Session { inner };
        if session.inner.deprecated
            && let Err(failure) = session.inner.open_listener().await
        {
            session.close().await?;
            return Err(failure);
        }
        Ok(session)
    }

    pub fn configure_protocol(&self, era: NegotiatedEra, version: &str) -> Result<(), McpError> {
        let server_info = {
            let mut state = self.inner.state();
            if !active(&state) {
                return Err(inactive(&state));
            }
            if self.inner.deprecated && era != NegotiatedEra::Legacy {
                return Err(McpError::invalid(
                    "Deprecated HTTP+SSE requires Legacy protocol mode.",
                ));
            }
            let valid = match era {
                NegotiatedEra::Modern => version == STABLE_VERSION,
                NegotiatedEra::Legacy => LEGACY_VERSIONS.contains(&version),
            };
            if !valid {
                return Err(unsupported("Unsupported MCP protocol version."));
            }
            state.era = Some(era);
            state.version = Some(version.to_owned());
            if era == NegotiatedEra::Modern {
                state.session_id = None;
                if let Some((listener, _)) = &state.listener {
                    listener.cancel();
                }
            }
            state.server_info.clone()
        };
        (self.inner.sink)(Event::Status(ConnectionStatus::Connected {
            era,
            server_info,
        }));
        Ok(())
    }

    pub async fn request(
        &self,
        method: &str,
        params: Map<String, Value>,
        id: Option<Value>,
        request_timeout: Option<Duration>,
    ) -> Reply {
        let id = {
            let mut state = self.inner.state();
            if !active(&state) {
                return Err(inactive(&state));
            }
            if let Some(id) = &id
                && (!(id.is_string() || id.is_i64() || id.is_u64())
                    || state.issued.contains(&id.to_string()))
            {
                return Err(McpError::invalid(
                    "Use a fresh string or integer request ID.",
                ));
            }
            while state.issued.contains(&state.next_id.to_string()) {
                state.next_id += 1;
            }
            let id = id.unwrap_or_else(|| {
                state.next_id += 1;
                Value::from(state.next_id - 1)
            });
            state.issued.insert(id.to_string());
            id
        };
        let duration = request_timeout.unwrap_or(self.inner.timeout);
        self.inner.run(method, params, Some(id), duration).await
    }

    pub async fn notify(&self, method: &str, params: Map<String, Value>) -> Result<(), McpError> {
        let initialized = method == "notifications/initialized";
        if initialized && self.inner.state().era != Some(NegotiatedEra::Legacy) {
            return Err(McpError::invalid(
                "Initialize a legacy session before sending initialized.",
            ));
        }
        self.inner
            .run(method, params, None, self.inner.timeout)
            .await?;
        if !initialized {
            return Ok(());
        }
        let open = {
            let mut state = self.inner.state();
            if !active(&state) {
                return Err(inactive(&state));
            }
            state.initialized = true;
            !self.inner.deprecated && self.inner.listen && !state.notifications_attempted
        };
        if open {
            self.inner.open_listener().await
        } else {
            Ok(())
        }
    }

    /// Cancels pending calls and ends a legacy server session.
    pub async fn close(&self) -> Result<(), McpError> {
        self.inner.clone().close().await
    }
}

fn active(state: &State) -> bool {
    !state.closing && state.terminal.is_none()
}

fn inactive(state: &State) -> McpError {
    state.terminal.clone().unwrap_or_else(cancelled)
}

fn allowed(state: &State, method: &str, deprecated: bool) -> bool {
    if deprecated && method == "server/discover" {
        return false;
    }
    let handshake = method == "initialize" || method == "server/discover";
    match state.era {
        None => handshake,
        Some(era) => !handshake && (era == NegotiatedEra::Modern || state.initialized),
    }
}

impl Inner {
    fn state(&self) -> MutexGuard<'_, State> {
        // A panic while holding it leaves plain data; keep going and clean up.
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn inactive(&self) -> McpError {
        inactive(&self.state())
    }

    fn active(&self) -> bool {
        active(&self.state())
    }

    fn with_meta(&self, state: &State, method: &str, mut params: Map<String, Value>) -> Value {
        if state.era == Some(NegotiatedEra::Modern) || method == "server/discover" {
            let mut meta = match params.get("_meta") {
                Some(Value::Object(meta)) => meta.clone(),
                _ => Map::new(),
            };
            meta.insert(
                "io.modelcontextprotocol/protocolVersion".into(),
                state.version.as_deref().unwrap_or(STABLE_VERSION).into(),
            );
            meta.insert(
                "io.modelcontextprotocol/clientCapabilities".into(),
                json!({}),
            );
            meta.insert(
                "io.modelcontextprotocol/clientInfo".into(),
                json!({"name": "API Caffeine", "version": self.client_version}),
            );
            params.insert("_meta".into(), Value::Object(meta));
        }
        Value::Object(params)
    }

    fn request_headers(&self, method: &str, params: &Map<String, Value>) -> RequestHeaders {
        let mut state = self.state();
        let mut headers = self.headers.clone();
        headers.retain(|k, _| !RESERVED.contains(&k.as_str()) && !k.starts_with("mcp-param-"));
        headers.insert("content-type".into(), "application/json".into());
        headers.insert(
            "accept".into(),
            "application/json, text/event-stream".into(),
        );
        let modern = state.era == Some(NegotiatedEra::Modern) || method == "server/discover";
        let version = if modern {
            Some(STABLE_VERSION.to_owned())
        } else {
            state.version.clone()
        };
        if let Some(version) = version {
            headers.insert("mcp-protocol-version".into(), version);
        }
        if !modern && let Some(id) = &state.session_id {
            headers.insert("mcp-session-id".into(), id.clone());
        }
        if modern {
            headers.insert("mcp-method".into(), encode_header(method));
            let name = match method {
                "tools/call" | "prompts/get" => params.get("name"),
                "resources/read" => params.get("uri"),
                "tasks/get" | "tasks/update" | "tasks/cancel" => params.get("taskId"),
                _ => None,
            };
            if let Some(name) = name.and_then(Value::as_str) {
                headers.insert("mcp-name".into(), encode_header(name));
            }
            let mirrored = params
                .get("name")
                .and_then(Value::as_str)
                .filter(|_| method == "tools/call")
                .and_then(|name| state.tool_headers.get(name));
            if let (Some(mirrored), Some(input)) = (mirrored, params.get("arguments")) {
                for parameter in mirrored {
                    let value = parameter.path.iter().try_fold(input, |v, k| v.get(k));
                    if let Some(text) = value.and_then(|v| parameter_value(v, &parameter.kind)) {
                        let key = format!("mcp-param-{}", parameter.name.to_lowercase());
                        headers.insert(key, text);
                    }
                }
            }
        }
        // Learn mirrored credential values before recording outgoing JSON.
        state.sanitizer.headers(&as_lists(&headers));
        headers
    }

    /// Records a frame and returns its sanitized text.
    fn record(&self, wire: &str, direction: RpcDirection, warning: bool) -> String {
        let frame = {
            let mut state = self.state();
            if state.closing {
                return String::new();
            }
            frame(&mut state.sanitizer, wire, direction, warning)
        };
        let text = frame.raw_json.clone();
        (self.sink)(Event::Frame(frame));
        text
    }

    fn console(&self, message: &str) {
        if !self.state().closing {
            (self.sink)(Event::Console(ConsoleLine {
                timestamp: now_ms(),
                text: message.to_owned(),
            }));
        }
    }

    /// Always emits, so that the `DELETE` sent while closing is visible.
    fn publish(&self, capture: Capture) {
        let entry = {
            let mut state = self.state();
            let sanitizer = &mut state.sanitizer;
            let mut request = DiagnosticBody::default();
            if let Some(wire) = &capture.wire {
                request.add(&sanitizer.frame(wire).0);
            }
            NetworkEntry {
                method: capture.method.to_owned(),
                url: sanitizer.text(capture.url.as_str()),
                status: capture.status,
                request_headers: sanitizer.headers(&as_lists(&capture.request_headers)),
                response_headers: sanitizer.headers(&capture.response_headers),
                request_truncated: request.truncated,
                request_body: capture.wire.is_some().then_some(request.text),
                truncated: capture.body.truncated,
                body: (capture.method != "DELETE").then_some(capture.body.text),
                duration_ms: capture.started.elapsed().as_millis() as u64,
            }
        };
        (self.sink)(Event::Network(entry));
    }

    fn commit(&self, capture: Option<Capture>) {
        if let Some(capture) = capture
            && !self.state().closing
        {
            self.publish(capture);
        }
    }

    fn disconnect(self: &Arc<Self>, failure: McpError) {
        {
            let mut state = self.state();
            if !active(&state) {
                return;
            }
            state.terminal = Some(failure.clone());
            state.disconnected = true;
        }
        (self.sink)(Event::Status(ConnectionStatus::Disconnected {
            failure: Some(failure),
        }));
        self.stop.cancel();
        let inner = self.clone();
        // The result is kept for whoever calls `close`.
        tokio::spawn(async move { inner.close().await });
    }

    async fn send(
        &self,
        method: reqwest::Method,
        url: &Url,
        headers: &RequestHeaders,
        body: Option<String>,
    ) -> Result<reqwest::Response, McpError> {
        let mut request = self.client.request(method, url.clone());
        for (name, value) in headers {
            request = request.header(name, value);
        }
        if let Some(body) = body {
            request = request.body(body);
        }
        request.send().await.map_err(|_| unreachable())
    }

    /// Sends and notes the status and headers of the answer.
    async fn exchange(
        &self,
        method: reqwest::Method,
        capture: &mut Capture,
        body: Option<String>,
    ) -> Result<reqwest::Response, McpError> {
        let response = self
            .send(method, &capture.url, &capture.request_headers, body)
            .await?;
        capture.status = Some(response.status().as_u16());
        capture.response_headers = response_headers(&response);
        // Learn response credentials before keeping frames that may echo them.
        self.state().sanitizer.headers(&capture.response_headers);
        Ok(response)
    }

    async fn run(
        self: &Arc<Self>,
        method: &str,
        params: Map<String, Value>,
        id: Option<Value>,
        duration: Duration,
    ) -> Reply {
        let (wire, operation) = {
            let state = self.state();
            if !active(&state) {
                return Err(inactive(&state));
            }
            let initialized =
                method == "notifications/initialized" && state.era == Some(NegotiatedEra::Legacy);
            if duration.is_zero()
                || method.trim().is_empty()
                || (!initialized && !allowed(&state, method, self.deprecated))
            {
                return Err(McpError::invalid(
                    "Use a positive timeout and negotiated session.",
                ));
            }
            let operation = Operation {
                id: id.clone(),
                method: method.to_owned(),
                list_continuation: method == "tools/list"
                    && params.get("cursor").is_some_and(|c| !c.is_null()),
            };
            let mut message = Map::from_iter([("jsonrpc".to_owned(), json!("2.0"))]);
            if let Some(id) = id {
                message.insert("id".into(), id);
            }
            message.insert("method".into(), method.into());
            message.insert(
                "params".into(),
                self.with_meta(&state, method, params.clone()),
            );
            (Value::Object(message).to_string(), operation)
        };
        let mut capture = None;
        let mut terminal = None;
        let work = async {
            if self.deprecated {
                self.post_deprecated(&operation, wire, &mut capture, &mut terminal)
                    .await
            } else {
                self.post(&operation, wire, &params, &mut capture, &mut terminal)
                    .await
            }
        };
        let result = tokio::select! {
            biased;
            () = self.stop.cancelled() => Err(self.inactive()),
            result = timeout(duration, work) => result.unwrap_or_else(|_| Err(timed_out())),
        };
        if let Some(id) = &operation.id {
            self.state().waiting.remove(&id.to_string());
        }
        self.commit(capture);
        if let Some(failure) = terminal {
            self.disconnect(failure);
        }
        result
    }

    async fn post(
        self: &Arc<Self>,
        operation: &Operation,
        wire: String,
        params: &Map<String, Value>,
        slot: &mut Option<Capture>,
        terminal: &mut Option<McpError>,
    ) -> Reply {
        let headers = self.request_headers(&operation.method, params);
        self.record(&wire, RpcDirection::Outgoing, false);
        let capture = slot.insert(Capture::new("POST", &self.url, headers, Some(wire.clone())));
        let mut response = self
            .exchange(reqwest::Method::POST, capture, Some(wire))
            .await?;
        let status = response.status().as_u16();
        if status == 404 {
            self.state().session_id = None;
        }
        if !response.status().is_success() {
            let failure = status_failure(status, &capture.response_headers);
            if ends_session(status) {
                *terminal = Some(failure.clone());
            }
            return Err(failure);
        }
        if operation.method == "initialize" {
            let session_id = single(&capture.response_headers, "mcp-session-id");
            let mut state = self.state();
            state.session_id = session_id.map(str::to_owned);
            if let Some(id) = session_id {
                state.sanitizer.add_secrets(&[id.to_owned()]);
            }
        }
        if operation.id.is_none() {
            // Not a result: do not present a non-empty body as captured.
            while let Some(chunk) = response.chunk().await.map_err(|_| unreachable())? {
                capture.body.truncated |= !chunk.is_empty();
            }
            return Ok(Map::new());
        }
        let malformed = |capture: &mut Capture| {
            capture.body.truncated = true;
            self.record(
                "Malformed or incomplete MCP HTTP response.",
                RpcDirection::Incoming,
                true,
            );
            Err(stream_lost())
        };
        match content_type(&capture.response_headers).as_str() {
            "application/json" => {
                let mut bytes = Vec::new();
                while let Some(chunk) = response.chunk().await.map_err(|_| unreachable())? {
                    if bytes.len() + chunk.len() > MAX_FRAME_BYTES {
                        return malformed(capture);
                    }
                    bytes.extend_from_slice(&chunk);
                }
                let Ok(text) = String::from_utf8(bytes) else {
                    return malformed(capture);
                };
                self.accept(&text, operation, &mut capture.body, true)
                    .await
                    .unwrap_or_else(|| Err(stream_lost()))
            }
            "text/event-stream" => {
                let mut cursor = Cursor::default();
                match self
                    .read_reply(response, operation, &mut capture.body, &mut cursor)
                    .await
                {
                    Ok(Some(reply)) => reply,
                    Ok(None) => {
                        capture.body.truncated = true;
                        self.resume(operation, params, cursor, slot, terminal)
                            .await
                            .unwrap_or_else(|| Err(stream_lost()))
                    }
                    Err(()) => malformed(capture),
                }
            }
            _ => malformed(capture),
        }
    }

    /// The reply on this stream, or `None` when it ended without one.
    async fn read_reply(
        self: &Arc<Self>,
        mut response: reqwest::Response,
        operation: &Operation,
        body: &mut DiagnosticBody,
        cursor: &mut Cursor,
    ) -> Result<Option<Reply>, ()> {
        let mut parser = SseParser::default();
        loop {
            let chunk = match response.chunk().await {
                Ok(Some(chunk)) => chunk,
                Ok(None) => {
                    body.truncated |= parser.incomplete();
                    return Ok(None);
                }
                Err(_) => {
                    body.truncated = true;
                    return Ok(None);
                }
            };
            let mut input = &chunk[..];
            while let Some(event) = parser.next(&mut input).map_err(|_| ())? {
                if self.state().era == Some(NegotiatedEra::Legacy) {
                    cursor.note(&event);
                }
                // Priming events carry no data.
                let Some(data) = event.data.filter(|d| !d.is_empty()) else {
                    continue;
                };
                if let Some(reply) = self.accept(&data, operation, body, true).await {
                    return Ok(Some(reply));
                }
            }
        }
    }

    /// One `GET` with `Last-Event-ID`, under the call's own deadline. It resumes
    /// the response stream; the `POST` is never sent again.
    async fn resume(
        self: &Arc<Self>,
        operation: &Operation,
        params: &Map<String, Value>,
        mut cursor: Cursor,
        slot: &mut Option<Capture>,
        terminal: &mut Option<McpError>,
    ) -> Option<Reply> {
        let resumable = |cursor: &Cursor| {
            self.state().era == Some(NegotiatedEra::Legacy) && cursor.id.is_some()
        };
        if !resumable(&cursor) {
            return None;
        }
        self.commit(slot.take());
        sleep(Duration::from_millis(cursor.retry_ms.into())).await;
        let last = cursor.id.clone()?;
        self.state()
            .sanitizer
            .add_secrets(std::slice::from_ref(&last));
        let mut headers = self.request_headers(&operation.method, params);
        headers.remove("content-type");
        headers.insert("accept".into(), "text/event-stream".into());
        headers.insert("last-event-id".into(), last);
        let capture = slot.insert(Capture::new("GET", &self.url, headers, None));
        let response = match self.exchange(reqwest::Method::GET, capture, None).await {
            Ok(response) => response,
            Err(failure) => {
                capture.body.truncated = true;
                return Some(Err(failure));
            }
        };
        let status = response.status().as_u16();
        if status != 200 {
            let failure = status_failure(status, &capture.response_headers);
            if ends_session(status) {
                *terminal = Some(failure.clone());
            }
            if status == 404 {
                self.state().session_id = None;
            }
            return Some(Err(failure));
        }
        if content_type(&capture.response_headers) != "text/event-stream" {
            capture.body.truncated = true;
            return None;
        }
        match self
            .read_reply(response, operation, &mut capture.body, &mut cursor)
            .await
        {
            Ok(None) => {
                capture.body.truncated = true;
                None
            }
            Ok(reply) => reply,
            Err(()) => {
                capture.body.truncated = true;
                Some(Err(stream_lost()))
            }
        }
    }

    /// The answer to a deprecated call arrives on the event stream, not here.
    async fn post_deprecated(
        self: &Arc<Self>,
        operation: &Operation,
        wire: String,
        slot: &mut Option<Capture>,
        terminal: &mut Option<McpError>,
    ) -> Reply {
        let (url, reply) = {
            let mut state = self.state();
            let url = state.endpoint.clone().ok_or_else(old_stream_lost)?;
            let reply = operation.id.as_ref().map(|id| {
                let (sender, receiver) = oneshot::channel();
                state.waiting.insert(
                    id.to_string(),
                    Waiting {
                        method: operation.method.clone(),
                        id: id.clone(),
                        reply: sender,
                    },
                );
                receiver
            });
            (url, reply)
        };
        let headers = self.request_headers(&operation.method, &Map::new());
        self.record(&wire, RpcDirection::Outgoing, false);
        let capture = slot.insert(Capture::new("POST", &url, headers, Some(wire.clone())));
        let mut response = self
            .exchange(reqwest::Method::POST, capture, Some(wire))
            .await?;
        let status = response.status().as_u16();
        if !response.status().is_success() {
            let failure = status_failure(status, &capture.response_headers);
            if ends_session(status) {
                *terminal = Some(failure.clone());
            }
            return Err(failure);
        }
        while let Some(chunk) = response.chunk().await.map_err(|_| unreachable())? {
            capture.body.truncated |= !chunk.is_empty();
        }
        // The exchange is complete; show it before waiting for the stream.
        self.commit(slot.take());
        match reply {
            None => Ok(Map::new()),
            Some(reply) => reply.await.unwrap_or_else(|_| Err(old_stream_lost())),
        }
    }

    /// One message from the server: its reply, its request, a notification or
    /// noise. `Some` ends the call.
    async fn accept(
        self: &Arc<Self>,
        wire: &str,
        operation: &Operation,
        body: &mut DiagnosticBody,
        allow_reply: bool,
    ) -> Option<Reply> {
        let noise = |body: &mut DiagnosticBody| {
            body.add(&self.record(wire, RpcDirection::Incoming, true));
            None
        };
        let Some(message) = serde_json::from_str::<Map<String, Value>>(wire)
            .ok()
            .filter(|m| m.get("jsonrpc").is_some_and(|v| v == "2.0"))
        else {
            return noise(body);
        };
        let typed = |id: &&Value| id.is_string() || id.is_i64() || id.is_u64();
        let result = message.get("result");
        let error = message.get("error");
        if let Some(method) = message.get("method") {
            let id = message.get("id");
            if !method.is_string()
                || result.is_some()
                || error.is_some()
                || id.is_some_and(|id| !typed(&id))
            {
                return noise(body);
            }
            body.add(&self.record(wire, RpcDirection::Incoming, false));
            return match id {
                Some(id) => self.refuse(id, operation).await.err().map(Err),
                None => None,
            };
        }
        if !allow_reply {
            body.add(&self.record(
                "Ignored a response on the optional notification stream.",
                RpcDirection::Incoming,
                true,
            ));
            return None;
        }
        let code = error.and_then(|e| e.get("code")).and_then(Value::as_i64);
        let text = error.and_then(|e| e.get("message")).and_then(Value::as_str);
        let id = message.get("id").filter(typed);
        if id.is_none()
            || result.is_some() == error.is_some()
            || result.is_some_and(|r| !r.is_object())
            || (error.is_some() && (code.is_none() || text.is_none()))
        {
            return noise(body);
        }
        body.add(&self.record(wire, RpcDirection::Incoming, false));
        if id != operation.id.as_ref() {
            return None;
        }
        if let (Some(code), Some(text)) = (code, text) {
            return Some(Err(McpError::rpc(
                code,
                text,
                error.and_then(|e| e.get("data")),
                &operation.method,
                &self.state().sanitizer,
            )));
        }
        let mut payload = result.and_then(Value::as_object)?.clone();
        let modern = self.state().era == Some(NegotiatedEra::Modern);
        if operation.method == "tools/list" && modern {
            self.remember_tool_headers(&mut payload, operation.list_continuation);
        }
        if operation.method == "initialize" || operation.method == "server/discover" {
            let info = payload
                .get("serverInfo")
                .filter(|i| !i.is_null())
                .or_else(|| payload.get("_meta").and_then(|m| m.get("serverInfo")))
                .filter(|i| i.is_object());
            if let Some(info) = info {
                let mut state = self.state();
                if let Value::Object(clean) = state.sanitizer.json(info) {
                    state.server_info = clean;
                }
            }
        }
        Some(Ok(payload))
    }

    /// Tools whose header annotations are invalid are not listed.
    fn remember_tool_headers(&self, result: &mut Map<String, Value>, continuation: bool) {
        let mut excluded = 0;
        {
            let Some(Value::Array(tools)) = result.get_mut("tools") else {
                result.insert("tools".into(), json!([]));
                return;
            };
            let mut state = self.state();
            if !continuation {
                state.tool_headers.clear();
            }
            tools.retain(|tool| {
                let Some(name) = tool.get("name").and_then(Value::as_str) else {
                    return true;
                };
                state.tool_headers.remove(name);
                let Some(schema) = tool.get("inputSchema").and_then(Value::as_object) else {
                    return true;
                };
                let mut found = Vec::new();
                let valid =
                    header_parameters(schema, &mut Vec::new(), &mut found, &mut HashSet::new());
                if valid {
                    state.tool_headers.insert(name.to_owned(), found);
                } else {
                    excluded += 1;
                }
                valid
            });
        }
        for _ in 0..excluded {
            self.console("Tool excluded because its x-mcp-header annotations are invalid.");
        }
    }

    /// This client offers no capability, so every server request is refused.
    async fn refuse(self: &Arc<Self>, id: &Value, operation: &Operation) -> Result<(), McpError> {
        let wire = json!({
            "jsonrpc": "2.0",
            "id": id,
            "error": {"code": -32601, "message": "Client method not supported."},
        })
        .to_string();
        let mut headers = self.request_headers("client-response", &Map::new());
        headers.remove("mcp-method");
        let url = self.state().endpoint.clone().unwrap_or(self.url.clone());
        self.record(&wire, RpcDirection::Outgoing, false);
        let mut capture = Capture::new("POST", &url, headers, Some(wire.clone()));
        let send = async {
            let mut response = self
                .exchange(reqwest::Method::POST, &mut capture, Some(wire))
                .await?;
            while let Some(chunk) = response.chunk().await.map_err(|_| unreachable())? {
                capture.body.truncated |= !chunk.is_empty();
            }
            match response.status() {
                status if status.is_success() => Ok(()),
                status => Err(McpError::http(status.as_u16(), None)),
            }
        };
        // A call has its own deadline; the listening stream does not.
        let result = if operation.id.is_some() {
            send.await
        } else {
            timeout(self.timeout, send).await.unwrap_or_else(|_| {
                Err(McpError::unreachable("The server-request reply timed out."))
            })
        };
        let expired = capture.status == Some(404);
        self.commit(Some(capture));
        if expired {
            self.state().session_id = None;
            self.disconnect(McpError::http(404, None));
        }
        result
    }

    /// Starts the server-to-client stream and waits until it is usable.
    async fn open_listener(self: &Arc<Self>) -> Result<(), McpError> {
        let (ready, opened) = oneshot::channel();
        {
            let mut state = self.state();
            state.notifications_attempted = true;
            let token = self.stop.child_token();
            let task = tokio::spawn(self.clone().listen(token.clone(), ready));
            state.listener = Some((token, task));
        }
        opened.await.unwrap_or_else(|_| Err(self.inactive()))
    }

    async fn listen(
        self: Arc<Self>,
        stop: CancellationToken,
        ready: oneshot::Sender<Result<(), McpError>>,
    ) {
        let mut headers = self.request_headers("GET", &Map::new());
        headers.remove("content-type");
        headers.insert("accept".into(), "text/event-stream".into());
        let mut capture = Capture::new("GET", &self.url, headers, None);
        let mut ready = Some(ready);
        let mut outcome = Ok(());
        let mut terminal = None;
        let established = CancellationToken::new();
        // Only establishing the stream has a deadline; then it may sit idle.
        let deadline = async {
            tokio::select! {
                () = established.cancelled() => std::future::pending().await,
                () = sleep(self.timeout) => {}
            }
        };
        let work = self.read_listener(
            &mut capture,
            &established,
            &mut ready,
            &mut outcome,
            &mut terminal,
        );
        let expired = tokio::select! {
            biased;
            () = stop.cancelled() => false,
            () = deadline => true,
            () = work => false,
        };
        if expired && self.active() {
            if self.deprecated {
                terminal = Some(old_stream_lost());
                outcome = Err(old_stream_lost());
            } else {
                self.console(
                    "Optional notification stream opening timed out. Request calls remain available.",
                );
            }
        }
        self.commit(Some(capture));
        if let Some(failure) = terminal {
            self.disconnect(failure);
        }
        if let Some(ready) = ready {
            let outcome = if self.active() {
                outcome
            } else {
                Err(self.inactive())
            };
            // Nobody waits any more when the call was cancelled.
            let _ = ready.send(outcome);
        }
    }

    async fn read_listener(
        self: &Arc<Self>,
        capture: &mut Capture,
        established: &CancellationToken,
        ready: &mut Option<oneshot::Sender<Result<(), McpError>>>,
        outcome: &mut Result<(), McpError>,
        terminal: &mut Option<McpError>,
    ) {
        let deprecated = self.deprecated;
        let mut fail = |failure: McpError| {
            *outcome = Err(failure.clone());
            *terminal = Some(failure);
        };
        let failed = |capture: &mut Capture| {
            capture.body.truncated = true;
            if !deprecated {
                self.console(
                    "Optional notification stream failed. Request calls remain available.",
                );
            }
        };
        let response = self.exchange(reqwest::Method::GET, capture, None).await;
        let Ok(mut response) = response else {
            failed(capture);
            if deprecated {
                fail(old_stream_lost());
            }
            return;
        };
        // A deprecated server must still announce its endpoint in time.
        if !deprecated {
            established.cancel();
        }
        let status = response.status().as_u16();
        if ends_session(status) {
            if status == 404 {
                self.state().session_id = None;
            }
            return fail(status_failure(status, &capture.response_headers));
        }
        if status == 405 && !deprecated {
            return;
        }
        if status != 200 || content_type(&capture.response_headers) != "text/event-stream" {
            capture.body.truncated = true;
            if !deprecated {
                self.console(
                    "Optional notification stream is unavailable. Request calls remain available.",
                );
            } else if status == 200 {
                fail(McpError::invalid(
                    "The deprecated SSE endpoint must return text/event-stream.",
                ));
            } else {
                fail(status_failure(status, &capture.response_headers));
            }
            return;
        }
        if !deprecated && let Some(ready) = ready.take() {
            // The caller may have given up.
            let _ = ready.send(Ok(()));
        }
        let listener = Operation {
            id: None,
            method: "notifications/listen".into(),
            list_continuation: false,
        };
        let mut parser = SseParser::default();
        loop {
            let chunk = match response.chunk().await {
                Ok(Some(chunk)) => chunk,
                Ok(None) if !parser.incomplete() => break,
                _ => {
                    failed(capture);
                    if deprecated {
                        fail(old_stream_lost());
                    }
                    return;
                }
            };
            let mut input = &chunk[..];
            loop {
                let event = match parser.next(&mut input) {
                    Ok(Some(event)) => event,
                    Ok(None) => break,
                    Err(_) => {
                        failed(capture);
                        if deprecated {
                            fail(old_stream_lost());
                        }
                        return;
                    }
                };
                let data = event.data.as_deref().filter(|d| !d.is_empty());
                if !deprecated {
                    let Some(data) = data else { continue };
                    let reply = self.accept(data, &listener, &mut capture.body, false).await;
                    if reply.is_some() {
                        self.console(
                            "Could not answer a server request on the optional notification stream.",
                        );
                        return;
                    }
                    continue;
                }
                let announced = self.state().endpoint.is_some();
                if !announced || event.kind == "endpoint" {
                    if event.kind != "endpoint" && data.is_none() {
                        continue;
                    }
                    if let Err(failure) = self.accept_endpoint(&event) {
                        return fail(failure);
                    }
                    established.cancel();
                    if let Some(ready) = ready.take() {
                        let _ = ready.send(Ok(()));
                    }
                } else if event.kind == "message"
                    && let Some(data) = data
                    && !self.dispatch(data, &listener, &mut capture.body).await
                {
                    return fail(old_stream_lost());
                }
            }
        }
        if deprecated {
            fail(old_stream_lost());
        } else {
            self.console("Optional notification stream ended. Request calls remain available.");
        }
    }

    /// The deprecated server names its `POST` endpoint; only its own origin will do.
    fn accept_endpoint(&self, event: &SseEvent) -> Result<(), McpError> {
        let invalid = || {
            McpError::invalid(
                "The SSE server must announce one same-origin HTTP(S) POST endpoint without user-info or a fragment.",
            )
        };
        let value = event
            .data
            .as_deref()
            .filter(|v| {
                event.kind == "endpoint"
                    && !v.is_empty()
                    && v.encode_utf16().count() <= 8192
                    && !v.bytes().any(|b| b <= 0x20 || b == 0x7f || b == b'\\')
                    && !has_user_info(v)
            })
            .ok_or_else(invalid)?;
        let endpoint = self.url.join(value).map_err(|_| invalid())?;
        let mut state = self.state();
        if state.endpoint.is_some()
            || endpoint.origin() != self.url.origin()
            || !endpoint.username().is_empty()
            || endpoint.password().is_some()
            || endpoint.fragment().is_some()
        {
            return Err(invalid());
        }
        // Old servers commonly carry their session credential in this query.
        let secrets: Vec<String> = endpoint
            .query_pairs()
            .map(|(_, value)| value.into_owned())
            .collect();
        state.sanitizer.add_secrets(&secrets);
        state.endpoint = Some(endpoint);
        Ok(())
    }

    /// Routes a deprecated stream message to the call it answers. False when the
    /// stream can no longer be used.
    async fn dispatch(
        self: &Arc<Self>,
        wire: &str,
        listener: &Operation,
        body: &mut DiagnosticBody,
    ) -> bool {
        let key = serde_json::from_str::<Map<String, Value>>(wire)
            .ok()
            .filter(|m| !m.contains_key("method"))
            .and_then(|m| m.get("id").map(Value::to_string));
        let waiting = key.and_then(|key| {
            let state = self.state();
            state.waiting.get(&key).map(|w| {
                let operation = Operation {
                    id: Some(w.id.clone()),
                    method: w.method.clone(),
                    list_continuation: false,
                };
                (key, operation)
            })
        });
        let operation = waiting
            .as_ref()
            .map_or(listener, |(_, operation)| operation);
        let reply = self.accept(wire, operation, body, true).await;
        match (waiting, reply) {
            (Some((key, _)), Some(reply)) => {
                if let Some(waiting) = self.state().waiting.remove(&key) {
                    // The call may have timed out meanwhile.
                    let _ = waiting.reply.send(reply);
                }
                true
            }
            (None, Some(reply)) => reply.is_ok(),
            (_, None) => true,
        }
    }

    async fn close(self: Arc<Self>) -> Result<(), McpError> {
        let inner = self.clone();
        self.closed
            .get_or_init(|| async move { inner.shut_down().await })
            .await
            .clone()
    }

    async fn shut_down(&self) -> Result<(), McpError> {
        let (listener, session_id) = {
            let mut state = self.state();
            state.closing = true;
            (state.listener.take(), state.session_id.take())
        };
        self.stop.cancel();
        let mut result = match session_id {
            Some(session_id) => self.delete(session_id).await,
            None => Ok(()),
        };
        if let Some((token, task)) = listener {
            token.cancel();
            if timeout(Duration::from_secs(2), task).await.is_err() {
                result = Err(cleanup_failed());
            }
        }
        let silent = {
            let mut state = self.state();
            state.issued.clear();
            state.tool_headers.clear();
            state.server_info.clear();
            state.endpoint = None;
            state.waiting.clear();
            state.sanitizer = Sanitizer::default();
            std::mem::replace(&mut state.disconnected, true)
        };
        if !silent {
            (self.sink)(Event::Status(ConnectionStatus::Disconnected {
                failure: None,
            }));
        }
        result
    }

    async fn delete(&self, session_id: String) -> Result<(), McpError> {
        let mut headers = self.request_headers("DELETE", &Map::new());
        headers.insert("mcp-session-id".into(), session_id);
        let mut capture = Capture::new("DELETE", &self.url, headers, None);
        let result = match timeout(
            Duration::from_secs(2),
            self.exchange(reqwest::Method::DELETE, &mut capture, None),
        )
        .await
        {
            Ok(Ok(response)) => match response.status() {
                status if status.is_success() || status.as_u16() == 405 => Ok(()),
                status => Err(McpError::http(status.as_u16(), None)),
            },
            _ => Err(unreachable()),
        };
        self.publish(capture);
        result
    }
}

/// `scheme://user@host`, which a URL parser would otherwise drop when empty.
pub(super) fn has_user_info(value: &str) -> bool {
    value.split_once("://").is_some_and(|(_, rest)| {
        let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
        authority.contains('@')
    })
}

/// Where a legacy response stream can be resumed.
#[derive(Default)]
struct Cursor {
    id: Option<String>,
    retry_ms: u32,
}

impl Cursor {
    fn note(&mut self, event: &SseEvent) {
        if let Some(id) = &event.id {
            // It cannot be re-encoded, so it must be safe to send as a header.
            let safe =
                !id.is_empty() && id.len() <= 8192 && id.bytes().all(|b| (32..=126).contains(&b));
            self.id = safe.then(|| id.clone());
        }
        if let Some(retry) = event.retry_ms {
            self.retry_ms = retry;
        }
    }
}
