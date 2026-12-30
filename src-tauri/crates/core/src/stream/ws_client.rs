//! A WebSocket session: connect, pass messages both ways, close and reconnect.

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tokio::sync::{mpsc, oneshot};
use url::Url;

use super::MAX_MESSAGE_BYTES;
use super::log::NewRow;
use super::model::{
    StreamClosedBy, StreamDirection, StreamFormat, StreamHandshake, StreamProblem,
    StreamProblemReason as Reason, StreamReply, StreamRowKind, StreamStatus,
};
use super::prepare::Prepared;
use super::problem;
use super::session::Session;
use crate::failure::Failure;
use crate::http::NetworkSettings;
use crate::mcp::sanitizer::{Headers, Sanitizer};
use crate::send::HeaderEntry;
use crate::websocket::{self, ConnectError, Event, Handshake, Reply, Target, WebSocket};

pub enum Outgoing {
    Text(String),
    Binary(Vec<u8>),
}

/// What the user asks of an open WebSocket.
pub enum Command {
    Send {
        message: Outgoing,
        done: oneshot::Sender<Result<(), Failure>>,
    },
    Close {
        code: Option<u16>,
        reason: String,
        done: oneshot::Sender<Result<(), Failure>>,
    },
    /// Cut the connection without a close frame.
    Drop,
}

/// Where commands go while a WebSocket is open.
pub type Socket = Arc<Mutex<Option<mpsc::UnboundedSender<Command>>>>;

/// False when no WebSocket is open.
pub fn send_command(socket: &Socket, command: Command) -> bool {
    socket
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .is_some_and(|sender| sender.send(command).is_ok())
}

fn set(socket: &Socket, sender: Option<mpsc::UnboundedSender<Command>>) {
    *socket.lock().unwrap_or_else(|e| e.into_inner()) = sender;
}

pub struct WebSocketRun {
    pub subprotocols: Vec<String>,
    pub reconnect: bool,
    pub socket: Socket,
}

/// How an open WebSocket ended.
enum End {
    /// Closed or dropped by the user, with the server's answer if it gave one.
    User {
        code: Option<u16>,
        reason: String,
    },
    Server {
        code: Option<u16>,
        reason: String,
    },
    /// The scope changed, or the session was replaced.
    Cancelled,
    Lost,
    Failed(StreamProblem),
}

/// A close that the server has not answered yet.
struct Closing {
    give_up: tokio::time::Instant,
    code: Option<u16>,
    reason: String,
}

fn closed(by: StreamClosedBy, code: Option<u16>, reason: String) -> StreamStatus {
    StreamStatus::Closed { by, code, reason }
}

fn by_user() -> StreamStatus {
    closed(StreamClosedBy::User, None, String::new())
}

fn close_text(code: Option<u16>, reason: &str) -> String {
    match code {
        None => "Closed without a code".to_owned(),
        Some(code) if reason.is_empty() => format!("Closed with {code}"),
        Some(code) => format!("Closed with {code}: {reason}"),
    }
}

/// Bytes as hex, with the secrets that are written in them masked.
fn hex(data: &[u8], sanitizer: &Sanitizer) -> String {
    let mut clean = Vec::with_capacity(data.len());
    for chunk in data.utf8_chunks() {
        clean.extend_from_slice(sanitizer.known(chunk.valid()).as_bytes());
        clean.extend_from_slice(chunk.invalid());
    }
    let pairs: Vec<String> = clean.iter().map(|byte| format!("{byte:02x}")).collect();
    pairs.join(" ")
}

fn shown_headers(
    headers: Vec<(String, Vec<String>)>,
    sanitizer: &mut Sanitizer,
) -> Vec<HeaderEntry> {
    let headers: Headers = headers.into_iter().collect();
    sanitizer
        .headers(&headers)
        .into_iter()
        .map(|(name, values)| HeaderEntry { name, values })
        .collect()
}

fn shown_reply(reply: Reply, sanitizer: &mut Sanitizer) -> StreamReply {
    StreamReply {
        status: reply.status,
        headers: shown_headers(reply.headers, sanitizer),
        body: sanitizer.known(&String::from_utf8_lossy(&reply.body)),
    }
}

/// `None` when the user stopped the attempt.
fn connect_problem(
    error: ConnectError,
    proxy: bool,
    sanitizer: &mut Sanitizer,
) -> Option<StreamProblem> {
    Some(match error {
        ConnectError::Cancelled => return None,
        ConnectError::Invalid(failure) => {
            problem::problem(Reason::InvalidAddress, failure.message())
        }
        ConnectError::Network(network) => problem::network(network, proxy),
        ConnectError::Refused(reply) => problem::refused(shown_reply(reply, sanitizer)),
        ConnectError::ProxyRefused(reply) => problem::proxy_refused(shown_reply(reply, sanitizer)),
        ConnectError::NotWebSocket(message) => problem::problem(Reason::Protocol, message),
    })
}

impl Session {
    fn record_message(&mut self, direction: StreamDirection, message: &Outgoing) {
        let (format, raw, size) = match message {
            Outgoing::Text(text) => (StreamFormat::Text, self.sanitizer.known(text), text.len()),
            Outgoing::Binary(data) => {
                (StreamFormat::Binary, hex(data, &self.sanitizer), data.len())
            }
        };
        self.push(NewRow {
            direction,
            format,
            size: Some(size as u64),
            extract: raw.clone(),
            raw,
            ..NewRow::new(StreamRowKind::Message)
        });
    }

    fn record_close(&mut self, direction: StreamDirection, text: String) {
        self.push(NewRow {
            direction,
            extract: text,
            ..NewRow::new(StreamRowKind::Close)
        });
    }

    async fn deliver(&mut self, socket: &mut WebSocket, message: Outgoing) -> Result<(), Failure> {
        match &message {
            Outgoing::Text(text) => socket.send_text(text.clone()).await?,
            Outgoing::Binary(data) => socket.send_binary(data.clone()).await?,
        }
        self.record_message(StreamDirection::Sent, &message);
        Ok(())
    }

    /// Passes messages both ways until the connection is over.
    async fn talk(
        &mut self,
        mut socket: WebSocket,
        commands: &mut mpsc::UnboundedReceiver<Command>,
    ) -> End {
        let mut closing: Option<Closing> = None;
        loop {
            let due = self.ticked + self.timing.tick;
            let give_up = closing
                .as_ref()
                .map_or_else(tokio::time::Instant::now, |c| c.give_up);
            tokio::select! {
                biased;
                () = self.cancel.cancelled() => return End::Cancelled,
                () = tokio::time::sleep_until(give_up), if closing.is_some() => {
                    let Closing { code, reason, .. } = closing.take().expect("checked above");
                    return End::User { code, reason };
                }
                Some(command) = commands.recv() => match command {
                    Command::Send { message, done } => {
                        let sent = self.deliver(&mut socket, message).await;
                        let _ = done.send(sent);
                    }
                    Command::Close { code, reason, done } => {
                        // Asked again: the server is not answering.
                        if let Some(Closing { code, reason, .. }) = closing.take() {
                            let _ = done.send(Ok(()));
                            return End::User { code, reason };
                        }
                        let asked = socket.close(code, &reason).await;
                        if asked.is_ok() {
                            let reason = self.sanitizer.known(&reason);
                            self.record_close(StreamDirection::Sent, close_text(code, &reason));
                            closing = Some(Closing {
                                give_up: tokio::time::Instant::now() + self.timing.close_wait,
                                code,
                                reason,
                            });
                        }
                        let _ = done.send(asked);
                    }
                    Command::Drop => {
                        self.record_close(
                            StreamDirection::Sent,
                            "Dropped without a close frame".to_owned(),
                        );
                        return End::User { code: None, reason: String::new() };
                    }
                },
                received = socket.next() => match received.map(|r| r.event) {
                    None => return End::Cancelled,
                    Some(Event::Text(text)) => {
                        self.record_message(StreamDirection::Received, &Outgoing::Text(text));
                    }
                    Some(Event::Binary(data)) => {
                        self.record_message(StreamDirection::Received, &Outgoing::Binary(data));
                    }
                    // Shown with the ping settings, in a later slice.
                    Some(Event::Ping(_) | Event::Pong(_)) => {}
                    Some(Event::Closed { code, reason }) => {
                        let reason = self.sanitizer.known(&reason);
                        if closing.is_some() {
                            return End::User { code, reason };
                        }
                        self.record_close(StreamDirection::Received, close_text(code, &reason));
                        return End::Server { code, reason };
                    }
                    Some(Event::Lost) => {
                        return match closing.take() {
                            Some(Closing { code, reason, .. }) => End::User { code, reason },
                            None => End::Lost,
                        };
                    }
                    Some(Event::TooLarge) => return End::Failed(problem::too_large()),
                    Some(Event::Violation) => {
                        return End::Failed(problem::problem(
                            Reason::Protocol,
                            "The server broke the WebSocket protocol.",
                        ));
                    }
                },
                () = tokio::time::sleep_until(due), if self.dirty => self.tick(),
            }
            // A connection that never pauses must still be announced.
            if self.dirty && tokio::time::Instant::now() >= self.ticked + self.timing.tick {
                self.tick();
            }
        }
    }

    fn handshake(&mut self, shown: Handshake, url: &Url, took: Duration) -> StreamHandshake {
        StreamHandshake {
            status: shown.status,
            headers: shown_headers(shown.headers, &mut self.sanitizer),
            url: self.sanitizer.text(url.as_str()),
            duration_ms: u32::try_from(took.as_millis()).unwrap_or(u32::MAX),
            subprotocol: shown.subprotocol.map(|s| self.sanitizer.known(&s)),
        }
    }

    async fn follow_websocket(
        &mut self,
        prepared: Prepared,
        settings: &NetworkSettings,
        run: &WebSocketRun,
    ) -> StreamStatus {
        let mut url = prepared.request.url;
        let scheme = if url.scheme() == "https" { "wss" } else { "ws" };
        // Allowed between these schemes, so it cannot fail.
        let _ = url.set_scheme(scheme);
        let target = Target {
            url,
            headers: prepared.request.headers,
            subprotocols: run.subprotocols.clone(),
            max_message_bytes: MAX_MESSAGE_BYTES,
        };
        let proxy = settings
            .proxy_url
            .as_deref()
            .is_some_and(|p| !p.trim().is_empty());
        let mut was_live = false;
        let mut delay = self.timing.retry_default;
        let mut attempt = 0;
        loop {
            let began = Instant::now();
            let opened = websocket::connect(&target, settings, self.cancel.clone()).await;
            let problem = match opened {
                Ok((socket, shown)) => {
                    let handshake = self.handshake(shown, &target.url, began.elapsed());
                    if was_live {
                        self.note(StreamRowKind::Resume, "Reconnected", None);
                    }
                    was_live = true;
                    attempt = 0;
                    delay = self.timing.retry_default;
                    self.note(StreamRowKind::Open, "Connected", None);
                    let (sender, mut commands) = mpsc::unbounded_channel();
                    set(&run.socket, Some(sender));
                    self.status(StreamStatus::Live { handshake });
                    let end = self.talk(socket, &mut commands).await;
                    set(&run.socket, None);
                    // A disconnect that arrived as the connection ended still counts.
                    let asked_to_end = std::iter::from_fn(|| commands.try_recv().ok())
                        .any(|c| matches!(c, Command::Close { .. } | Command::Drop));
                    if asked_to_end && !matches!(end, End::User { .. }) {
                        return by_user();
                    }
                    match end {
                        End::User { code, reason } => {
                            return closed(StreamClosedBy::User, code, reason);
                        }
                        End::Cancelled => return by_user(),
                        End::Server { code, reason } if !run.reconnect => {
                            return closed(StreamClosedBy::Server, code, reason);
                        }
                        End::Lost if !run.reconnect => {
                            return StreamStatus::Lost {
                                problem: problem::lost(),
                            };
                        }
                        End::Failed(problem) => return StreamStatus::Lost { problem },
                        End::Server { .. } => problem::problem(
                            Reason::ConnectionLost,
                            "The server closed the connection.",
                        ),
                        End::Lost => problem::lost(),
                    }
                }
                Err(error) => match connect_problem(error, proxy, &mut self.sanitizer) {
                    None => return by_user(),
                    // Never live, or the server answered and said no.
                    Some(problem) if !was_live || problem.reply.is_some() => {
                        return StreamStatus::Failed { problem };
                    }
                    Some(problem) => problem,
                },
            };

            attempt += 1;
            let wait = delay
                .max(self.timing.retry_floor)
                .min(self.timing.retry_cap);
            delay = wait.saturating_mul(2);
            let delay_ms = u32::try_from(wait.as_millis()).unwrap_or(u32::MAX);
            if attempt == 1 {
                self.note(StreamRowKind::Drop, &problem.message, None);
            }
            self.note(StreamRowKind::Wait, "Waiting to reconnect", Some(delay_ms));
            self.status(StreamStatus::Reconnecting {
                attempt,
                delay_ms,
                problem,
            });
            tokio::select! {
                biased;
                () = self.cancel.cancelled() => return by_user(),
                () = tokio::time::sleep(wait) => {}
            }
        }
    }

    /// Runs until the connection ends for good.
    pub async fn run_websocket(
        mut self,
        prepared: Result<Prepared, StreamProblem>,
        settings: NetworkSettings,
        run: WebSocketRun,
    ) {
        self.status(StreamStatus::Connecting);
        let end = match prepared {
            Err(problem) => StreamStatus::Failed { problem },
            Ok(prepared) => {
                self.sanitizer.add_secrets(&prepared.secrets);
                self.follow_websocket(prepared, &settings, &run).await
            }
        };
        self.finish(end);
    }
}
