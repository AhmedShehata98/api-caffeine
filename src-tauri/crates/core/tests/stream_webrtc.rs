//! WebRTC sessions against real peers on this computer.

use std::collections::{HashMap, HashSet};
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::http::NetworkSettings;
use api_caffeine_core::request::{HttpMethod, HttpRequestDraft, RequestAuth, RequestBody};
use api_caffeine_core::secrets::SecretStore;
use api_caffeine_core::stream::call_page::{Answer, CallHost, CallPage, CallPageEvent};
use api_caffeine_core::stream::model::{
    StreamCallAnswer, StreamClosedBy, StreamDataChannel, StreamDirection, StreamEvent,
    StreamFormat, StreamIceServer, StreamKind, StreamPairState, StreamPayload, StreamPeer,
    StreamProblemReason as Reason, StreamRow, StreamRowKind, StreamSignaling, StreamStatus,
    StreamStepState, StreamTarget, StreamVariables, StreamWaiting,
};
use api_caffeine_core::stream::registry::Registry;
use futures_util::{SinkExt as _, StreamExt as _};
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio::sync::mpsc::{UnboundedReceiver, unbounded_channel};

struct NoSecrets;

impl SecretStore for NoSecrets {
    fn get(&self, _: &str) -> Result<Option<String>, Failure> {
        Ok(None)
    }
    fn set(&self, _: &str, _: &str) -> Result<(), Failure> {
        Ok(())
    }
    fn remove(&self, _: &str) -> Result<(), Failure> {
        Ok(())
    }
}

struct Turn;

impl turn::auth::AuthHandler for Turn {
    fn auth_handle(&self, user: &str, realm: &str, _: SocketAddr) -> Result<Vec<u8>, turn::Error> {
        Ok(turn::auth::generate_auth_key(user, realm, "relay-pass"))
    }
}

async fn turn_server() -> (turn::server::Server, u16) {
    let socket = Arc::new(UdpSocket::bind("127.0.0.1:0").await.unwrap());
    let port = socket.local_addr().unwrap().port();
    let relay = turn::relay::relay_static::RelayAddressGeneratorStatic {
        relay_address: "127.0.0.1".parse().unwrap(),
        address: "127.0.0.1".into(),
        net: Arc::new(webrtc_util::vnet::net::Net::new(None)),
    };
    let server = turn::server::Server::new(turn::server::config::ServerConfig {
        conn_configs: vec![turn::server::config::ConnConfig {
            conn: socket,
            relay_addr_generator: Box::new(relay),
        }],
        realm: "test".into(),
        auth_handler: Arc::new(Turn),
        channel_bind_timeout: Duration::from_secs(0),
        alloc_close_notify: None,
    })
    .await
    .unwrap();
    (server, port)
}

/// One connection and what it reported.
struct Side {
    registry: Arc<Registry>,
    id: &'static str,
    session: u64,
    events: UnboundedReceiver<StreamEvent>,
    peer: Option<StreamPeer>,
}

fn channel(label: &str, max_retransmits: Option<u16>) -> StreamDataChannel {
    StreamDataChannel {
        label: label.into(),
        ordered: max_retransmits.is_none(),
        max_retransmits,
        protocol: String::new(),
    }
}

fn webrtc(
    signaling: StreamSignaling,
    ice_servers: Vec<StreamIceServer>,
    relay_only: bool,
) -> StreamKind {
    StreamKind::WebRtc {
        signaling,
        ice_servers,
        relay_only,
        channels: vec![channel("chat", None), channel("pad", Some(0))],
    }
}

fn turn_at(port: u16, credential: &str) -> StreamIceServer {
    StreamIceServer {
        id: "t".into(),
        url: format!("turn:127.0.0.1:{port}?transport=udp"),
        username: "tester".into(),
        credential: credential.into(),
    }
}

fn connect(registry: &Arc<Registry>, id: &'static str, kind: StreamKind) -> Side {
    let (sender, events) = unbounded_channel();
    let target = StreamTarget {
        id: id.into(),
        project_id: "p".into(),
        secret_keys: Vec::new(),
        kind,
        mapping: Default::default(),
    };
    let variables = StreamVariables {
        values: HashMap::new(),
        secret_names: Vec::new(),
        missing_secrets: HashSet::new(),
    };
    let settings = NetworkSettings {
        timeout: Duration::from_secs(20),
        follow_redirects: true,
        proxy_url: None,
    };
    let session = registry
        .connect(
            &NoSecrets,
            target,
            &variables,
            settings,
            Arc::new(move |event| {
                let _ = sender.send(event);
            }),
        )
        .unwrap();
    Side {
        registry: Arc::clone(registry),
        id,
        session,
        events,
        peer: None,
    }
}

fn registry() -> Arc<Registry> {
    let registry = Registry::default();
    registry.set_scope(Some(("u".into(), "p".into())));
    Arc::new(registry)
}

impl Side {
    async fn event(&mut self) -> StreamEvent {
        let event = tokio::time::timeout(Duration::from_secs(40), self.events.recv())
            .await
            .expect("no event in time")
            .expect("the session ended");
        if let StreamEvent::Peer { peer, .. } = &event {
            self.peer = Some(peer.clone());
        }
        event
    }

    /// The next status that is not `Connecting`.
    async fn status(&mut self) -> StreamStatus {
        loop {
            if let StreamEvent::Status { status, .. } = self.event().await
                && status != StreamStatus::Connecting
            {
                return status;
            }
        }
    }

    async fn live(&mut self) {
        let status = self.status().await;
        assert!(matches!(status, StreamStatus::Live { .. }), "{status:?}");
    }

    async fn waiting(&mut self, kind: StreamWaiting) -> StreamPeer {
        loop {
            self.event().await;
            if let Some(peer) = &self.peer
                && peer.waiting == Some(kind)
            {
                return peer.clone();
            }
        }
    }

    fn rows(&self) -> Vec<StreamRow> {
        self.registry
            .rows(self.id, self.session, 0, 1_000)
            .unwrap()
            .rows
    }

    async fn received(&mut self, extract: &str) -> StreamRow {
        loop {
            if let Some(row) = self.rows().into_iter().find(|row| {
                row.direction == StreamDirection::Received
                    && row.kind == StreamRowKind::Message
                    && row.extract == extract
            }) {
                return row;
            }
            self.event().await;
        }
    }

    async fn send(&self, channel: u8, payload: StreamPayload) -> Result<(), Failure> {
        let variables = StreamVariables::default();
        self.registry
            .send(self.id, self.session, channel, payload, &variables)
            .await
    }

    async fn describe(&self, text: &str) -> Result<(), Failure> {
        self.registry
            .describe(self.id, self.session, text.into())
            .await
    }
}

fn text(text: &str) -> StreamPayload {
    StreamPayload::Text { text: text.into() }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_practice_peer_sends_every_message_back_on_its_channel() {
    let registry = registry();
    let mut side = connect(
        &registry,
        "a",
        webrtc(StreamSignaling::Practice, Vec::new(), false),
    );
    side.live().await;

    side.send(0, text("hello")).await.unwrap();
    assert_eq!(side.received("hello").await.participant, 0);
    let bytes = StreamPayload::Base64 {
        data: "AAH/".into(),
    };
    side.send(1, bytes).await.unwrap();
    let echoed = side.received("00 01 ff").await;
    assert_eq!(
        (echoed.participant, echoed.format),
        (1, StreamFormat::Binary)
    );
    assert!(side.send(7, text("x")).await.is_err());

    let peer = side.peer.clone().unwrap();
    assert!(
        peer.steps.iter().all(|s| s.state == StreamStepState::Done),
        "{:?}",
        peer.steps
    );
    assert_eq!(peer.channels.len(), 2);
    assert!(peer.channels.iter().all(|c| c.open));
    assert!(peer.pairs.iter().any(|p| p.state == StreamPairState::InUse));
    assert!(peer.candidates.iter().any(|c| c.local));

    // The rows of offer and answer keep no password.
    let signals: Vec<u64> = side
        .rows()
        .iter()
        .filter(|row| row.kind == StreamRowKind::Signal)
        .map(|row| row.sequence)
        .collect();
    assert_eq!(signals.len(), 2);
    for sequence in signals {
        let raw = registry
            .message("a", side.session, sequence, "raw")
            .unwrap();
        assert!(raw.contains("a=ice-pwd:••••••"), "{raw}");
    }

    registry.disconnect("a");
    let status = side.status().await;
    assert!(
        matches!(
            status,
            StreamStatus::Closed {
                by: StreamClosedBy::User,
                ..
            }
        ),
        "{status:?}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn two_sides_connect_by_copy_and_paste() {
    let registry = registry();
    let manual = |offers| webrtc(StreamSignaling::Manual { offers }, Vec::new(), false);
    let mut offering = connect(&registry, "offer", manual(true));
    let mut answering = connect(&registry, "answer", manual(false));

    let offer = offering.waiting(StreamWaiting::Answer).await.offer.unwrap();
    answering.waiting(StreamWaiting::Offer).await;
    let refused = answering.describe("not sdp").await.unwrap_err();
    assert_eq!(refused.message(), "This is not an offer in SDP.");
    // Line endings are often lost on the way.
    answering
        .describe(&offer.replace("\r\n", "\n"))
        .await
        .unwrap();
    let answer = answering.waiting(StreamWaiting::Peer).await.answer.unwrap();
    offering.describe(&answer).await.unwrap();

    offering.live().await;
    answering.live().await;
    offering.send(0, text("to the other side")).await.unwrap();
    answering.received("to the other side").await;
    answering.send(1, text("and back")).await.unwrap();
    offering.received("and back").await;

    registry.disconnect("offer");
    let status = answering.status().await;
    assert!(
        matches!(
            status,
            StreamStatus::Closed {
                by: StreamClosedBy::Server,
                ..
            }
        ),
        "{status:?}"
    );
}

async fn read_request(tcp: &mut TcpStream) -> (String, String) {
    let mut data = Vec::new();
    let mut chunk = [0; 4096];
    loop {
        let read = tcp.read(&mut chunk).await.unwrap();
        data.extend_from_slice(&chunk[..read]);
        let text = String::from_utf8_lossy(&data).into_owned();
        if let Some((head, body)) = text.split_once("\r\n\r\n") {
            let length: usize = head
                .lines()
                .find_map(|line| {
                    let (name, value) = line.split_once(':')?;
                    name.eq_ignore_ascii_case("content-length")
                        .then(|| value.trim().parse().unwrap())
                })
                .unwrap_or(0);
            if body.len() >= length {
                return (head.to_owned(), body.to_owned());
            }
        }
    }
}

async fn reply(tcp: &mut TcpStream, status: &str, body: &str) {
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    tcp.write_all(format!("{head}{body}").as_bytes())
        .await
        .unwrap();
}

fn http(url: String, json: bool) -> StreamSignaling {
    StreamSignaling::Http {
        request: Box::new(HttpRequestDraft {
            method: HttpMethod::Get,
            url,
            params: Vec::new(),
            headers: Vec::new(),
            auth: RequestAuth::None,
            body: RequestBody::default(),
            response_schema_enabled: Default::default(),
            response_schema_source: Default::default(),
        }),
        json,
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_offer_is_posted_and_the_reply_is_the_answer() {
    let registry = registry();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/offer", listener.local_addr().unwrap());

    // The server's side of the connection is a session that answers.
    let server = Arc::clone(&registry);
    let serving = tokio::spawn(async move {
        let (mut tcp, _) = listener.accept().await.unwrap();
        let (head, body) = read_request(&mut tcp).await;
        assert!(head.starts_with("POST /offer"), "{head}");
        assert!(
            head.to_lowercase()
                .contains("content-type: application/json")
        );
        let kind = webrtc(StreamSignaling::Manual { offers: false }, Vec::new(), false);
        let mut answering = connect(&server, "server", kind);
        answering.waiting(StreamWaiting::Offer).await;
        answering.describe(&body).await.unwrap();
        let answer = answering.waiting(StreamWaiting::Peer).await.answer.unwrap();
        let body = serde_json::json!({ "type": "answer", "sdp": answer }).to_string();
        reply(&mut tcp, "200 OK", &body).await;
        answering
    });

    let mut side = connect(
        &registry,
        "client",
        webrtc(http(url, true), Vec::new(), false),
    );
    side.live().await;
    let mut answering = serving.await.unwrap();
    answering.live().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_refused_offer_shows_what_the_server_said() {
    let registry = registry();
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/offer", listener.local_addr().unwrap());
    tokio::spawn(async move {
        let (mut tcp, _) = listener.accept().await.unwrap();
        read_request(&mut tcp).await;
        reply(&mut tcp, "403 Forbidden", "no room").await;
    });

    let mut side = connect(&registry, "a", webrtc(http(url, false), Vec::new(), false));
    let StreamStatus::Failed { problem } = side.status().await else {
        panic!("it should fail");
    };
    assert_eq!(problem.reason, Reason::Unauthorized);
    assert_eq!(problem.reply.unwrap().body, "no room");
    let steps = side.peer.unwrap().steps;
    assert_eq!(steps[0].state, StreamStepState::Failed);
    assert_eq!(steps[1].state, StreamStepState::Pending);
}

#[tokio::test(flavor = "multi_thread")]
async fn relay_only_goes_through_the_turn_server() {
    let (_server, port) = turn_server().await;
    let registry = registry();
    let kind = webrtc(
        StreamSignaling::Practice,
        vec![turn_at(port, "relay-pass")],
        true,
    );
    let mut side = connect(&registry, "a", kind);
    side.live().await;
    side.send(0, text("relayed")).await.unwrap();
    side.received("relayed").await;

    let peer = side.peer.unwrap();
    let local: Vec<&str> = peer
        .candidates
        .iter()
        .filter(|c| c.local)
        .map(|c| c.kind.as_str())
        .collect();
    // One per network interface, so a machine may offer several.
    assert!(
        !local.is_empty() && local.iter().all(|kind| *kind == "relay"),
        "{:?}",
        peer.candidates
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn relay_only_fails_with_a_reason_when_the_turn_server_cannot_be_used() {
    let registry = registry();
    let kind = webrtc(StreamSignaling::Practice, Vec::new(), true);
    let mut without = connect(&registry, "a", kind);
    let StreamStatus::Failed { problem } = without.status().await else {
        panic!("it should fail");
    };
    assert_eq!(problem.reason, Reason::NoPath);
    assert!(problem.message.contains("needs a TURN server"));
    assert_eq!(
        without.peer.unwrap().steps[1].state,
        StreamStepState::Failed
    );

    let (_server, port) = turn_server().await;
    let kind = webrtc(
        StreamSignaling::Practice,
        vec![turn_at(port, "wrong")],
        true,
    );
    let mut wrong = connect(&registry, "b", kind);
    let StreamStatus::Failed { problem } = wrong.status().await else {
        panic!("it should fail");
    };
    assert_eq!(problem.reason, Reason::NoPath, "{}", problem.message);
    assert!(!problem.message.contains("wrong"), "{}", problem.message);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_server_address_that_cannot_be_used_is_named() {
    let registry = registry();
    let server = StreamIceServer {
        id: "s".into(),
        url: "turns:example.test".into(),
        username: String::new(),
        credential: String::new(),
    };
    let kind = webrtc(StreamSignaling::Practice, vec![server], false);
    let mut side = connect(&registry, "a", kind);
    let StreamStatus::Failed { problem } = side.status().await else {
        panic!("it should fail");
    };
    assert_eq!(problem.reason, Reason::InvalidAddress);
    assert!(problem.message.contains("TLS"));
}

fn call_target(kind: StreamKind, secret_keys: Vec<String>) -> StreamTarget {
    StreamTarget {
        id: "a".into(),
        project_id: "p".into(),
        secret_keys,
        kind,
        mapping: Default::default(),
    }
}

fn no_variables() -> StreamVariables {
    StreamVariables {
        values: HashMap::new(),
        secret_names: Vec::new(),
        missing_secrets: HashSet::new(),
    }
}

fn direct() -> NetworkSettings {
    NetworkSettings {
        timeout: Duration::from_secs(20),
        follow_redirects: true,
        proxy_url: None,
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_calls_offer_is_posted_and_the_answer_returned() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/call", listener.local_addr().unwrap());
    let serving = tokio::spawn(async move {
        let (mut tcp, _) = listener.accept().await.unwrap();
        let (_, body) = read_request(&mut tcp).await;
        let answer = serde_json::json!({ "type": "answer", "sdp": "v=0\n s=-\n" });
        reply(&mut tcp, "200 OK", &answer.to_string()).await;
        body
    });

    let target = call_target(webrtc(http(url, true), Vec::new(), false), Vec::new());
    let answer = registry()
        .call_offer(&NoSecrets, &target, &no_variables(), direct(), "v=0".into())
        .unwrap()
        .await
        .unwrap();

    assert_eq!(answer.sdp, "v=0\r\ns=-\r\n");
    assert_eq!(answer.resource, None);
    let sent: serde_json::Value = serde_json::from_str(&serving.await.unwrap()).unwrap();
    assert_eq!(sent, serde_json::json!({ "type": "offer", "sdp": "v=0" }));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_calls_offer_that_is_refused_says_why() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/call", listener.local_addr().unwrap());
    tokio::spawn(async move {
        let (mut tcp, _) = listener.accept().await.unwrap();
        read_request(&mut tcp).await;
        reply(&mut tcp, "403 Forbidden", "no room").await;
    });

    let target = call_target(webrtc(http(url, false), Vec::new(), false), Vec::new());
    let failure = registry()
        .call_offer(&NoSecrets, &target, &no_variables(), direct(), "v=0".into())
        .unwrap()
        .await
        .unwrap_err();

    assert!(format!("{failure:?}").contains("status 403"), "{failure:?}");
}

#[test]
fn a_call_is_told_the_servers_with_their_passwords() {
    let kind = webrtc(
        StreamSignaling::Practice,
        vec![turn_at(3478, "typed")],
        false,
    );
    let target = call_target(kind, Vec::new());
    let registry = registry();

    let servers = registry
        .call_servers(&NoSecrets, &target, &no_variables())
        .unwrap();
    assert_eq!(servers[0].credential, "typed");

    // A password that is on no device stops the call, as it stops Connect.
    let kind = webrtc(StreamSignaling::Practice, vec![turn_at(3478, "")], false);
    let missing =
        registry.call_servers(&NoSecrets, &call_target(kind, Vec::new()), &no_variables());
    assert!(missing.is_err());
}

fn websocket_signaling(url: String) -> StreamSignaling {
    StreamSignaling::WebSocket {
        request: Box::new(draft(url)),
        offer_path: "data.offer".into(),
        answer_path: "data.answer".into(),
        candidate_path: String::new(),
    }
}

fn draft(url: String) -> HttpRequestDraft {
    let StreamSignaling::Http { request, .. } = http(url, false) else {
        unreachable!();
    };
    *request
}

/// Accepts one WebSocket, sends the offer back as a server that tells everyone would,
/// then answers with what `answer` makes of it.
async fn signaling_server<F, Fut>(answer: F) -> String
where
    F: FnOnce(String) -> Fut + Send + 'static,
    Fut: std::future::Future<Output = String> + Send,
{
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("ws://{}/signal", listener.local_addr().unwrap());
    tokio::spawn(async move {
        let (tcp, _) = listener.accept().await.unwrap();
        let mut socket = tokio_tungstenite::accept_async(tcp).await.unwrap();
        let offered = socket.next().await.unwrap().unwrap();
        let offered = offered.into_text().unwrap().to_string();
        socket.send(offered.clone().into()).await.unwrap();
        let message: serde_json::Value = serde_json::from_str(&offered).unwrap();
        assert_eq!(message["type"], "offer");
        let sdp = message["data"]["offer"].as_str().unwrap().to_owned();
        let answer = serde_json::json!({ "data": { "answer": answer(sdp).await } });
        socket.send(answer.to_string().into()).await.unwrap();
        let candidate =
            serde_json::json!({ "candidate": "candidate:1 1 udp 1 127.0.0.1 9 typ host" });
        socket.send(candidate.to_string().into()).await.unwrap();
        while socket.next().await.is_some() {}
    });
    url
}

#[tokio::test(flavor = "multi_thread")]
async fn a_peer_is_reached_through_a_websocket() {
    let registry = registry();
    let manual = StreamSignaling::Manual { offers: false };
    let mut answering = connect(&registry, "answer", webrtc(manual, Vec::new(), false));
    answering.waiting(StreamWaiting::Offer).await;

    let url = {
        let registry = Arc::clone(&registry);
        let (session, asked) = (answering.session, unbounded_channel::<String>());
        let (ask, mut offers) = asked;
        let (tell, mut answers) = unbounded_channel::<String>();
        tokio::spawn(async move {
            let offer = offers.recv().await.unwrap();
            registry.describe("answer", session, offer).await.unwrap();
        });
        let url = signaling_server(move |offer| async move {
            ask.send(offer).unwrap();
            answers.recv().await.unwrap()
        })
        .await;
        (url, tell)
    };
    let (url, tell) = url;
    let kind = webrtc(websocket_signaling(url), Vec::new(), false);
    let mut offering = connect(&registry, "offer", kind);
    let answer = answering.waiting(StreamWaiting::Peer).await.answer.unwrap();
    tell.send(answer).unwrap();

    offering.live().await;
    offering.send(0, text("over the socket")).await.unwrap();
    answering.received("over the socket").await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_calls_offer_goes_over_a_websocket_with_the_candidates_that_follow() {
    let url = signaling_server(|_| async { "v=0\r\ns=peer\r\n".to_owned() }).await;
    let kind = webrtc(websocket_signaling(url), Vec::new(), false);
    let answer = registry()
        .call_offer(
            &NoSecrets,
            &call_target(kind, Vec::new()),
            &no_variables(),
            direct(),
            "v=0\r\ns=me\r\n".into(),
        )
        .unwrap()
        .await
        .unwrap();

    assert_eq!(answer.sdp, "v=0\r\ns=peer\r\n");
    assert_eq!(answer.candidates.len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_whip_session_is_opened_with_the_offer_and_ended_with_delete() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}/whip", listener.local_addr().unwrap());
    let serving = tokio::spawn(async move {
        let (mut tcp, _) = listener.accept().await.unwrap();
        let (_, body) = read_request(&mut tcp).await;
        tcp.write_all(
            b"HTTP/1.1 201 Created\r\nLocation: /whip/7\r\nContent-Length: 5\r\nConnection: close\r\n\r\nv=0\r\n",
        )
        .await
        .unwrap();
        drop(tcp);
        let (mut tcp, _) = listener.accept().await.unwrap();
        let (head, _) = read_request(&mut tcp).await;
        reply(&mut tcp, "200 OK", "").await;
        (body, head)
    });

    let mut request = draft(url.clone());
    request.auth = RequestAuth::Bearer {
        token: "stream-key".into(),
    };
    let signaling = StreamSignaling::Whip {
        request: Box::new(request),
    };
    let target = call_target(webrtc(signaling, Vec::new(), false), Vec::new());
    let registry = registry();
    let answer = registry
        .call_offer(&NoSecrets, &target, &no_variables(), direct(), "v=0".into())
        .unwrap()
        .await
        .unwrap();
    let resource = answer.resource.unwrap();
    assert_eq!(resource, format!("{url}/7"));

    registry
        .call_close(&NoSecrets, &target, &no_variables(), direct(), resource)
        .unwrap()
        .await
        .unwrap();
    let (body, head) = serving.await.unwrap();
    assert_eq!(body, "v=0");
    let head = format!("{head:?}");
    assert!(head.contains("DELETE /whip/7"), "{head}");
    assert!(head.contains("Bearer stream-key"), "{head}");

    // The token never goes to another server than the one the offer went to.
    let elsewhere = registry
        .call_close(
            &NoSecrets,
            &target,
            &no_variables(),
            direct(),
            "http://example.test/whip/7".into(),
        )
        .unwrap()
        .await;
    assert!(elsewhere.is_err());
}

struct Host {
    events: tokio::sync::mpsc::UnboundedSender<CallPageEvent>,
}

impl CallHost for Host {
    fn asset(&self, path: &str) -> Option<(Vec<u8>, String)> {
        (path == "/call.html").then(|| (b"<html>".to_vec(), "text/html".to_owned()))
    }
    fn servers(&self) -> Result<Vec<StreamIceServer>, Failure> {
        Ok(Vec::new())
    }
    fn offer(&self, _: String) -> Answer<StreamCallAnswer> {
        Box::pin(async { Err(Failure::Validation("no room".into())) })
    }
    fn end(&self, _: String) -> Answer<()> {
        Box::pin(async { Ok(()) })
    }
    fn event(&self, event: CallPageEvent) {
        let _ = self.events.send(event);
    }
}

/// One request; returns the whole reply.
async fn ask(address: &str, head: &str, body: &str) -> String {
    let mut tcp = TcpStream::connect(address).await.unwrap();
    let request = format!("{head}\r\nContent-Length: {}\r\n\r\n{body}", body.len());
    tcp.write_all(request.as_bytes()).await.unwrap();
    let mut reply = String::new();
    tcp.read_to_string(&mut reply).await.unwrap();
    reply
}

#[tokio::test(flavor = "multi_thread")]
async fn the_call_page_answers_only_the_browser_that_used_its_link() {
    let (events, mut heard) = unbounded_channel();
    let page = CallPage::start("{\"name\":\"n\"}".into(), Box::new(Host { events })).unwrap();
    let url = page.url();
    let (address, path) = url
        .strip_prefix("http://")
        .unwrap()
        .split_once('/')
        .unwrap();
    let get = |path: &str, extra: &str| format!("GET {path} HTTP/1.1\r\nHost: {address}{extra}");

    // Another website has neither the host nor the cookie.
    let foreign = format!("GET /{path} HTTP/1.1\r\nHost: evil.test");
    assert!(ask(address, &foreign, "").await.starts_with("HTTP/1.1 403"));
    assert!(
        ask(address, &get("/", ""), "")
            .await
            .starts_with("HTTP/1.1 403")
    );

    let opened = ask(address, &get(&format!("/{path}"), ""), "").await;
    assert!(opened.starts_with("HTTP/1.1 303"), "{opened}");
    assert_eq!(heard.recv().await, Some(CallPageEvent::Opened));
    let again = ask(address, &get(&format!("/{path}"), ""), "").await;
    assert!(again.contains("already used"), "{again}");

    let cookie = opened.split("set-cookie: ").nth(1).unwrap();
    let cookie = format!("\r\nCookie: {}", cookie.split(';').next().unwrap());
    let html = ask(address, &get("/", &cookie), "").await;
    assert!(html.ends_with("<html>"), "{html}");
    assert!(
        ask(address, &get("/assets/../x", &cookie), "")
            .await
            .starts_with("HTTP/1.1 404")
    );
    let setup = ask(address, &get("/api/setup", &cookie), "").await;
    assert!(setup.ends_with("{\"name\":\"n\"}"), "{setup}");

    let post = |path: &str, origin: &str| {
        format!("POST {path} HTTP/1.1\r\nHost: {address}\r\nOrigin: {origin}{cookie}")
    };
    let own = format!("http://{address}");
    let other = ask(address, &post("/api/state", "http://evil.test"), "{}").await;
    assert!(other.starts_with("HTTP/1.1 403"), "{other}");
    ask(address, &post("/api/state", &own), "{}").await;
    assert_eq!(
        heard.recv().await,
        Some(CallPageEvent::State { json: "{}".into() })
    );
    let refused = ask(address, &post("/api/offer", &own), "v=0").await;
    assert!(refused.ends_with("no room"), "{refused}");

    page.send("{\"type\":\"end\"}".into());
    let next = ask(address, &get("/api/commands", &cookie), "").await;
    assert!(next.contains("end"), "{next}");

    // Nothing waits for a command any more, so the page is taken to be closed.
    let closed = tokio::time::timeout(Duration::from_secs(15), heard.recv()).await;
    assert_eq!(closed.unwrap(), Some(CallPageEvent::Closed));
}
