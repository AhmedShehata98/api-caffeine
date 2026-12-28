//! JSON-RPC over a child's pipes, one message per line. Ports `_StdioSession`.
//!
//! The webview owns the account and project boundary: it closes the session when
//! either changes (the Dart session asked before each operation).

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use process_wrap::tokio::ChildWrapper;
use serde_json::{Map, Value, json};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWriteExt};
use tokio::process::{ChildStdin, ChildStdout};
use tokio::sync::{oneshot, watch};
use tokio::task::JoinHandle;
use tokio::time::{Instant, timeout, timeout_at};
use tokio_util::sync::CancellationToken;

use super::diagnostics::{
    ConnectionStatus, ConsoleLine, Event, NegotiatedEra, RpcDirection, frame, now_ms,
};
use super::error::{Code, Kind, McpError, last_units};
use super::launcher::Launched;
use super::negotiation::{LEGACY_VERSIONS, STABLE_VERSION, unsupported};
use super::sanitizer::Sanitizer;

/// A 20 MiB binary result is about 26.7 MiB in base64; leave room for the envelope.
pub const MAX_FRAME_BYTES: usize = 32 * 1024 * 1024;
const MAX_STDERR_LINE_BYTES: usize = 10 * 1024 * 1024;

pub type Sink = Arc<dyn Fn(Event) + Send + Sync>;
type Reply = Result<Map<String, Value>, McpError>;

fn cancelled() -> McpError {
    McpError::unreachable("Request cancelled because the MCP session closed.")
}

fn unreachable() -> McpError {
    McpError::unreachable("Cannot reach the MCP server.")
}

fn shutdown_failed() -> McpError {
    McpError::new(
        Kind::Unexpected,
        Some(Code::ProcessExited),
        "MCP process shutdown did not complete within five seconds.",
    )
}

struct Pending {
    method: String,
    reply: oneshot::Sender<Reply>,
}

struct State {
    pending: HashMap<String, Pending>,
    /// Every ID ever sent; none is used twice.
    issued: HashSet<String>,
    next_id: u64,
    version: Option<String>,
    era: Option<NegotiatedEra>,
    legacy_initialized: bool,
    closing: bool,
    disconnected: bool,
    server_info: Map<String, Value>,
    stderr_tail: String,
    sanitizer: Sanitizer,
}

struct Inner {
    state: Mutex<State>,
    stdin: tokio::sync::Mutex<Option<ChildStdin>>,
    sink: Sink,
    stop: CancellationToken,
    timeout: Duration,
    client_version: String,
}

pub struct Session {
    inner: Arc<Inner>,
    closed: watch::Receiver<Option<Result<(), McpError>>>,
}

impl Drop for Session {
    fn drop(&mut self) {
        self.inner.begin_close();
    }
}

impl Session {
    /// Takes over a started server. Must run inside a tokio runtime.
    pub fn open(
        mut server: Launched,
        sanitizer: Sanitizer,
        request_timeout: Duration,
        client_version: &str,
        sink: Sink,
    ) -> Result<Session, McpError> {
        let (Some(stdin), Some(stdout), Some(stderr)) = (
            server.child.stdin().take(),
            server.child.stdout().take(),
            server.child.stderr().take(),
        ) else {
            return Err(McpError::unreachable(
                "Could not start the MCP server process.",
            ));
        };
        let inner = Arc::new(Inner {
            state: Mutex::new(State {
                pending: HashMap::new(),
                issued: HashSet::new(),
                next_id: 1,
                version: None,
                era: None,
                legacy_initialized: false,
                closing: false,
                disconnected: false,
                server_info: Map::new(),
                stderr_tail: String::new(),
                sanitizer,
            }),
            stdin: tokio::sync::Mutex::new(Some(stdin)),
            sink,
            stop: CancellationToken::new(),
            timeout: request_timeout,
            client_version: client_version.to_owned(),
        });
        (inner.sink)(Event::Status(ConnectionStatus::Connecting));
        let readers = [
            tokio::spawn(read_stdout(inner.clone(), stdout)),
            tokio::spawn(read_lines(inner.clone(), stderr, true)),
        ];
        let (done, closed) = watch::channel(None);
        tokio::spawn(supervise(inner.clone(), server, readers, done));
        Ok(Session { inner, closed })
    }

    pub fn configure_protocol(&self, era: NegotiatedEra, version: &str) -> Result<(), McpError> {
        let valid = match era {
            NegotiatedEra::Modern => version == STABLE_VERSION,
            NegotiatedEra::Legacy => LEGACY_VERSIONS.contains(&version),
        };
        let server_info = {
            let mut state = self.inner.state();
            if state.closing {
                return Err(cancelled());
            }
            if !valid {
                return Err(unsupported("Unsupported MCP protocol version."));
            }
            state.era = Some(era);
            state.version = Some(version.to_owned());
            state.server_info.clone()
        };
        (self.inner.sink)(Event::Status(ConnectionStatus::Connected {
            era,
            server_info,
        }));
        Ok(())
    }

    /// Returns the JSON-RPC result object. Nothing is replayed.
    pub async fn request(
        &self,
        method: &str,
        params: Map<String, Value>,
        id: Option<Value>,
        request_timeout: Option<Duration>,
    ) -> Reply {
        let duration = request_timeout.unwrap_or(self.inner.timeout);
        let (wire, key, reply) = {
            let mut state = self.inner.state();
            if state.closing {
                return Err(cancelled());
            }
            let usable = id.as_ref().is_none_or(|id| {
                (id.is_string() || id.is_i64() || id.is_u64())
                    && !state.issued.contains(&id.to_string())
            });
            if method.trim().is_empty() || duration.is_zero() || !usable || !allowed(&state, method)
            {
                return Err(McpError::invalid(
                    "Use a fresh request ID, positive timeout and negotiated session.",
                ));
            }
            while state.issued.contains(&state.next_id.to_string()) {
                state.next_id += 1;
            }
            let id = id.unwrap_or_else(|| {
                state.next_id += 1;
                Value::from(state.next_id - 1)
            });
            let params = self.inner.with_meta(&state, method, params);
            let key = id.to_string();
            let wire =
                json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}).to_string();
            let (sender, receiver) = oneshot::channel();
            state.issued.insert(key.clone());
            state.pending.insert(
                key.clone(),
                Pending {
                    method: method.to_owned(),
                    reply: sender,
                },
            );
            (wire, key, receiver)
        };
        let answer = async {
            if let Err(failure) = self.inner.write(wire, Some(&key)).await {
                self.inner.complete(&key, Err(failure));
            }
            reply.await.unwrap_or_else(|_| Err(cancelled()))
        };
        match timeout(duration, answer).await {
            Ok(reply) => reply,
            Err(_) => {
                self.inner.state().pending.remove(&key);
                Err(McpError::unreachable("MCP request timed out."))
            }
        }
    }

    pub async fn notify(&self, method: &str, params: Map<String, Value>) -> Result<(), McpError> {
        let initialized = method == "notifications/initialized";
        let wire = {
            let state = self.inner.state();
            if state.closing {
                return Err(cancelled());
            }
            let permitted = if initialized {
                state.era == Some(NegotiatedEra::Legacy)
            } else {
                allowed(&state, method)
            };
            if !permitted {
                return Err(McpError::invalid(
                    "Negotiate the session before sending notifications.",
                ));
            }
            let params = self.inner.with_meta(&state, method, params);
            json!({"jsonrpc": "2.0", "method": method, "params": params}).to_string()
        };
        self.inner.write(wire, None).await?;
        if initialized {
            self.inner.state().legacy_initialized = true;
        }
        Ok(())
    }

    /// Cancels pending calls and stops the whole process tree within five seconds.
    pub async fn close(&self) -> Result<(), McpError> {
        self.inner.begin_close();
        let mut closed = self.closed.clone();
        match closed.wait_for(Option::is_some).await {
            Ok(result) => result.clone().unwrap_or(Ok(())),
            Err(_) => Err(shutdown_failed()),
        }
    }
}

fn allowed(state: &State, method: &str) -> bool {
    let handshake = method == "initialize" || method == "server/discover";
    match state.era {
        None => handshake,
        Some(era) => !handshake && (era == NegotiatedEra::Modern || state.legacy_initialized),
    }
}

impl Inner {
    fn state(&self) -> MutexGuard<'_, State> {
        // A panic while holding it leaves plain data; keep going and clean up.
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn closing(&self) -> bool {
        self.state().closing
    }

    /// Modern requests carry the protocol and client in `_meta`.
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

    fn complete(&self, key: &str, reply: Reply) {
        let pending = self.state().pending.remove(key);
        if let Some(pending) = pending {
            // The caller may have given up.
            let _ = pending.reply.send(reply);
        }
    }

    fn fail_all(&self, failure: &McpError) {
        let pending: Vec<Pending> = self.state().pending.drain().map(|(_, p)| p).collect();
        for pending in pending {
            let _ = pending.reply.send(Err(failure.clone()));
        }
    }

    fn disconnect(&self, failure: McpError) {
        self.state().disconnected = true;
        (self.sink)(Event::Status(ConnectionStatus::Disconnected {
            failure: Some(failure.clone()),
        }));
        self.fail_all(&failure);
        self.begin_close();
    }

    fn begin_close(&self) {
        self.state().closing = true;
        self.fail_all(&cancelled());
        self.stop.cancel();
    }

    /// `id` is the pending request this line belongs to; a cancelled one is not sent.
    async fn write(&self, mut wire: String, id: Option<&str>) -> Result<(), McpError> {
        let mut stdin = self.stdin.lock().await;
        {
            let state = self.state();
            if state.closing || id.is_some_and(|id| !state.pending.contains_key(id)) {
                return Err(cancelled());
            }
        }
        let Some(pipe) = stdin.as_mut() else {
            return Err(cancelled());
        };
        self.record(&wire, RpcDirection::Outgoing, false);
        wire.push('\n');
        let send = async {
            pipe.write_all(wire.as_bytes()).await?;
            pipe.flush().await
        };
        let sent = tokio::select! {
            sent = timeout(self.timeout, send) => sent,
            () = self.stop.cancelled() => return Err(cancelled()),
        };
        if matches!(sent, Ok(Ok(()))) {
            return Ok(());
        }
        let failure = unreachable();
        self.fail_all(&failure);
        self.begin_close();
        Err(failure)
    }

    fn record(&self, wire: &str, direction: RpcDirection, warning: bool) {
        let frame = {
            let mut state = self.state();
            if state.closing {
                return;
            }
            frame(&mut state.sanitizer, wire, direction, warning)
        };
        (self.sink)(Event::Frame(frame));
    }

    fn console(&self, text: &str) {
        let line = {
            let mut state = self.state();
            if state.closing {
                return;
            }
            let text = state.sanitizer.text(text);
            state.stderr_tail.push_str(&text);
            state.stderr_tail.push('\n');
            let cut = state.stderr_tail.len() - last_units(&state.stderr_tail, 8192).len();
            state.stderr_tail.drain(..cut);
            ConsoleLine {
                timestamp: now_ms(),
                text,
            }
        };
        (self.sink)(Event::Console(line));
    }

    /// One line of standard output: a response, a server request or noise.
    async fn receive(&self, wire: &str) {
        let Some(message) = serde_json::from_str::<Map<String, Value>>(wire)
            .ok()
            .filter(|m| m.get("jsonrpc").is_some_and(|v| v == "2.0"))
        else {
            return self.record(wire, RpcDirection::Incoming, true);
        };
        let id = message.get("id").filter(|id| !id.is_null());
        let typed = id.is_some_and(|id| id.is_string() || id.is_i64() || id.is_u64());
        let result = message.get("result");
        let error = message.get("error");
        if let Some(method) = message.get("method") {
            let valid = method.is_string()
                && result.is_none()
                && error.is_none()
                && (!message.contains_key("id") || typed);
            self.record(wire, RpcDirection::Incoming, !valid);
            if valid && let Some(id) = id {
                let refusal = json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "error": {"code": -32601, "message": "Client method not supported."},
                });
                // A failure here already closes the session.
                let _ = self.write(refusal.to_string(), None).await;
            }
            return;
        }
        let code = error.and_then(|e| e.get("code")).and_then(Value::as_i64);
        let text = error.and_then(|e| e.get("message")).and_then(Value::as_str);
        let valid = typed
            && result.is_some() != error.is_some()
            && result.is_none_or(Value::is_object)
            && (error.is_none() || (code.is_some() && text.is_some()));
        self.record(wire, RpcDirection::Incoming, !valid);
        let Some(id) = id.filter(|_| valid) else {
            return;
        };
        let key = id.to_string();
        let reply = {
            let mut state = self.state();
            let Some(method) = state.pending.get(&key).map(|p| p.method.clone()) else {
                return;
            };
            match (result.and_then(Value::as_object), code, text) {
                (Some(value), ..) => {
                    if method == "initialize" || method == "server/discover" {
                        let info = value
                            .get("serverInfo")
                            .filter(|i| !i.is_null())
                            .or_else(|| value.get("_meta").and_then(|m| m.get("serverInfo")))
                            .filter(|i| i.is_object());
                        if let Some(info) = info
                            && let Value::Object(clean) = state.sanitizer.json(info)
                        {
                            state.server_info = clean;
                        }
                    }
                    Ok(value.clone())
                }
                (None, Some(code), Some(text)) => Err(McpError::rpc(
                    code,
                    text,
                    error.and_then(|e| e.get("data")),
                    &method,
                    &state.sanitizer,
                )),
                _ => return,
            }
        };
        self.complete(&key, reply);
    }

    async fn line(&self, line: &[u8], stderr: bool) {
        let line = line.strip_suffix(b"\r").unwrap_or(line);
        match std::str::from_utf8(line) {
            Ok(text) if stderr => self.console(text),
            Ok(text) => self.receive(text).await,
            Err(_) => self.record(
                "Invalid UTF-8 in server output.",
                RpcDirection::Incoming,
                true,
            ),
        }
    }
}

async fn read_stdout(inner: Arc<Inner>, stdout: ChildStdout) {
    read_lines(inner, stdout, false).await;
}

async fn read_lines(inner: Arc<Inner>, mut pipe: impl AsyncRead + Unpin, stderr: bool) {
    let limit = if stderr {
        MAX_STDERR_LINE_BYTES
    } else {
        MAX_FRAME_BYTES
    };
    let mut chunk = vec![0; 64 * 1024];
    let mut buffer: Vec<u8> = Vec::new();
    let mut dropping = false;
    loop {
        let read = match pipe.read(&mut chunk).await {
            Ok(0) => break,
            Ok(read) => read,
            Err(_) => return inner.disconnect(unreachable()),
        };
        let mut rest = &chunk[..read];
        while !rest.is_empty() {
            if inner.closing() {
                return;
            }
            let newline = rest.iter().position(|&b| b == b'\n');
            let part = &rest[..newline.unwrap_or(rest.len())];
            if !dropping {
                if buffer.len() + part.len() > limit {
                    buffer = Vec::new();
                    if !stderr {
                        return inner.disconnect(unreachable());
                    }
                    dropping = true;
                    inner.console("Oversized stderr line omitted.");
                } else {
                    buffer.extend_from_slice(part);
                }
            }
            let Some(newline) = newline else { break };
            rest = &rest[newline + 1..];
            if dropping {
                dropping = false;
                continue;
            }
            let line = std::mem::take(&mut buffer);
            inner.line(&line, stderr).await;
        }
    }
    // What the server wrote without a final newline.
    if !buffer.is_empty() && !inner.closing() {
        let text = String::from_utf8_lossy(&buffer);
        if stderr {
            inner.console(&text);
        } else {
            inner.record(&text, RpcDirection::Incoming, true);
        }
    }
}

/// Owns the server: reports an unexpected exit, and stops the tree on close.
async fn supervise(
    inner: Arc<Inner>,
    mut server: Launched,
    mut readers: [JoinHandle<()>; 2],
    done: watch::Sender<Option<Result<(), McpError>>>,
) {
    // The leader only: the wrapper would also wait for its descendants.
    let exited = tokio::select! {
        biased;
        () = inner.stop.cancelled() => None,
        status = server.child.inner_mut().wait() => Some(status),
    };
    if let Some(status) = exited {
        let drain = async {
            for reader in &mut readers {
                let _ = reader.await;
            }
        };
        let _ = timeout(Duration::from_millis(500), drain).await;
        if !inner.closing() {
            let code = status.ok().and_then(exit_code).unwrap_or(-1);
            let failure = {
                let state = inner.state();
                McpError::process_exited(code, &state.stderr_tail, &state.sanitizer)
            };
            inner.disconnect(failure);
        }
        inner.begin_close();
    }
    let result = shut_down(&inner, server.child.as_mut()).await;
    // After a failed shutdown the watchdog is dropped instead, which kills the group again.
    #[cfg(unix)]
    if result.is_ok() {
        server.watchdog.disarm().await;
    }
    readers.iter().for_each(JoinHandle::abort);
    let was_disconnected = {
        let mut state = inner.state();
        state.issued.clear();
        state.server_info.clear();
        state.stderr_tail.clear();
        state.sanitizer = Sanitizer::default();
        std::mem::replace(&mut state.disconnected, true)
    };
    if !was_disconnected {
        (inner.sink)(Event::Status(ConnectionStatus::Disconnected {
            failure: None,
        }));
    }
    done.send_replace(Some(result));
}

fn exit_code(status: std::process::ExitStatus) -> Option<i32> {
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        status.code().or_else(|| status.signal().map(|s| -s))
    }
    #[cfg(not(unix))]
    {
        status.code()
    }
}

/// End of input, then (Unix) `SIGTERM`, then kill the whole tree.
async fn shut_down(inner: &Inner, child: &mut dyn ChildWrapper) -> Result<(), McpError> {
    let deadline = Instant::now() + Duration::from_millis(4900);
    // A blocked write gives up on `stop`, so the lock comes free.
    if let Ok(mut stdin) = timeout(Duration::from_millis(100), inner.stdin.lock()).await {
        stdin.take();
    }
    let graceful = timeout(Duration::from_secs(2), child.inner_mut().wait()).await;
    #[cfg(unix)]
    if graceful.is_err() {
        const SIGTERM: i32 = 15;
        // Fails when the group is already gone.
        let _ = child.signal(SIGTERM);
        let _ = timeout(Duration::from_millis(500), child.inner_mut().wait()).await;
    }
    drop(graceful);
    // Also after a clean exit: a server may leave children behind. Fails when
    // nothing is left, so the wait below decides.
    let _ = child.start_kill();
    match timeout_at(deadline, child.wait()).await {
        Ok(_) => Ok(()),
        Err(_) => Err(shutdown_failed()),
    }
}
