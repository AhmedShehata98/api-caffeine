//! The call page: a server on this computer that the user's browser opens, for a webview
//! without WebRTC (FR-86, BR-9).
//!
//! It listens on loopback only. The link holds a token that works once and sets a cookie,
//! so the address the page ends up at holds none. Every request must name this server as
//! its host, and every POST must come from the page itself.

use std::collections::VecDeque;
use std::future::Future;
use std::net::Ipv4Addr;
use std::pin::Pin;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use serde::Serialize;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::Notify;
use tokio_util::sync::CancellationToken;
use ts_rs::TS;

use super::model::{StreamCallAnswer, StreamIceServer};
use crate::failure::Failure;

const MAX_HEAD: usize = 16 * 1024;
const MAX_BODY: usize = 256 * 1024;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);
/// How long a request for the next command waits before it is answered with none.
const POLL: Duration = Duration::from_secs(20);
/// A page that asks for no command for this long is gone.
const GONE_AFTER: Duration = Duration::from_secs(5);

const SECURITY_HEADERS: &str = "cache-control: no-store\r\n\
     referrer-policy: no-referrer\r\n\
     x-content-type-options: nosniff\r\n\
     content-security-policy: default-src 'self'; style-src 'self' 'unsafe-inline'; \
     img-src 'self' data:; media-src 'self' blob: mediastream:; frame-ancestors 'none'\r\n";

/// What the page tells the app.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
#[ts(export, export_to = "stream.ts")]
pub enum CallPageEvent {
    /// The link was used.
    Opened,
    /// The page's own account of the call, as JSON.
    State { json: String },
    /// The tab was closed or reloaded.
    Closed,
}

pub type Answer<T> = Pin<Box<dyn Future<Output = Result<T, Failure>> + Send>>;

/// What the page needs from the app.
pub trait CallHost: Send + Sync + 'static {
    /// A file of the app's own pages and its content type.
    fn asset(&self, path: &str) -> Option<(Vec<u8>, String)>;
    fn servers(&self) -> Result<Vec<StreamIceServer>, Failure>;
    fn offer(&self, sdp: String) -> Answer<StreamCallAnswer>;
    fn end(&self, resource: String) -> Answer<()>;
    fn event(&self, event: CallPageEvent);
}

#[derive(Default)]
struct Page {
    used: bool,
    /// Requests for a command that are waiting now.
    polls: u32,
    /// Counts them all, so a wait for the next one can tell that it came.
    polled: u64,
    gone: bool,
    commands: VecDeque<String>,
}

struct Shared {
    port: u16,
    token: String,
    cookie: String,
    setup: String,
    host: Box<dyn CallHost>,
    page: Mutex<Page>,
    news: Notify,
    cancel: CancellationToken,
}

impl Shared {
    fn page(&self) -> MutexGuard<'_, Page> {
        self.page.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// One call page. Dropping it stops the server.
pub struct CallPage {
    shared: Arc<Shared>,
}

impl Drop for CallPage {
    fn drop(&mut self) {
        self.shared.cancel.cancel();
    }
}

fn unavailable(_: impl std::fmt::Display) -> Failure {
    Failure::Validation("The call page could not be served on this computer.".to_owned())
}

fn random() -> Result<String, Failure> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(unavailable)?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

impl CallPage {
    /// `setup` is what the page reads first, as JSON. Must run inside a Tokio runtime.
    pub fn start(setup: String, host: Box<dyn CallHost>) -> Result<CallPage, Failure> {
        let listener =
            std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(unavailable)?;
        listener.set_nonblocking(true).map_err(unavailable)?;
        let port = listener.local_addr().map_err(unavailable)?.port();
        let listener = TcpListener::from_std(listener).map_err(unavailable)?;
        let shared = Arc::new(Shared {
            port,
            token: random()?,
            cookie: random()?,
            setup,
            host,
            page: Mutex::default(),
            news: Notify::new(),
            cancel: CancellationToken::new(),
        });
        tokio::spawn(accept(listener, Arc::clone(&shared)));
        Ok(CallPage { shared })
    }

    /// The link to open. It works once.
    pub fn url(&self) -> String {
        format!(
            "http://127.0.0.1:{}/open/{}",
            self.shared.port, self.shared.token
        )
    }

    /// Hands the page a command, which it reads as JSON.
    pub fn send(&self, command: String) {
        self.shared.page().commands.push_back(command);
        self.shared.news.notify_waiters();
    }
}

async fn accept(listener: TcpListener, shared: Arc<Shared>) {
    loop {
        let accepted = tokio::select! {
            () = shared.cancel.cancelled() => return,
            accepted = listener.accept() => accepted,
        };
        let Ok((socket, _)) = accepted else {
            tokio::time::sleep(Duration::from_millis(100)).await;
            continue;
        };
        let shared = Arc::clone(&shared);
        tokio::spawn(async move {
            tokio::select! {
                () = shared.cancel.cancelled() => {}
                () = serve(socket, &shared) => {}
            }
        });
    }
}

struct Request {
    method: String,
    path: String,
    host: String,
    origin: String,
    cookie: String,
    body: String,
}

async fn read_request(socket: &mut TcpStream) -> Option<Request> {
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
    let head = String::from_utf8_lossy(&buffer[..end]).into_owned();
    let mut lines = head.split("\r\n");
    let mut first = lines.next()?.split_whitespace();
    let mut request = Request {
        method: first.next()?.to_owned(),
        path: first.next()?.to_owned(),
        host: String::new(),
        origin: String::new(),
        cookie: String::new(),
        body: String::new(),
    };
    let mut length = 0usize;
    for (name, value) in lines.filter_map(|line| line.split_once(':')) {
        let value = value.trim();
        match name.to_ascii_lowercase().as_str() {
            "host" => request.host = value.to_owned(),
            "origin" => request.origin = value.to_owned(),
            "cookie" => request.cookie = value.to_owned(),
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
    body.truncate(length);
    request.body = String::from_utf8(body).ok()?;
    Some(request)
}

async fn reply(socket: &mut TcpStream, status: &str, kind: &str, extra: &str, body: &[u8]) {
    let head = format!(
        "HTTP/1.1 {status}\r\ncontent-type: {kind}\r\ncontent-length: {}\r\n\
         connection: close\r\n{SECURITY_HEADERS}{extra}\r\n",
        body.len()
    );
    let _ = socket.write_all(head.as_bytes()).await;
    let _ = socket.write_all(body).await;
    let _ = socket.shutdown().await;
}

async fn text(socket: &mut TcpStream, status: &str, body: &str) {
    let kind = "text/plain; charset=utf-8";
    reply(socket, status, kind, "", body.as_bytes()).await;
}

async fn json<T: Serialize>(socket: &mut TcpStream, answer: Result<T, Failure>) {
    match answer.map(|value| serde_json::to_vec(&value)) {
        Ok(Ok(body)) => reply(socket, "200 OK", "application/json", "", &body).await,
        Ok(Err(_)) => text(socket, "500 Internal Server Error", "No answer.").await,
        Err(failure) => text(socket, "400 Bad Request", failure.message()).await,
    }
}

async fn serve(mut socket: TcpStream, shared: &Arc<Shared>) {
    let Ok(Some(request)) = tokio::time::timeout(REQUEST_TIMEOUT, read_request(&mut socket)).await
    else {
        return;
    };
    let own_host = format!("127.0.0.1:{}", shared.port);
    let post = request.method == "POST";
    // Another website can make a browser call this port, under its own name or origin.
    if request.host != own_host || (post && request.origin != format!("http://{own_host}")) {
        return text(
            &mut socket,
            "403 Forbidden",
            "Not from this computer's call page.",
        )
        .await;
    }
    // Cookies are not kept apart by port, so the name holds it.
    let name = format!("call{}", shared.port);
    if let Some(token) = request.path.strip_prefix("/open/") {
        return open(socket, shared, token, &name).await;
    }
    let session = format!("{name}={}", shared.cookie);
    if !request.cookie.split(';').any(|c| c.trim() == session) {
        return text(
            &mut socket,
            "403 Forbidden",
            "Open the call from API Caffeine.",
        )
        .await;
    }
    match (post, request.path.as_str()) {
        (false, "/api/setup") => {
            let body = shared.setup.as_bytes();
            reply(&mut socket, "200 OK", "application/json", "", body).await;
        }
        (false, "/api/commands") => commands(socket, shared).await,
        (true, "/api/servers") => json(&mut socket, shared.host.servers()).await,
        (true, "/api/offer") => json(&mut socket, shared.host.offer(request.body).await).await,
        (true, "/api/close") => json(&mut socket, shared.host.end(request.body).await).await,
        (true, "/api/state") => {
            shared
                .host
                .event(CallPageEvent::State { json: request.body });
            text(&mut socket, "200 OK", "").await;
        }
        (false, path) => file(socket, shared, path).await,
        _ => text(&mut socket, "404 Not Found", "").await,
    }
}

/// Only the page and what its build made; nothing is read by a name with `..` in it.
async fn file(mut socket: TcpStream, shared: &Shared, path: &str) {
    let wanted = match path {
        "/" => Some("/call.html"),
        path if path.starts_with("/assets/") && !path.contains("..") => Some(path),
        _ => None,
    };
    match wanted.and_then(|path| shared.host.asset(path)) {
        Some((body, kind)) => reply(&mut socket, "200 OK", &kind, "", &body).await,
        None => text(&mut socket, "404 Not Found", "").await,
    }
}

async fn open(mut socket: TcpStream, shared: &Arc<Shared>, token: &str, name: &str) {
    let first = token == shared.token && !std::mem::replace(&mut shared.page().used, true);
    if !first {
        let body = "This link was already used. Go to API Caffeine and choose Open again.";
        return text(&mut socket, "410 Gone", body).await;
    }
    let cookie = format!(
        "location: /\r\nset-cookie: {name}={}; HttpOnly; SameSite=Strict; Path=/\r\n",
        shared.cookie
    );
    reply(&mut socket, "303 See Other", "text/plain", &cookie, b"").await;
    shared.host.event(CallPageEvent::Opened);
    tokio::spawn(watch(Arc::clone(shared)));
}

/// Says when the page is gone: nothing of it has waited for a command for a while.
async fn watch(shared: Arc<Shared>) {
    let mut seen = 0;
    loop {
        tokio::select! {
            () = shared.cancel.cancelled() => return,
            () = tokio::time::sleep(GONE_AFTER) => {}
        }
        let gone = {
            let mut page = shared.page();
            let idle = page.polls == 0 && page.polled == seen;
            seen = page.polled;
            let news = idle && !page.gone;
            page.gone = idle;
            news
        };
        if gone {
            shared.host.event(CallPageEvent::Closed);
        }
    }
}

/// Waits for the next command. A tab that closes ends the wait at once.
async fn commands(mut socket: TcpStream, shared: &Shared) {
    {
        let mut page = shared.page();
        page.polls += 1;
        page.polled += 1;
    }
    let deadline = tokio::time::sleep(POLL);
    tokio::pin!(deadline);
    let mut byte = [0u8; 1];
    let command = loop {
        let news = shared.news.notified();
        tokio::pin!(news);
        news.as_mut().enable();
        if let Some(command) = shared.page().commands.pop_front() {
            break Some(command);
        }
        tokio::select! {
            () = &mut news => {}
            () = &mut deadline => break None,
            _ = socket.read(&mut byte) => {
                shared.page().polls -= 1;
                return;
            }
        }
    };
    let body = serde_json::json!({ "command": command }).to_string();
    reply(
        &mut socket,
        "200 OK",
        "application/json",
        "",
        body.as_bytes(),
    )
    .await;
    shared.page().polls -= 1;
}
