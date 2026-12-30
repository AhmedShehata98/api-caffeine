//! Why a stream could not be opened or ended, in the app's words.

use super::model::{StreamProblem, StreamProblemReason as Reason, StreamReply};
use crate::http::NetworkProblem;

pub fn problem(reason: Reason, message: impl Into<String>) -> StreamProblem {
    StreamProblem {
        reason,
        message: message.into(),
        reply: None,
    }
}

/// With a proxy set, a failed connection is the proxy's to explain.
pub fn network(network: NetworkProblem, proxy: bool) -> StreamProblem {
    let reason = match network {
        NetworkProblem::Certificate => Reason::Certificate,
        _ if proxy => Reason::Proxy,
        NetworkProblem::TimedOut => Reason::TimedOut,
        NetworkProblem::HostNotFound => Reason::HostNotFound,
        NetworkProblem::NoConnection | NetworkProblem::Other => Reason::NoAnswer,
    };
    let message = match reason {
        Reason::Proxy => "Could not reach the server through the proxy set in Settings.".to_owned(),
        Reason::TimedOut => "The server did not answer in time.".to_owned(),
        Reason::NoAnswer => "Could not connect to the server.".to_owned(),
        _ => network.failure().message().to_owned(),
    };
    problem(reason, message)
}

/// A reply that is not an event stream: an error status, another content type, or a
/// compressed body.
pub fn reply(reply: StreamReply, content_type: &str, encoding: &str) -> StreamProblem {
    let status = reply.status;
    let (reason, message) = match status {
        401 | 403 => (
            Reason::Unauthorized,
            format!("The server refused the request ({status}). Check Auth and the headers."),
        ),
        407 => (
            Reason::Proxy,
            "The proxy set in Settings asks for a login (407).".to_owned(),
        ),
        200..=299 if !encoding.is_empty() => (
            Reason::NotAStream,
            format!("The server compressed the stream ({encoding}), which cannot be read."),
        ),
        200..=299 => (
            Reason::NotAStream,
            if content_type.is_empty() {
                "The server answered without a content type, not with an event stream.".to_owned()
            } else {
                format!("The server answered with {content_type}, not with an event stream.")
            },
        ),
        _ => (
            Reason::HttpStatus,
            format!("The server answered with status {status}."),
        ),
    };
    StreamProblem {
        reason,
        message,
        reply: Some(reply),
    }
}

/// An answer to a WebSocket handshake other than the switch.
pub fn refused(reply: StreamReply) -> StreamProblem {
    let status = reply.status;
    let (reason, message) = match status {
        401 | 403 => (
            Reason::Unauthorized,
            format!("The server refused the request ({status}). Check Auth and the headers."),
        ),
        407 => (
            Reason::Proxy,
            "The proxy set in Settings asks for a login (407).".to_owned(),
        ),
        _ => (
            Reason::Refused,
            format!("The server answered with status {status}, not with a WebSocket."),
        ),
    };
    StreamProblem {
        reason,
        message,
        reply: Some(reply),
    }
}

/// The proxy would not open a way to the server.
pub fn proxy_refused(reply: StreamReply) -> StreamProblem {
    let message = format!(
        "The proxy set in Settings refused the connection ({}).",
        reply.status
    );
    StreamProblem {
        reason: Reason::Proxy,
        message,
        reply: Some(reply),
    }
}

pub fn lost() -> StreamProblem {
    problem(Reason::ConnectionLost, "The connection was lost.")
}

pub fn ended() -> StreamProblem {
    problem(Reason::ConnectionLost, "The server ended the stream.")
}

fn size(bytes: usize) -> String {
    match bytes {
        b if b >= 1024 * 1024 => format!("{} MB", b / (1024 * 1024)),
        b => format!("{} KB", b.div_ceil(1024)),
    }
}

pub fn too_large(limit: usize) -> StreamProblem {
    problem(
        Reason::MessageTooLarge,
        format!(
            "A message was larger than {}, so the connection was closed.",
            size(limit)
        ),
    )
}
