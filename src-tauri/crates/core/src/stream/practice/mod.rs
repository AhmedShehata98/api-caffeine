//! A small server on this computer with streams and sockets to try the app on.
//!
//! A practice connection is saved as `practice:<example>`; the port and token are filled in
//! when it connects. The server listens on loopback only, answers only requests that name
//! its token and address, and stops when the last practice session has ended.

mod chat;
mod llm;
mod sse;

use std::collections::HashMap;
use std::net::Ipv4Addr;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio_util::sync::CancellationToken;

use super::model::StreamPracticeAct;
use crate::failure::Failure;

pub const SCHEME: &str = "practice:";
/// The query parameter that says which connection an event stream belongs to.
pub(super) const STREAM_PARAM: &str = "stream";

/// The longest request head, and body, the server reads.
const MAX_HEAD: usize = 16 * 1024;
/// A question with images is this large at most.
const MAX_BODY: usize = 32 * 1024 * 1024;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);

pub struct Practice {
    port: u16,
    token: String,
    cancel: CancellationToken,
    acts: Acts,
}

/// What each event stream was asked to do next, by connection.
#[derive(Clone, Default)]
struct Acts(Arc<Mutex<HashMap<String, StreamPracticeAct>>>);

impl Acts {
    fn lock(&self) -> MutexGuard<'_, HashMap<String, StreamPracticeAct>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Takes what was asked of this stream, if `wanted`.
    fn take(
        &self,
        stream: &str,
        wanted: impl Fn(StreamPracticeAct) -> bool,
    ) -> Option<StreamPracticeAct> {
        let mut acts = self.lock();
        let act = *acts.get(stream).filter(|act| wanted(**act))?;
        acts.remove(stream);
        Some(act)
    }
}

/// What every connection to the server is checked against and shares.
struct Shared {
    port: u16,
    token: String,
    room: Arc<chat::Room>,
    acts: Acts,
}

impl Drop for Practice {
    fn drop(&mut self) {
        self.cancel.cancel();
    }
}

fn unavailable(_: impl std::fmt::Display) -> Failure {
    Failure::Validation("The practice server could not start on this computer.".to_owned())
}

impl Practice {
    /// Listens on a free loopback port. Must run inside a Tokio runtime.
    pub fn start() -> Result<Arc<Practice>, Failure> {
        let listener =
            std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(unavailable)?;
        listener.set_nonblocking(true).map_err(unavailable)?;
        let port = listener.local_addr().map_err(unavailable)?.port();
        let listener = TcpListener::from_std(listener).map_err(unavailable)?;
        let mut random = [0u8; 16];
        getrandom::fill(&mut random).map_err(unavailable)?;
        let token: String = random.iter().map(|b| format!("{b:02x}")).collect();
        let cancel = CancellationToken::new();
        let shared = Arc::new(Shared {
            port,
            token: token.clone(),
            room: Arc::default(),
            acts: Acts::default(),
        });
        let acts = shared.acts.clone();
        tokio::spawn(accept(listener, shared, cancel.clone()));
        Ok(Arc::new(Practice {
            port,
            token,
            cancel,
            acts,
        }))
    }

    /// Asks the event stream of one connection to misbehave, once.
    pub(super) fn ask(&self, stream: &str, act: StreamPracticeAct) {
        self.acts.lock().insert(stream.to_owned(), act);
    }

    /// Drops what was asked of an earlier session.
    pub(super) fn forget(&self, stream: &str) {
        self.acts.lock().remove(stream);
    }

    /// The address of an example, or `None` when there is no such example.
    pub fn url(&self, example: &str) -> Option<String> {
        if sse::Example::named(example).is_none() && llm::Example::named(example).is_none() {
            chat::Example::named(example)?;
        }
        Some(format!(
            "http://127.0.0.1:{}/{}/{example}",
            self.port, self.token
        ))
    }
}

async fn accept(listener: TcpListener, shared: Arc<Shared>, cancel: CancellationToken) {
    loop {
        let accepted = tokio::select! {
            () = cancel.cancelled() => return,
            accepted = listener.accept() => accepted,
        };
        let Ok((socket, _)) = accepted else {
            // Out of file handles or the like; do not spin.
            tokio::time::sleep(Duration::from_millis(100)).await;
            continue;
        };
        let (shared, cancel) = (Arc::clone(&shared), cancel.clone());
        tokio::spawn(async move {
            tokio::select! {
                () = cancel.cancelled() => {}
                () = serve(socket, &shared) => {}
            }
        });
    }
}

struct Head {
    path: String,
    host: String,
    last_event_id: Option<String>,
    /// Set when the request asks for a WebSocket.
    socket_key: Option<String>,
    body: Vec<u8>,
}

/// Reads one request, body included, so closing does not reset the connection.
async fn read_request(socket: &mut TcpStream) -> Option<Head> {
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 4096];
    let end = loop {
        if let Some(at) = buffer.windows(4).position(|w| w == b"\r\n\r\n") {
            break at + 4;
        }
        if buffer.len() > MAX_HEAD {
            return None;
        }
        let read = socket.read(&mut chunk).await.ok().filter(|n| *n > 0)?;
        buffer.extend_from_slice(&chunk[..read]);
    };
    let text = String::from_utf8_lossy(&buffer[..end]).into_owned();
    let mut lines = text.split("\r\n");
    let path = lines.next()?.split_whitespace().nth(1)?.to_owned();
    let mut host = String::new();
    let mut last_event_id = None;
    let mut length = 0usize;
    let mut socket_key = None;
    for (name, value) in lines.filter_map(|line| line.split_once(':')) {
        let value = value.trim();
        match name.to_ascii_lowercase().as_str() {
            "host" => host = value.to_owned(),
            "last-event-id" => last_event_id = Some(value.to_owned()),
            "sec-websocket-key" => socket_key = Some(value.to_owned()),
            "content-length" => length = value.parse().ok()?,
            _ => {}
        }
    }
    if length > MAX_BODY {
        return None;
    }
    let mut body = buffer.split_off(end);
    while body.len() < length {
        let read = socket.read(&mut chunk).await.ok().filter(|n| *n > 0)?;
        body.extend_from_slice(&chunk[..read]);
    }
    Some(Head {
        path,
        host,
        last_event_id,
        socket_key,
        body,
    })
}

async fn not_found(mut socket: TcpStream) {
    let _ = socket
        .write_all(b"HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n")
        .await;
}

async fn unavailable_now(mut socket: TcpStream) {
    let _ = socket
        .write_all(
            b"HTTP/1.1 503 Service Unavailable\r\ncontent-type: text/plain\r\n\
              content-length: 34\r\nconnection: close\r\n\r\nRefused because the test asked it.",
        )
        .await;
}

async fn serve(mut socket: TcpStream, shared: &Shared) {
    let Ok(Some(head)) = tokio::time::timeout(REQUEST_TIMEOUT, read_request(&mut socket)).await
    else {
        return;
    };
    let (path, query) = head.path.split_once('?').unwrap_or((&head.path, ""));
    // Another website can make a browser call this port, but knows neither.
    let example = (head.host == format!("127.0.0.1:{}", shared.port))
        .then(|| {
            path.strip_prefix('/')?
                .strip_prefix(shared.token.as_str())?
                .strip_prefix('/')
        })
        .flatten()
        .unwrap_or_default();
    match &head.socket_key {
        Some(key) => match chat::Example::named(example) {
            Some(example) => {
                let name = url::form_urlencoded::parse(query.as_bytes())
                    .find_map(|(key, value)| (key == "name").then_some(value));
                chat::serve(
                    socket,
                    example,
                    key,
                    name.as_deref(),
                    Arc::clone(&shared.room),
                )
                .await;
            }
            None => not_found(socket).await,
        },
        None if llm::Example::named(example).is_some() => {
            if let Some(example) = llm::Example::named(example) {
                llm::serve(socket, example, &head.body).await;
            }
        }
        None => match sse::Example::named(example) {
            Some(example) => {
                let last_event_id = head.last_event_id.and_then(|id| id.parse().ok());
                let stream = url::form_urlencoded::parse(query.as_bytes())
                    .find_map(|(key, value)| (key == STREAM_PARAM).then_some(value))
                    .unwrap_or_default();
                let refuse = |act| act == StreamPracticeAct::Refuse;
                if shared.acts.take(&stream, refuse).is_some() {
                    unavailable_now(socket).await;
                } else {
                    sse::serve(socket, example, last_event_id, &shared.acts, &stream).await;
                }
            }
            None => not_found(socket).await,
        },
    }
}
