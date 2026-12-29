//! A small server on this computer with streams to try the app on.
//!
//! A practice connection is saved as `practice:<example>`; the port and token are filled in
//! when it connects. The server listens on loopback only, answers only requests that name
//! its token and address, and stops when the last practice session has ended.

mod sse;

use std::net::Ipv4Addr;
use std::sync::Arc;
use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio_util::sync::CancellationToken;

use crate::failure::Failure;

pub const SCHEME: &str = "practice:";

/// The longest request head, and body, the server reads.
const MAX_HEAD: usize = 16 * 1024;
const MAX_BODY: usize = 1024 * 1024;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);

pub struct Practice {
    port: u16,
    token: String,
    cancel: CancellationToken,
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
        tokio::spawn(accept(listener, port, token.clone(), cancel.clone()));
        Ok(Arc::new(Practice {
            port,
            token,
            cancel,
        }))
    }

    /// The address of an example, or `None` when there is no such example.
    pub fn url(&self, example: &str) -> Option<String> {
        sse::Example::named(example)?;
        Some(format!(
            "http://127.0.0.1:{}/{}/{example}",
            self.port, self.token
        ))
    }
}

async fn accept(listener: TcpListener, port: u16, token: String, cancel: CancellationToken) {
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
        let (token, cancel) = (token.clone(), cancel.clone());
        tokio::spawn(async move {
            tokio::select! {
                () = cancel.cancelled() => {}
                () = serve(socket, port, &token) => {}
            }
        });
    }
}

struct Head {
    path: String,
    host: String,
    last_event_id: Option<String>,
}

/// Reads one request, discarding its body, so closing does not reset the connection.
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
    for (name, value) in lines.filter_map(|line| line.split_once(':')) {
        let value = value.trim();
        match name.to_ascii_lowercase().as_str() {
            "host" => host = value.to_owned(),
            "last-event-id" => last_event_id = Some(value.to_owned()),
            "content-length" => length = value.parse().ok()?,
            _ => {}
        }
    }
    if length > MAX_BODY {
        return None;
    }
    let mut left = length.saturating_sub(buffer.len() - end);
    while left > 0 {
        let read = socket.read(&mut chunk).await.ok().filter(|n| *n > 0)?;
        left = left.saturating_sub(read);
    }
    Some(Head {
        path,
        host,
        last_event_id,
    })
}

async fn serve(mut socket: TcpStream, port: u16, token: &str) {
    let Ok(Some(head)) = tokio::time::timeout(REQUEST_TIMEOUT, read_request(&mut socket)).await
    else {
        return;
    };
    let path = head.path.split('?').next().unwrap_or_default();
    // Another website can make a browser call this port, but knows neither.
    let example = (head.host == format!("127.0.0.1:{port}"))
        .then(|| {
            path.strip_prefix('/')?
                .strip_prefix(token)?
                .strip_prefix('/')
        })
        .flatten()
        .and_then(sse::Example::named);
    let Some(example) = example else {
        let _ = socket
            .write_all(b"HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n")
            .await;
        return;
    };
    let last_event_id = head.last_event_id.and_then(|id| id.parse().ok());
    sse::serve(socket, example, last_event_id).await;
}
