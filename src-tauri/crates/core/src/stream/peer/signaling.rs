//! Carrying offer and answer between the two sides.

use tokio::sync::{mpsc, oneshot};
use url::Url;
use webrtc::peer_connection::{RTCIceCandidateInit, RTCSessionDescription};

use super::echo::Echo;
use super::websocket_signaling::exchange;
use super::{
    GATHER_WAIT, Heard, Peer, PeerCommand, PeerPlan, SIGNALING, Signaling, description_problem,
};
use crate::failure::Failure;
use crate::http::{self, NetworkProblem, NetworkSettings, build_client};
use crate::mcp::sanitizer::Sanitizer;
use crate::request::{HttpMethod, PreparedRequest};
use crate::send::HeaderEntry;
use crate::stream::model::{
    StreamCallAnswer, StreamDirection, StreamProblem, StreamProblemReason as Reason,
    StreamRemoteCandidate, StreamReply, StreamWaiting,
};
use crate::stream::problem;
use crate::stream::session::Session;

const MAX_REPLY_BYTES: usize = 64 * 1024;

/// The description without the password that protects this one attempt.
pub(super) fn without_password(sdp: &str) -> String {
    sdp.split_inclusive('\n')
        .map(|line| {
            if line.starts_with("a=ice-pwd:") {
                let end = &line[line.trim_end().len()..];
                format!("a=ice-pwd:••••••{end}")
            } else {
                line.to_owned()
            }
        })
        .collect()
}

/// The SDP in a pasted or received text: either by itself, or in `{"sdp": …}`.
pub(super) fn sdp_of(text: &str) -> Option<String> {
    let text = text.trim();
    let sdp = if text.starts_with('{') {
        let json: serde_json::Value = serde_json::from_str(text).ok()?;
        json.get("sdp")?.as_str()?.to_owned()
    } else {
        text.to_owned()
    };
    // Copying often loses the line endings the format asks for.
    let lines: Vec<&str> = sdp
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();
    lines
        .first()
        .is_some_and(|first| first.starts_with("v="))
        .then(|| lines.iter().map(|line| format!("{line}\r\n")).collect())
}

fn description(text: &str, offer: bool) -> Result<RTCSessionDescription, StreamProblem> {
    let kind = if offer { "offer" } else { "answer" };
    let not_sdp = || description_problem(format!("This is not an {kind} in SDP."));
    let sdp = sdp_of(text).ok_or_else(not_sdp)?;
    if offer {
        RTCSessionDescription::offer(sdp)
    } else {
        RTCSessionDescription::answer(sdp)
    }
    .map_err(|_| not_sdp())
}

impl Peer {
    /// Waits for the addresses, then returns what to send: the local description.
    async fn gathered(
        &mut self,
        hearing: &mut mpsc::UnboundedReceiver<Heard>,
    ) -> Result<String, StreamProblem> {
        let _ = tokio::time::timeout(GATHER_WAIT, async {
            while let Some(heard) = hearing.recv().await {
                match heard {
                    Heard::Gathered => break,
                    Heard::ServerError(error) => self.server_error = Some(error),
                    _ => {}
                }
            }
        })
        .await;
        match self.connection.local_description().await {
            Some(local) => Ok(local.sdp),
            None => Err(description_problem("No description could be made.")),
        }
    }

    async fn offer(
        &mut self,
        plan: &PeerPlan,
        hearing: &mut mpsc::UnboundedReceiver<Heard>,
    ) -> Result<String, StreamProblem> {
        let refused = |_| description_problem("The offer could not be made. Check the channels.");
        for channel in &plan.channels {
            let init = super::RTCDataChannelInit {
                ordered: channel.ordered,
                max_retransmits: channel.max_retransmits,
                protocol: channel.protocol.clone(),
                ..Default::default()
            };
            let handle = self
                .connection
                .create_data_channel(&channel.label, Some(init))
                .await
                .map_err(refused)?;
            self.watch(handle).await;
        }
        if plan.channels.is_empty() {
            return Err(description_problem("Add a data channel under Set up."));
        }
        let offer = self.connection.create_offer(None).await.map_err(refused)?;
        self.connection
            .set_local_description(offer)
            .await
            .map_err(refused)?;
        self.gathered(hearing).await
    }

    /// One the other side cannot be reached at is no reason to give up.
    async fn add_candidate(&self, candidate: StreamRemoteCandidate) {
        let init = RTCIceCandidateInit {
            candidate: candidate.candidate,
            sdp_mid: candidate.sdp_mid,
            sdp_mline_index: candidate.sdp_m_line_index,
            ..Default::default()
        };
        let _ = self.connection.add_ice_candidate(init).await;
    }

    async fn accept(&self, text: &str, offer: bool) -> Result<(), StreamProblem> {
        let description = description(text, offer)?;
        self.connection
            .set_remote_description(description)
            .await
            .map_err(|error| description_problem(format!("It cannot be used: {error}")))
    }

    async fn answer(
        &mut self,
        hearing: &mut mpsc::UnboundedReceiver<Heard>,
    ) -> Result<String, StreamProblem> {
        let failed = |_| description_problem("No answer could be made to this offer.");
        let answer = self.connection.create_answer(None).await.map_err(failed)?;
        self.connection
            .set_local_description(answer)
            .await
            .map_err(failed)?;
        self.gathered(hearing).await
    }
}

/// Waits for a pasted description. A text that cannot be used is refused, and the wait
/// goes on.
async fn pasted(
    peer: &Peer,
    offer: bool,
    commands: &mut mpsc::UnboundedReceiver<PeerCommand>,
) -> Result<(String, oneshot::Sender<Result<(), Failure>>), StreamProblem> {
    loop {
        match commands.recv().await {
            None => return Err(description_problem("Nothing was pasted.")),
            Some(PeerCommand::Send { done, .. }) => {
                let _ = done.send(Err(Failure::Validation("Not connected yet.".to_owned())));
            }
            Some(PeerCommand::Describe { text, done }) => match peer.accept(&text, offer).await {
                Ok(()) => return Ok((text, done)),
                Err(problem) => {
                    let _ = done.send(Err(Failure::Validation(problem.message)));
                }
            },
        }
    }
}

struct Posted {
    body: String,
    /// The `Location` header, as sent.
    location: Option<String>,
}

/// POSTs the offer and returns the reply.
async fn post(
    request: &PreparedRequest,
    json: bool,
    offer: &str,
    settings: &NetworkSettings,
    sanitizer: &Sanitizer,
) -> Result<Posted, StreamProblem> {
    let proxy = settings
        .proxy_url
        .as_deref()
        .is_some_and(|p| !p.trim().is_empty());
    let client = build_client(settings, None)
        .map_err(|failure| problem::problem(Reason::Proxy, failure.message()))?;
    let mut request = request.clone();
    let (content_type, body) = if json {
        let body = serde_json::json!({ "type": "offer", "sdp": offer });
        ("application/json", body.to_string())
    } else {
        ("application/sdp", offer.to_owned())
    };
    if !request
        .headers
        .iter()
        .any(|(name, _)| name.eq_ignore_ascii_case("content-type"))
    {
        request
            .headers
            .push(("Content-Type".to_owned(), content_type.to_owned()));
    }
    request.body = Some(body);
    request.multipart = None;

    let exchange = async {
        let mut response = http::open(&client, &request, settings.follow_redirects)
            .await
            .map_err(|error| problem::network(error, proxy))?;
        let mut body = Vec::new();
        while body.len() < MAX_REPLY_BYTES {
            match response.chunk().await {
                Ok(Some(chunk)) => body.extend_from_slice(&chunk),
                Ok(None) => break,
                Err(_) => return Err(problem::lost()),
            }
        }
        Ok((response, String::from_utf8_lossy(&body).into_owned()))
    };
    let (response, body) = tokio::time::timeout(settings.timeout, exchange)
        .await
        .unwrap_or_else(|_| Err(problem::network(NetworkProblem::TimedOut, proxy)))?;
    let status = response.status().as_u16();
    if response.status().is_success() {
        let location = response
            .headers()
            .get("location")
            .and_then(|value| value.to_str().ok())
            .map(str::to_owned);
        return Ok(Posted { body, location });
    }
    let headers = response
        .headers()
        .iter()
        .map(|(name, value)| HeaderEntry {
            name: name.as_str().to_owned(),
            values: vec![sanitizer.known(&String::from_utf8_lossy(value.as_bytes()))],
        })
        .collect();
    let reason = match status {
        401 | 403 => Reason::Unauthorized,
        407 => Reason::Proxy,
        _ => Reason::HttpStatus,
    };
    Err(StreamProblem {
        reason,
        message: format!("The server answered the offer with status {status}."),
        reply: Some(StreamReply {
            status,
            headers,
            body: sanitizer.known(&body),
        }),
    })
}

/// The answer to a call's offer, which is made outside a session.
pub(crate) async fn call_answer(
    signaling: &Signaling,
    offer: &str,
    settings: &NetworkSettings,
    secrets: &[String],
) -> Result<StreamCallAnswer, StreamProblem> {
    let not_sdp = || description_problem("The reply is not an answer in SDP.");
    let mut sanitizer = Sanitizer::new(secrets);
    match signaling {
        Signaling::Http { request, json } => {
            let reply = post(request, *json, offer, settings, &sanitizer).await?;
            Ok(StreamCallAnswer {
                sdp: sdp_of(&reply.body).ok_or_else(not_sdp)?,
                candidates: Vec::new(),
                resource: None,
            })
        }
        Signaling::WebSocket { request, paths } => {
            let (sdp, candidates) =
                exchange(request, paths, offer, settings, &mut sanitizer).await?;
            Ok(StreamCallAnswer {
                sdp,
                candidates,
                resource: None,
            })
        }
        Signaling::Media { request } => {
            let reply = post(request, false, offer, settings, &sanitizer).await?;
            Ok(StreamCallAnswer {
                sdp: sdp_of(&reply.body).ok_or_else(not_sdp)?,
                candidates: Vec::new(),
                resource: reply
                    .location
                    .and_then(|location| request.url.join(&location).ok())
                    .map(String::from),
            })
        }
        Signaling::Practice | Signaling::Manual { .. } => Err(description_problem(
            "This connection cannot make a call here.",
        )),
    }
}

/// Ends a WHIP or WHEP session. The headers hold the token, so they go only to the
/// server that was POSTed to.
pub(crate) async fn delete_resource(
    request: &PreparedRequest,
    resource: &str,
    settings: &NetworkSettings,
) -> Result<(), StreamProblem> {
    let url = Url::parse(resource)
        .ok()
        .filter(|url| url.origin() == request.url.origin())
        .ok_or_else(|| {
            description_problem("The server named a session on another server. It was not ended.")
        })?;
    let proxy = settings
        .proxy_url
        .as_deref()
        .is_some_and(|p| !p.trim().is_empty());
    let client = build_client(settings, None)
        .map_err(|failure| problem::problem(Reason::Proxy, failure.message()))?;
    let mut request = request.clone();
    request.method = HttpMethod::Delete;
    request.url = url;
    request.body = None;
    request.multipart = None;
    let sent = http::open(&client, &request, false);
    let response = tokio::time::timeout(settings.timeout, sent)
        .await
        .unwrap_or_else(|_| Err(NetworkProblem::TimedOut))
        .map_err(|error| problem::network(error, proxy))?;
    if response.status().is_success() {
        return Ok(());
    }
    Err(description_problem(format!(
        "The server answered {} when the session was ended.",
        response.status().as_u16()
    )))
}

impl Session {
    /// Gets both descriptions in place. Returns the practice peer, if there is one.
    pub(super) async fn exchange_descriptions(
        &mut self,
        peer: &mut Peer,
        plan: &PeerPlan,
        settings: &NetworkSettings,
        commands: &mut mpsc::UnboundedReceiver<PeerCommand>,
        hearing: &mut mpsc::UnboundedReceiver<Heard>,
    ) -> Result<Option<Echo>, StreamProblem> {
        let mut practice = None;
        match &plan.signaling {
            Signaling::Manual { offers: false } => {
                peer.shown.waiting = Some(StreamWaiting::Offer);
                peer.shown.steps[SIGNALING].note = "Waiting for the offer".to_owned();
                self.report(peer);
                let (text, done) = pasted(peer, true, commands).await?;
                let offer = sdp_of(&text).unwrap_or_default();
                self.record_description(StreamDirection::Received, &offer, "offer");
                peer.shown.offer = Some(offer);
                let answer = match peer.answer(hearing).await {
                    Ok(answer) => answer,
                    Err(problem) => {
                        let _ = done.send(Err(Failure::Validation(problem.message.clone())));
                        return Err(problem);
                    }
                };
                self.record_description(StreamDirection::Sent, &answer, "answer");
                peer.shown.answer = Some(answer);
                peer.shown.waiting = Some(StreamWaiting::Peer);
                peer.done(SIGNALING, "Give the other side the answer");
                let _ = done.send(Ok(()));
            }
            signaling => {
                let offer = peer.offer(plan, hearing).await?;
                // The server gave no relay address: nothing could get through.
                if plan.relay_only && !offer.contains(" typ relay") {
                    peer.done(SIGNALING, "Not needed");
                    return Err(peer.no_path(true, true));
                }
                peer.shown.offer = Some(offer.clone());
                self.record_description(StreamDirection::Sent, &offer, "offer");
                let (answer, done) = match signaling {
                    Signaling::Manual { .. } => {
                        peer.shown.waiting = Some(StreamWaiting::Answer);
                        peer.shown.steps[SIGNALING].note = "Waiting for the answer".to_owned();
                        self.report(peer);
                        let (text, done) = pasted(peer, false, commands).await?;
                        (text, Some(done))
                    }
                    Signaling::Http { request, json } => {
                        let reply = post(request, *json, &offer, settings, &self.sanitizer).await?;
                        peer.accept(&reply.body, false).await?;
                        (reply.body, None)
                    }
                    Signaling::WebSocket { request, paths } => {
                        let (answer, candidates) =
                            exchange(request, paths, &offer, settings, &mut self.sanitizer).await?;
                        peer.accept(&answer, false).await?;
                        for candidate in candidates {
                            peer.add_candidate(candidate).await;
                        }
                        (answer, None)
                    }
                    Signaling::Media { .. } => {
                        return Err(description_problem(
                            "A media server has no data channels. Use Call.",
                        ));
                    }
                    Signaling::Practice => {
                        let (echo, answer) = Echo::answer(&plan.ice_servers, &offer)
                            .await
                            .map_err(description_problem)?;
                        practice = Some(echo);
                        peer.accept(&answer, false).await?;
                        (answer, None)
                    }
                };
                let answer = sdp_of(&answer).unwrap_or_default();
                self.record_description(StreamDirection::Received, &answer, "answer");
                peer.shown.answer = Some(answer);
                peer.shown.waiting = None;
                peer.done(SIGNALING, "Offer and answer exchanged");
                if let Some(done) = done {
                    let _ = done.send(Ok(()));
                }
            }
        }

        Ok(practice)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sdp_is_read_alone_or_from_json_and_gets_its_line_endings_back() {
        assert_eq!(sdp_of("v=0\n  s=-\n\n").as_deref(), Some("v=0\r\ns=-\r\n"));
        assert_eq!(
            sdp_of(r#"{"type":"answer","sdp":"v=0\r\n"}"#).as_deref(),
            Some("v=0\r\n")
        );
        assert_eq!(sdp_of("hello"), None);
        assert_eq!(sdp_of("{\"sdp\":1}"), None);
    }

    #[test]
    fn the_password_of_the_attempt_is_masked() {
        let sdp = "v=0\r\na=ice-pwd:abcdef\r\na=ice-ufrag:xy\r\n";
        assert_eq!(
            without_password(sdp),
            "v=0\r\na=ice-pwd:••••••\r\na=ice-ufrag:xy\r\n"
        );
    }
}
