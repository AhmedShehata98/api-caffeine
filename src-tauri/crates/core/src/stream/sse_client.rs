//! One attempt at a stream: send, then check that the reply is one.

use std::time::{Duration, Instant};

use reqwest::{Client, Response};

use super::model::{StreamHandshake, StreamProblem, StreamReply};
use super::problem;
use crate::http::{self, NetworkProblem};
use crate::mcp::sanitizer::{Headers, Sanitizer};
use crate::request::PreparedRequest;
use crate::send::HeaderEntry;

const MAX_REPLY_BYTES: usize = 64 * 1024;

/// Content types of newline-delimited JSON, as servers such as Ollama send it.
const LINE_TYPES: [&str; 5] = [
    "application/x-ndjson",
    "application/ndjson",
    "application/jsonl",
    "application/x-jsonlines",
    "application/stream+json",
];

pub enum Opened {
    Stream(Response, StreamHandshake, bool),
    /// 204: the server wants no more attempts.
    Stop,
}

pub struct Attempt<'a> {
    pub client: &'a Client,
    pub request: &'a PreparedRequest,
    pub follow_redirects: bool,
    /// How long to wait for the reply's head. The stream itself has no limit.
    pub timeout: Duration,
    pub proxy: bool,
}

fn header_text(response: &Response, name: &str) -> String {
    response
        .headers()
        .get(name)
        .map(|v| String::from_utf8_lossy(v.as_bytes()).trim().to_owned())
        .unwrap_or_default()
}

fn shown_headers(response: &Response, sanitizer: &mut Sanitizer) -> Vec<HeaderEntry> {
    let mut headers = Headers::new();
    for (name, value) in response.headers() {
        headers
            .entry(name.as_str().to_owned())
            .or_default()
            .push(String::from_utf8_lossy(value.as_bytes()).into_owned());
    }
    sanitizer
        .headers(&headers)
        .into_iter()
        .map(|(name, values)| HeaderEntry { name, values })
        .collect()
}

/// The start of a body that is not a stream. What arrived is shown even if the rest
/// does not.
async fn start_of_body(mut response: Response, timeout: Duration) -> String {
    let mut body = Vec::new();
    let _ = tokio::time::timeout(timeout, async {
        while body.len() < MAX_REPLY_BYTES {
            match response.chunk().await {
                Ok(Some(chunk)) => body.extend_from_slice(&chunk),
                _ => break,
            }
        }
    })
    .await;
    body.truncate(MAX_REPLY_BYTES);
    String::from_utf8_lossy(&body).into_owned()
}

pub async fn open(
    attempt: Attempt<'_>,
    sanitizer: &mut Sanitizer,
) -> Result<Opened, StreamProblem> {
    let began = Instant::now();
    let sent = http::open(attempt.client, attempt.request, attempt.follow_redirects);
    let response = tokio::time::timeout(attempt.timeout, sent)
        .await
        .unwrap_or(Err(NetworkProblem::TimedOut))
        .map_err(|error| problem::network(error, attempt.proxy))?;

    let status = response.status().as_u16();
    if status == 204 {
        return Ok(Opened::Stop);
    }
    let content_type = header_text(&response, "content-type");
    let mut encoding = header_text(&response, "content-encoding");
    if encoding.eq_ignore_ascii_case("identity") {
        encoding.clear();
    }
    let kind = content_type.to_ascii_lowercase();
    let lines = LINE_TYPES.iter().any(|one| kind.starts_with(one));
    let is_stream = response.status().is_success()
        && encoding.is_empty()
        && (lines || kind.starts_with("text/event-stream"));
    let url = sanitizer.text(response.url().as_str());
    let headers = shown_headers(&response, sanitizer);
    if is_stream {
        let handshake = StreamHandshake {
            status,
            headers,
            url,
            duration_ms: u32::try_from(began.elapsed().as_millis()).unwrap_or(u32::MAX),
            subprotocol: None,
        };
        return Ok(Opened::Stream(response, handshake, lines));
    }
    let body = sanitizer.known(&start_of_body(response, attempt.timeout).await);
    let content_type = sanitizer.known(&content_type);
    Err(problem::reply(
        StreamReply {
            status,
            headers,
            body,
        },
        &content_type,
        &encoding,
    ))
}
