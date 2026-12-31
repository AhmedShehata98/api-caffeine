//! Offer and answer as JSON messages over a WebSocket.

use std::time::Duration;

use serde_json::{Map, Value};
use tokio_util::sync::CancellationToken;

use super::description_problem;
use super::signaling::sdp_of;
use crate::http::NetworkSettings;
use crate::mcp::sanitizer::Sanitizer;
use crate::request::PreparedRequest;
use crate::stream::model::{StreamProblem, StreamRemoteCandidate};
use crate::stream::problem;
use crate::stream::ws_client::connect_problem;
use crate::websocket::{self, Event, Target};

const MAX_MESSAGE_BYTES: usize = 256 * 1024;
const MAX_CANDIDATES: usize = 64;
/// After the answer, addresses that come apart from it are waited for this long.
const QUIET: Duration = Duration::from_secs(1);

/// The fields of the messages; dots go into objects.
#[derive(Debug, Clone)]
pub struct Paths {
    pub offer: String,
    pub answer: String,
    pub candidate: String,
}

impl Paths {
    /// An empty field takes the usual name.
    pub fn new(offer: &str, answer: &str, candidate: &str) -> Paths {
        let or = |path: &str, usual: &str| {
            let path = path.trim();
            if path.is_empty() { usual } else { path }.to_owned()
        };
        Paths {
            offer: or(offer, "sdp"),
            answer: or(answer, "sdp"),
            candidate: or(candidate, "candidate"),
        }
    }
}

fn field<'a>(message: &'a Value, path: &str) -> Option<&'a Value> {
    path.split('.')
        .try_fold(message, |value, name| value.get(name))
}

/// `{"type":"offer"}` with the offer at `path`.
fn offer_message(path: &str, offer: &str) -> String {
    let mut value = Value::String(offer.to_owned());
    for name in path.rsplit('.') {
        value = Value::Object(Map::from_iter([(name.to_owned(), value)]));
    }
    if let Value::Object(message) = &mut value {
        message.entry("type").or_insert_with(|| "offer".into());
    }
    value.to_string()
}

fn candidate_of(value: &Value) -> Option<StreamRemoteCandidate> {
    let (candidate, mid, index) = match value {
        Value::String(line) => (line.clone(), None, None),
        value => (
            value.get("candidate")?.as_str()?.to_owned(),
            value.get("sdpMid").and_then(Value::as_str),
            value.get("sdpMLineIndex").and_then(Value::as_u64),
        ),
    };
    // An empty one only says that there are no more.
    (!candidate.is_empty()).then(|| StreamRemoteCandidate {
        candidate,
        sdp_mid: mid.map(str::to_owned),
        // A bare line belongs to the first section.
        sdp_m_line_index: index.map_or(mid.is_none().then_some(0), |i| u16::try_from(i).ok()),
    })
}

/// Sends the offer and waits for the answer and the addresses that follow it.
pub(super) async fn exchange(
    request: &PreparedRequest,
    paths: &Paths,
    offer: &str,
    settings: &NetworkSettings,
    sanitizer: &mut Sanitizer,
) -> Result<(String, Vec<StreamRemoteCandidate>), StreamProblem> {
    let target = Target {
        url: request.url.clone(),
        headers: request.headers.clone(),
        subprotocols: Vec::new(),
        max_message_bytes: MAX_MESSAGE_BYTES,
    };
    let proxy = settings
        .proxy_url
        .as_deref()
        .is_some_and(|p| !p.trim().is_empty());
    let (mut socket, _) = websocket::connect(&target, settings, CancellationToken::new())
        .await
        .map_err(|error| {
            connect_problem(error, proxy, sanitizer)
                .unwrap_or_else(|| description_problem("Signaling was stopped."))
        })?;
    socket
        .send_text(offer_message(&paths.offer, offer))
        .await
        .map_err(|_| problem::lost())?;

    let mut answer = None;
    let mut candidates = Vec::new();
    let waiting = tokio::time::timeout(settings.timeout, async {
        loop {
            let next = if answer.is_some() {
                match tokio::time::timeout(QUIET, socket.next()).await {
                    Ok(next) => next,
                    Err(_) => break,
                }
            } else {
                socket.next().await
            };
            let Some(received) = next else { break };
            let text = match received.event {
                Event::Text(text) => text,
                Event::Closed { .. } | Event::Lost | Event::TooLarge | Event::Violation => break,
                Event::Binary(_) | Event::Ping(_) | Event::Pong(_) => continue,
            };
            let Ok(message) = serde_json::from_str::<Value>(&text) else {
                continue;
            };
            if let Some(found) = field(&message, &paths.candidate).and_then(candidate_of)
                && candidates.len() < MAX_CANDIDATES
            {
                candidates.push(found);
            }
            // A server may send the offer back to everyone, this side included.
            if answer.is_none() && message.get("type").and_then(Value::as_str) != Some("offer") {
                answer = field(&message, &paths.answer)
                    .and_then(Value::as_str)
                    .and_then(sdp_of)
                    .filter(|sdp| Some(sdp) != sdp_of(offer).as_ref());
            }
        }
    })
    .await;
    let _ = socket.close(Some(1000), "").await;
    match answer {
        Some(answer) => Ok((answer, candidates)),
        None if waiting.is_err() => Err(description_problem(format!(
            "No answer arrived in the field \"{}\".",
            paths.answer
        ))),
        None => Err(description_problem(
            "The signaling connection closed before an answer arrived.",
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_offer_is_put_at_its_path() {
        let sent: Value = serde_json::from_str(&offer_message("data.sdp", "v=0")).unwrap();
        assert_eq!(sent["type"], "offer");
        assert_eq!(field(&sent, "data.sdp").unwrap(), "v=0");
    }

    #[test]
    fn a_candidate_is_read_as_text_or_as_an_object() {
        let bare = candidate_of(&Value::from("candidate:1 1 udp")).unwrap();
        assert_eq!(bare.sdp_m_line_index, Some(0));
        let object =
            serde_json::json!({ "candidate": "candidate:2", "sdpMid": "1", "sdpMLineIndex": 1 });
        let object = candidate_of(&object).unwrap();
        assert_eq!(object.sdp_mid.as_deref(), Some("1"));
        assert_eq!(object.sdp_m_line_index, Some(1));
        assert_eq!(candidate_of(&Value::from("")), None);
    }
}
