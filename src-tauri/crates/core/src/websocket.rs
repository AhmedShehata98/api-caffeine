//! A WebSocket client on the same network settings as requests. It knows nothing about
//! what is sent over it: GraphQL subscriptions and Streaming build on it.
//! Contract: `docs/features/streaming/IMPLEMENTATION_PLAN.md` §9.
//!
//! It never reconnects, never gives up on a silent connection and never follows a
//! redirect (neither do browsers). Dropping a [`WebSocket`] cuts the connection without
//! a close frame.

use std::time::{Duration, Instant};

use base64::{Engine as _, engine::general_purpose::STANDARD};
use futures_util::{SinkExt as _, StreamExt as _};
use http_body_util::{BodyExt as _, Empty};
use hyper::body::{Bytes, Incoming};
use hyper::client::conn::http1;
use hyper_util::rt::TokioIo;
use reqwest::StatusCode;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::net::TcpStream;
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::error::{Error as WsError, ProtocolError};
use tokio_tungstenite::tungstenite::handshake::client::generate_key;
use tokio_tungstenite::tungstenite::handshake::derive_accept_key;
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
use tokio_tungstenite::tungstenite::protocol::{CloseFrame, Role, WebSocketConfig};
use tokio_util::sync::CancellationToken;
use url::Url;

use crate::failure::Failure;
use crate::http::{self, NetworkProblem, NetworkSettings};
use crate::request::{HttpMethod, PreparedRequest, percent_decode};

/// How much of a refusal's body is kept.
const MAX_REPLY_BYTES: usize = 64 * 1024;
/// The longest reason of a close frame.
const MAX_REASON_BYTES: usize = 123;
/// The longest payload of a ping.
const MAX_PING_BYTES: usize = 125;

/// Set by the handshake itself, so the caller's own values are dropped. Extensions are
/// dropped too: a server that accepts one would send what cannot be read here.
const OWN_HEADERS: [&str; 6] = [
    "connection",
    "upgrade",
    "sec-websocket-version",
    "sec-websocket-key",
    "sec-websocket-protocol",
    "sec-websocket-extensions",
];

#[derive(Debug, Clone)]
pub struct Target {
    /// `ws` or `wss`; `http` and `https` mean the same.
    pub url: Url,
    pub headers: Vec<(String, String)>,
    /// Offered to the server, in order of preference.
    pub subprotocols: Vec<String>,
    /// The largest message either side may send.
    pub max_message_bytes: usize,
}

/// What the server or the proxy answered.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reply {
    pub status: u16,
    /// Lower-case names, one entry per name, in the order first seen.
    pub headers: Vec<(String, Vec<String>)>,
    /// The start of the body; empty for an accepted handshake.
    pub body: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Handshake {
    pub status: u16,
    pub headers: Vec<(String, Vec<String>)>,
    /// The one the server chose, if it chose one.
    pub subprotocol: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConnectError {
    Cancelled,
    /// The address, a header or the proxy setting cannot be used. Nothing was sent.
    Invalid(Failure),
    Network(NetworkProblem),
    /// The server answered, but did not switch to WebSocket.
    Refused(Reply),
    /// The proxy would not open a way to the server.
    ProxyRefused(Reply),
    /// The server switched, but not as the protocol says.
    NotWebSocket(&'static str),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    Text(String),
    Binary(Vec<u8>),
    /// Already answered with a pong.
    Ping(Vec<u8>),
    Pong(Vec<u8>),
    /// The server's close frame. No code means it sent none (1005).
    Closed {
        code: Option<u16>,
        reason: String,
    },
    /// The connection ended without a close frame (1006).
    Lost,
    /// A message over the limit. The connection is over.
    TooLarge,
    /// The server broke the protocol. The connection is over.
    Violation,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Received {
    pub at: Instant,
    pub event: Event,
}

trait Io: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Io for T {}

pub struct WebSocket {
    stream: WebSocketStream<Box<dyn Io>>,
    cancel: CancellationToken,
    max_message_bytes: usize,
    /// The close that is still being answered, so a dropped `next` does not lose it.
    closing: Option<Received>,
    done: bool,
}

fn invalid(message: &str) -> ConnectError {
    ConnectError::Invalid(Failure::Validation(message.into()))
}

fn closed() -> Failure {
    Failure::Network("The connection is closed.".into())
}

/// The address as HTTP writes it.
fn http_url(url: &Url) -> Result<Url, ConnectError> {
    let scheme = match url.scheme() {
        "ws" | "http" => "http",
        "wss" | "https" => "https",
        _ => {
            return Err(invalid(
                "Enter an address that starts with ws:// or wss://.",
            ));
        }
    };
    let mut url = url.clone();
    url.set_scheme(scheme)
        .map_err(|()| invalid("The address is not valid."))?;
    if url.host_str().is_none() {
        return Err(invalid("The address is not valid."));
    }
    url.set_fragment(None);
    Ok(url)
}

/// The caller's headers and those of the handshake.
fn handshake_headers(target: &Target, key: &str) -> Result<Vec<(String, String)>, ConnectError> {
    let mut headers: Vec<(String, String)> = target
        .headers
        .iter()
        .filter(|(name, _)| !OWN_HEADERS.iter().any(|own| name.eq_ignore_ascii_case(own)))
        .cloned()
        .collect();
    headers.push(("connection".into(), "Upgrade".into()));
    headers.push(("upgrade".into(), "websocket".into()));
    headers.push(("sec-websocket-version".into(), "13".into()));
    headers.push(("sec-websocket-key".into(), key.into()));
    if !target.subprotocols.is_empty() {
        headers.push((
            "sec-websocket-protocol".into(),
            target.subprotocols.join(", "),
        ));
    }
    let valid = headers.iter().all(|(name, value)| {
        HeaderName::from_bytes(name.as_bytes()).is_ok() && HeaderValue::from_str(value).is_ok()
    });
    if !valid {
        return Err(invalid(
            "A header or subprotocol has a character that cannot be sent.",
        ));
    }
    Ok(headers)
}

/// `Basic` credentials from the login in a URL, if it has one.
fn basic_auth(url: &Url) -> Option<String> {
    if url.username().is_empty() && url.password().is_none() {
        return None;
    }
    let user = percent_decode(url.username())?;
    let password = percent_decode(url.password().unwrap_or_default())?;
    Some(format!(
        "Basic {}",
        STANDARD.encode(format!("{user}:{password}"))
    ))
}

fn authority(url: &Url) -> Option<String> {
    Some(format!(
        "{}:{}",
        url.host_str()?,
        url.port_or_known_default()?
    ))
}

/// The reply to the handshake, from reqwest or through a tunnel of our own.
enum Answer {
    Direct(reqwest::Response),
    Tunnelled(hyper::Response<Incoming>),
}

impl Answer {
    fn status(&self) -> StatusCode {
        match self {
            Answer::Direct(response) => response.status(),
            Answer::Tunnelled(response) => response.status(),
        }
    }

    fn headers(&self) -> &HeaderMap {
        match self {
            Answer::Direct(response) => response.headers(),
            Answer::Tunnelled(response) => response.headers(),
        }
    }

    /// The reply with the start of its body. What arrived is kept even if the rest does
    /// not.
    async fn into_reply(self, timeout: Duration) -> Reply {
        let status = self.status().as_u16();
        let headers = http::header_list(self.headers());
        let mut body = Vec::new();
        let read = async {
            match self {
                Answer::Direct(mut response) => {
                    while body.len() < MAX_REPLY_BYTES {
                        let Ok(Some(chunk)) = response.chunk().await else {
                            break;
                        };
                        body.extend_from_slice(&chunk);
                    }
                }
                Answer::Tunnelled(mut response) => {
                    while body.len() < MAX_REPLY_BYTES {
                        let Some(Ok(frame)) = response.body_mut().frame().await else {
                            break;
                        };
                        if let Some(chunk) = frame.data_ref() {
                            body.extend_from_slice(chunk);
                        }
                    }
                }
            }
        };
        let _ = tokio::time::timeout(timeout, read).await;
        body.truncate(MAX_REPLY_BYTES);
        Reply {
            status,
            headers,
            body,
        }
    }

    async fn upgrade(self) -> Option<Box<dyn Io>> {
        match self {
            Answer::Direct(response) => Some(Box::new(response.upgrade().await.ok()?)),
            Answer::Tunnelled(response) => Some(Box::new(TokioIo::new(
                hyper::upgrade::on(response).await.ok()?,
            ))),
        }
    }
}

/// Sends one request over `io`, keeping the connection open for an upgrade.
async fn send_over(
    io: impl AsyncRead + AsyncWrite + Unpin + Send + 'static,
    request: hyper::Request<Empty<Bytes>>,
) -> Result<hyper::Response<Incoming>, NetworkProblem> {
    let (mut sender, connection) = http1::handshake(TokioIo::new(io))
        .await
        .map_err(|_| NetworkProblem::NoConnection)?;
    // Ends with the reply, the upgrade or the drop of `sender`.
    tokio::spawn(connection.with_upgrades());
    sender
        .send_request(request)
        .await
        .map_err(|_| NetworkProblem::NoConnection)
}

/// `ws://` through an HTTP proxy. A forwarded request often loses its upgrade there, so
/// a tunnel is opened first, as browsers do.
async fn tunnel(
    proxy: &Url,
    url: &Url,
    headers: &[(String, String)],
    timeout: Duration,
) -> Result<Answer, ConnectError> {
    let network = |problem| ConnectError::Network(problem);
    let unusable = || invalid("The address is not valid.");
    let target = authority(url).ok_or_else(unusable)?;
    let tcp = TcpStream::connect(authority(proxy).ok_or_else(unusable)?.as_str())
        .await
        .map_err(|_| network(NetworkProblem::NoConnection))?;

    let mut connect = hyper::Request::connect(target.as_str()).header("host", target.as_str());
    if let Some(login) = basic_auth(proxy) {
        connect = connect.header("proxy-authorization", login);
    }
    let connect = connect.body(Empty::new()).map_err(|_| unusable())?;
    let opened = send_over(tcp, connect).await.map_err(network)?;
    if !opened.status().is_success() {
        let reply = Answer::Tunnelled(opened).into_reply(timeout).await;
        return Err(ConnectError::ProxyRefused(reply));
    }
    let through = hyper::upgrade::on(opened)
        .await
        .map_err(|_| network(NetworkProblem::NoConnection))?;

    let path = &url[url::Position::BeforePath..url::Position::AfterQuery];
    let mut request = hyper::Request::get(path);
    let has = |wanted: &str| headers.iter().any(|(n, _)| n.eq_ignore_ascii_case(wanted));
    if !has("host") {
        let host = match url.port() {
            Some(port) => format!("{}:{port}", url.host_str().unwrap_or_default()),
            None => url.host_str().unwrap_or_default().to_owned(),
        };
        request = request.header("host", host);
    }
    if let Some(login) = basic_auth(url).filter(|_| !has("authorization")) {
        request = request.header("authorization", login);
    }
    for (name, value) in headers {
        request = request.header(name, value);
    }
    let request = request.body(Empty::new()).map_err(|_| unusable())?;
    let response = send_over(TokioIo::new(through), request)
        .await
        .map_err(network)?;
    Ok(Answer::Tunnelled(response))
}

async fn handshake(
    target: &Target,
    settings: &NetworkSettings,
) -> Result<(Box<dyn Io>, Handshake), ConnectError> {
    let url = http_url(&target.url)?;
    let key = generate_key();
    let headers = handshake_headers(target, &key)?;
    // Also refuses a proxy setting that cannot be used, before anything is sent.
    let client = http::build_client(settings, None).map_err(ConnectError::Invalid)?;
    let proxy = settings
        .proxy_url
        .as_deref()
        .and_then(|p| Url::parse(p.trim()).ok());

    let answer = match proxy {
        Some(proxy) if url.scheme() == "http" && proxy.scheme() == "http" => {
            tunnel(&proxy, &url, &headers, settings.timeout).await?
        }
        _ => {
            let request = PreparedRequest {
                method: HttpMethod::Get,
                url,
                headers,
                body: None,
                multipart: None,
            };
            let response = http::open(&client, &request, false)
                .await
                .map_err(ConnectError::Network)?;
            Answer::Direct(response)
        }
    };

    if answer.status() != StatusCode::SWITCHING_PROTOCOLS {
        return Err(ConnectError::Refused(
            answer.into_reply(settings.timeout).await,
        ));
    }
    let header = |name: &str| {
        answer
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(str::trim)
    };
    if header("sec-websocket-accept") != Some(derive_accept_key(key.as_bytes()).as_str()) {
        return Err(ConnectError::NotWebSocket(
            "The server did not answer the handshake key.",
        ));
    }
    let subprotocol = header("sec-websocket-protocol").map(str::to_owned);
    if subprotocol
        .as_ref()
        .is_some_and(|chosen| !target.subprotocols.contains(chosen))
    {
        return Err(ConnectError::NotWebSocket(
            "The server chose a subprotocol that was not offered.",
        ));
    }
    let shown = Handshake {
        status: answer.status().as_u16(),
        headers: http::header_list(answer.headers()),
        subprotocol,
    };
    let io = answer
        .upgrade()
        .await
        .ok_or(ConnectError::Network(NetworkProblem::NoConnection))?;
    Ok((io, shown))
}

/// Opens the connection. The handshake is limited by the timeout in `settings`; after it
/// nothing is. The token stops the handshake and, later, every read and write.
pub async fn connect(
    target: &Target,
    settings: &NetworkSettings,
    cancel: CancellationToken,
) -> Result<(WebSocket, Handshake), ConnectError> {
    let limited = tokio::time::timeout(settings.timeout, handshake(target, settings));
    let (io, shown) = tokio::select! {
        biased;
        () = cancel.cancelled() => return Err(ConnectError::Cancelled),
        result = limited => result
            .map_err(|_| ConnectError::Network(NetworkProblem::TimedOut))??,
    };
    let config = WebSocketConfig::default()
        .max_message_size(Some(target.max_message_bytes))
        .max_frame_size(Some(target.max_message_bytes));
    let socket = WebSocket {
        stream: WebSocketStream::from_raw_socket(io, Role::Client, Some(config)).await,
        cancel,
        max_message_bytes: target.max_message_bytes,
        closing: None,
        done: false,
    };
    Ok((socket, shown))
}

impl WebSocket {
    /// The next thing from the server, or `None` when the connection is over or the token
    /// was cancelled. Safe to drop while waiting, as in `select!`.
    pub async fn next(&mut self) -> Option<Received> {
        if self.done {
            return None;
        }
        let cancel = self.cancel.clone();
        tokio::select! {
            biased;
            () = cancel.cancelled() => None,
            received = self.read() => received,
        }
    }

    async fn read(&mut self) -> Option<Received> {
        while self.closing.is_none() {
            let message = self.stream.next().await;
            let at = Instant::now();
            let event = match message {
                Some(Ok(Message::Text(text))) => Event::Text(text.as_str().to_owned()),
                Some(Ok(Message::Binary(data))) => Event::Binary(data.to_vec()),
                Some(Ok(Message::Ping(data))) => Event::Ping(data.to_vec()),
                Some(Ok(Message::Pong(data))) => Event::Pong(data.to_vec()),
                // Never returned when reading.
                Some(Ok(Message::Frame(_))) => continue,
                Some(Ok(Message::Close(frame))) => {
                    let (code, reason) = match frame {
                        Some(f) => (Some(f.code.into()), f.reason.as_str().to_owned()),
                        None => (None, String::new()),
                    };
                    self.closing = Some(Received {
                        at,
                        event: Event::Closed { code, reason },
                    });
                    continue;
                }
                Some(Err(error)) => {
                    self.done = true;
                    match error {
                        WsError::Capacity(_) => Event::TooLarge,
                        WsError::Protocol(ProtocolError::ResetWithoutClosingHandshake) => {
                            Event::Lost
                        }
                        WsError::Protocol(_) | WsError::Utf8(_) => Event::Violation,
                        _ => Event::Lost,
                    }
                }
                None => {
                    self.done = true;
                    Event::Lost
                }
            };
            return Some(Received { at, event });
        }
        // Sends the answering close frame. The server may be gone by now.
        let _ = self.stream.flush().await;
        self.done = true;
        self.closing.take()
    }

    async fn write(&mut self, message: Message) -> Result<(), Failure> {
        if self.done || self.closing.is_some() {
            return Err(closed());
        }
        let cancel = self.cancel.clone();
        tokio::select! {
            biased;
            () = cancel.cancelled() => Err(http::cancelled()),
            sent = self.stream.send(message) => sent.map_err(|_| closed()),
        }
    }

    fn check_size(&self, bytes: usize) -> Result<(), Failure> {
        if bytes > self.max_message_bytes {
            return Err(Failure::ResourceLimit(
                "The message exceeds the size limit.".into(),
            ));
        }
        Ok(())
    }

    pub async fn send_text(&mut self, text: String) -> Result<(), Failure> {
        self.check_size(text.len())?;
        self.write(Message::text(text)).await
    }

    pub async fn send_binary(&mut self, data: Vec<u8>) -> Result<(), Failure> {
        self.check_size(data.len())?;
        self.write(Message::binary(data)).await
    }

    /// Returns when the ping left, to time the pong against.
    pub async fn ping(&mut self, payload: Vec<u8>) -> Result<Instant, Failure> {
        if payload.len() > MAX_PING_BYTES {
            return Err(Failure::Validation(
                "A ping carries at most 125 bytes.".into(),
            ));
        }
        let sent = Instant::now();
        self.write(Message::Ping(payload.into())).await?;
        Ok(sent)
    }

    /// Asks the server to close. Keep calling [`Self::next`] for its answer, and drop the
    /// socket if none comes. Without a code, no reason is sent either.
    pub async fn close(&mut self, code: Option<u16>, reason: &str) -> Result<(), Failure> {
        let frame = match code {
            None => None,
            Some(code) => {
                if !CloseCode::from(code).is_allowed() {
                    return Err(Failure::Validation(format!(
                        "{code} is not a close code that may be sent."
                    )));
                }
                if reason.len() > MAX_REASON_BYTES {
                    return Err(Failure::Validation(
                        "A close reason has at most 123 bytes.".into(),
                    ));
                }
                Some(CloseFrame {
                    code: CloseCode::from(code),
                    reason: reason.to_owned().into(),
                })
            }
        };
        self.write(Message::Close(frame)).await
    }
}
