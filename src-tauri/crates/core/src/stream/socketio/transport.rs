//! How Engine.IO packets travel: long-polling, then a WebSocket in its place.

use std::time::Duration;

use reqwest::Client;
use reqwest::header::{CONTENT_TYPE, HeaderName, HeaderValue};
use serde::Deserialize;
use serde_json::Value;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;
use tokio_util::sync::CancellationToken;
use url::Url;

use super::super::model::{
    SocketIoTransport, StreamProblem, StreamProblemReason as Reason, StreamReply,
};
use super::super::problem;
use super::packet::{self, Engine, SEPARATOR};
use crate::failure::Failure;
use crate::http::{self, NetworkSettings};
use crate::websocket::{self, ConnectError, Event, Target, WebSocket};

/// What arrives.
pub enum Frame {
    Packet(String),
    Binary(Vec<u8>),
    Closed { code: Option<u16>, reason: String },
    Lost,
    TooLarge,
    Violation,
}

/// Why nothing could be opened.
pub enum OpenError {
    Socket(ConnectError),
    /// What the server answered is not an Engine.IO session.
    Problem(StreamProblem),
    /// An HTTP reply in place of one.
    Refused(StreamReply),
}

impl From<ConnectError> for OpenError {
    fn from(error: ConnectError) -> OpenError {
        OpenError::Socket(error)
    }
}

/// What the server says of the session it opened.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Opened {
    pub sid: String,
    #[serde(default)]
    pub upgrades: Vec<String>,
    pub ping_interval: u64,
    pub ping_timeout: u64,
}

pub struct Request {
    /// `http` or `https`, with the path and the user's own parameters.
    pub url: Url,
    pub headers: Vec<(String, String)>,
    pub max_message_bytes: usize,
}

impl Request {
    fn address(&self, transport: &str, sid: Option<&str>) -> Url {
        let mut url = self.url.clone();
        {
            let mut query = url.query_pairs_mut();
            query
                .append_pair("EIO", "4")
                .append_pair("transport", transport);
            if let Some(sid) = sid {
                query.append_pair("sid", sid);
            }
        }
        url
    }

    fn socket_target(&self, sid: Option<&str>) -> Target {
        let mut url = self.address("websocket", sid);
        let scheme = if url.scheme() == "https" { "wss" } else { "ws" };
        // Allowed between these schemes, so it cannot fail.
        let _ = url.set_scheme(scheme);
        Target {
            url,
            headers: self.headers.clone(),
            subprotocols: Vec::new(),
            max_message_bytes: self.max_message_bytes,
        }
    }
}

fn not_socket_io() -> OpenError {
    OpenError::Problem(problem::problem(
        Reason::Protocol,
        "This does not look like a Socket.IO server. Check the address and the path.",
    ))
}

pub fn old_version() -> StreamProblem {
    problem::problem(
        Reason::UnsupportedVersion,
        "This is a Socket.IO 2 server, which is not supported. Version 3 or later works.",
    )
}

fn opened(packet: &str) -> Result<Opened, OpenError> {
    match packet::engine(packet) {
        Some(Engine::Open(json)) => serde_json::from_str(json).map_err(|_| not_socket_io()),
        _ => Err(not_socket_io()),
    }
}

/// The long-polling side: one `GET` waiting at a time, and a `POST` for each packet.
pub struct Poller {
    client: Client,
    url: Url,
    headers: Vec<(String, String)>,
    frames: mpsc::Receiver<Frame>,
    reading: JoinHandle<()>,
}

impl Drop for Poller {
    fn drop(&mut self) {
        self.reading.abort();
    }
}

fn with_headers(
    mut request: reqwest::RequestBuilder,
    headers: &[(String, String)],
) -> reqwest::RequestBuilder {
    for (name, value) in headers {
        if let (Ok(name), Ok(value)) = (
            HeaderName::from_bytes(name.as_bytes()),
            HeaderValue::from_str(value),
        ) {
            request = request.header(name, value);
        }
    }
    request
}

/// The body, up to `limit` bytes. `None` when it is larger or broke off.
async fn body(response: reqwest::Response, limit: usize) -> Result<Vec<u8>, Frame> {
    let mut response = response;
    let mut all = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| Frame::Lost)? {
        all.extend_from_slice(&chunk);
        if all.len() > limit {
            return Err(Frame::TooLarge);
        }
    }
    Ok(all)
}

fn frame(packet: &str) -> Frame {
    use base64::{Engine as _, engine::general_purpose::STANDARD};
    match packet.strip_prefix('b') {
        Some(data) => STANDARD
            .decode(data)
            .map_or(Frame::Violation, Frame::Binary),
        None => Frame::Packet(packet.to_owned()),
    }
}

async fn read(
    client: Client,
    url: Url,
    headers: Vec<(String, String)>,
    limit: usize,
    frames: mpsc::Sender<Frame>,
) {
    loop {
        let reply = with_headers(client.get(url.clone()), &headers).send().await;
        let text = match reply {
            Ok(response) if response.status().is_success() => body(response, limit).await,
            _ => Err(Frame::Lost),
        };
        match text {
            Ok(text) => {
                for packet in String::from_utf8_lossy(&text).split(SEPARATOR) {
                    if frames.send(frame(packet)).await.is_err() {
                        return;
                    }
                }
            }
            Err(end) => {
                let _ = frames.send(end).await;
                return;
            }
        }
    }
}

pub enum Link {
    Polling(Poller),
    Socket(Box<WebSocket>),
}

impl Link {
    /// Safe to drop while waiting, as in `select!`. `None` when it was cancelled.
    pub async fn next(&mut self) -> Option<Frame> {
        match self {
            Link::Polling(poller) => Some(poller.frames.recv().await.unwrap_or(Frame::Lost)),
            Link::Socket(socket) => loop {
                return Some(match socket.next().await?.event {
                    Event::Text(text) => Frame::Packet(text),
                    Event::Binary(data) => Frame::Binary(data),
                    // Engine.IO has pings of its own.
                    Event::Ping(_) | Event::Pong(_) => continue,
                    Event::Closed { code, reason } => Frame::Closed { code, reason },
                    Event::Lost => Frame::Lost,
                    Event::TooLarge => Frame::TooLarge,
                    Event::Violation => Frame::Violation,
                });
            },
        }
    }

    pub async fn send(&mut self, packet: String) -> Result<(), Failure> {
        match self {
            Link::Socket(socket) => socket.send_text(packet).await,
            Link::Polling(poller) => {
                let request = with_headers(poller.client.post(poller.url.clone()), &poller.headers)
                    .header(CONTENT_TYPE, "text/plain;charset=UTF-8")
                    .body(packet);
                match request.send().await {
                    Ok(reply) if reply.status().is_success() => Ok(()),
                    _ => Err(Failure::Network("The connection is closed.".into())),
                }
            }
        }
    }

    /// The bytes that follow a binary event.
    pub async fn send_binary(&mut self, data: Vec<u8>) -> Result<(), Failure> {
        use base64::{Engine as _, engine::general_purpose::STANDARD};
        match self {
            Link::Socket(socket) => socket.send_binary(data).await,
            Link::Polling(_) => self.send(format!("b{}", STANDARD.encode(data))).await,
        }
    }

    /// Says goodbye. A server that is gone needs none.
    pub async fn close(mut self) {
        if matches!(self, Link::Polling(_)) {
            let _ = self.send("1".to_owned()).await;
        } else if let Link::Socket(socket) = &mut self {
            let _ = socket.close(Some(1000), "").await;
        }
    }
}

/// An open Engine.IO session.
pub struct Session {
    pub link: Link,
    pub opened: Opened,
    /// The reply that opened it.
    pub handshake: websocket::Handshake,
    /// How it got there, a line for each step.
    pub steps: Vec<&'static str>,
}

/// Opens a WebSocket and reads what it says first.
async fn first_packet(
    target: &Target,
    settings: &NetworkSettings,
    cancel: CancellationToken,
) -> Result<(WebSocket, websocket::Handshake, String), OpenError> {
    let (mut socket, shown) = websocket::connect(target, settings, cancel).await?;
    match socket.next().await.map(|received| received.event) {
        Some(Event::Text(text)) => Ok((socket, shown, text)),
        None => Err(ConnectError::Cancelled.into()),
        Some(_) => Err(not_socket_io()),
    }
}

/// Moves an open polling session to a WebSocket.
async fn upgrade(
    request: &Request,
    sid: &str,
    settings: &NetworkSettings,
    cancel: CancellationToken,
) -> Option<WebSocket> {
    let (mut socket, _) = websocket::connect(&request.socket_target(Some(sid)), settings, cancel)
        .await
        .ok()?;
    socket.send_text("2probe".to_owned()).await.ok()?;
    match socket.next().await?.event {
        Event::Text(text) if text == "3probe" => {}
        _ => return None,
    }
    socket.send_text("5".to_owned()).await.ok()?;
    Some(socket)
}

async fn poll_open(
    request: &Request,
    settings: &NetworkSettings,
) -> Result<(Client, Opened, websocket::Handshake), OpenError> {
    let network = |e: &reqwest::Error| OpenError::Socket(ConnectError::Network(http::classify(e)));
    let client = http::build_client(settings, None)
        .map_err(|failure| OpenError::Socket(ConnectError::Invalid(failure)))?;
    let response = with_headers(
        client.get(request.address("polling", None)),
        &request.headers,
    )
    .send()
    .await
    .map_err(|e| network(&e))?;
    let status = response.status().as_u16();
    let headers = http::header_list(response.headers());
    let text = body(response, request.max_message_bytes)
        .await
        .map_err(|_| not_socket_io())?;
    let text = String::from_utf8_lossy(&text);
    if status != 200 {
        let unsupported = serde_json::from_str::<Value>(&text)
            .is_ok_and(|reply| reply["code"] == 5 && reply["message"].is_string());
        return Err(if unsupported {
            OpenError::Problem(old_version())
        } else {
            OpenError::Refused(StreamReply {
                status,
                headers: headers
                    .into_iter()
                    .map(|(name, values)| crate::send::HeaderEntry { name, values })
                    .collect(),
                body: text.into_owned(),
            })
        });
    }
    // Version 2 writes the length of each packet before it: `97:0{…}`.
    let length = text.find(':').unwrap_or(0);
    if length > 0 && text[..length].bytes().all(|b| b.is_ascii_digit()) {
        return Err(OpenError::Problem(old_version()));
    }
    let first = text.split(SEPARATOR).next().unwrap_or_default();
    let shown = websocket::Handshake {
        status,
        headers,
        subprotocol: None,
    };
    Ok((client, opened(first)?, shown))
}

pub async fn open(
    request: &Request,
    transport: SocketIoTransport,
    settings: &NetworkSettings,
    cancel: CancellationToken,
) -> Result<Session, OpenError> {
    if transport == SocketIoTransport::Websocket {
        let target = request.socket_target(None);
        let (socket, handshake, first) = first_packet(&target, settings, cancel).await?;
        return Ok(Session {
            opened: opened(&first)?,
            link: Link::Socket(Box::new(socket)),
            handshake,
            steps: vec!["Session opened over a WebSocket"],
        });
    }
    let (client, opened, handshake) = poll_open(request, settings).await?;
    let mut steps = vec!["Session opened by long-polling"];
    if transport == SocketIoTransport::Upgrade && opened.upgrades.iter().any(|u| u == "websocket") {
        match upgrade(request, &opened.sid, settings, cancel).await {
            Some(socket) => {
                steps.push("Upgraded to a WebSocket");
                return Ok(Session {
                    link: Link::Socket(Box::new(socket)),
                    opened,
                    handshake,
                    steps,
                });
            }
            None => steps.push("The upgrade failed; staying on long-polling"),
        }
    }
    let url = request.address("polling", Some(&opened.sid));
    let (sender, frames) = mpsc::channel(64);
    let reading = tokio::spawn(read(
        client.clone(),
        url.clone(),
        request.headers.clone(),
        request.max_message_bytes,
        sender,
    ));
    Ok(Session {
        link: Link::Polling(Poller {
            client,
            url,
            headers: request.headers.clone(),
            frames,
            reading,
        }),
        opened,
        handshake,
        steps,
    })
}

/// Whether a Socket.IO server answers at the usual path of this address. Nothing of the
/// connection's own is sent with the question.
pub async fn speaks_socket_io(url: &Url, settings: &NetworkSettings) -> bool {
    let mut url = url.clone();
    let scheme = match url.scheme() {
        "wss" | "https" => "https",
        _ => "http",
    };
    let _ = url.set_scheme(scheme);
    url.set_path("/socket.io/");
    url.set_query(Some("EIO=4&transport=polling"));
    let Ok(client) = http::build_client(settings, Some(Duration::from_secs(2))) else {
        return false;
    };
    let reply = client.get(url).timeout(Duration::from_secs(2)).send().await;
    let Ok(response) = reply else {
        return false;
    };
    body(response, 4096)
        .await
        .is_ok_and(|text| text.starts_with(b"0{\"sid\""))
}
