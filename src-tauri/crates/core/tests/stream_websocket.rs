//! WebSocket sessions against a real local server.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::http::NetworkSettings;
use api_caffeine_core::request::{
    HttpMethod, HttpRequestDraft, KeyValue, RequestAuth, RequestBody,
};
use api_caffeine_core::secrets::SecretStore;
use api_caffeine_core::stream::model::{
    StreamClosedBy, StreamDirection, StreamEvent, StreamFault, StreamFormat, StreamKind,
    StreamParticipant, StreamPayload, StreamPing, StreamProblemReason as Reason, StreamRow,
    StreamRowKind, StreamStatus, StreamTarget, StreamVariables,
};
use api_caffeine_core::stream::registry::{Registry, Timing};
use futures_util::{SinkExt as _, StreamExt as _};
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc::{UnboundedReceiver, unbounded_channel};
use tokio_tungstenite::accept_hdr_async;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};
use tokio_tungstenite::tungstenite::protocol::CloseFrame;

/// What a test server does with a text message.
async fn answer(tcp: TcpStream, number: usize) {
    let mut given = String::new();
    #[allow(clippy::result_large_err)]
    let accept = |request: &Request, mut response: Response| {
        given = format!("{} {:?}", request.uri(), request.headers());
        if request.headers().contains_key("sec-websocket-protocol") {
            response
                .headers_mut()
                .insert("sec-websocket-protocol", "chat.v2".parse().unwrap());
        }
        Ok(response)
    };
    let mut socket = accept_hdr_async(tcp, accept).await.unwrap();
    while let Some(Ok(message)) = socket.next().await {
        let reply = match &message {
            Message::Text(text) => match text.as_str() {
                "who" => Some(Message::text(given.clone())),
                "bytes" => Some(Message::binary(given.clone().into_bytes())),
                "number" => Some(Message::text(number.to_string())),
                "bye" => {
                    let close = CloseFrame {
                        code: 4000.into(),
                        reason: "Done".into(),
                    };
                    let _ = socket.close(Some(close)).await;
                    None
                }
                // Without a close frame.
                "cut" => return,
                "huge" => Some(Message::text("x".repeat(17 * 1024 * 1024))),
                _ => Some(message),
            },
            Message::Binary(_) => Some(message),
            _ => None,
        };
        if let Some(reply) = reply
            && socket.send(reply).await.is_err()
        {
            break;
        }
    }
}

/// `ws://` address of a server that counts its connections.
async fn serve() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = format!("ws://{}", listener.local_addr().unwrap());
    let count = Arc::new(AtomicUsize::new(0));
    tokio::spawn(async move {
        while let Ok((tcp, _)) = listener.accept().await {
            tokio::spawn(answer(tcp, count.fetch_add(1, Ordering::SeqCst) + 1));
        }
    });
    address
}

#[derive(Default)]
struct Store;

impl SecretStore for Store {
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

struct Setup {
    url: String,
    reconnect: bool,
    token: &'static str,
    headers: Vec<(&'static str, &'static str)>,
    subprotocols: Vec<&'static str>,
    variables: StreamVariables,
    on_connect: Vec<&'static str>,
    /// Interval in milliseconds, and the message sent instead of a ping frame.
    ping: Option<(u32, Option<&'static str>)>,
    max_message_bytes: Option<u32>,
    /// Each with its own `{{token}}`; an empty one has none on this device.
    participants: Vec<(&'static str, &'static str)>,
}

fn to(url: impl Into<String>) -> Setup {
    Setup {
        url: url.into(),
        reconnect: false,
        token: "",
        headers: Vec::new(),
        subprotocols: Vec::new(),
        variables: StreamVariables::default(),
        on_connect: Vec::new(),
        ping: None,
        max_message_bytes: None,
        participants: Vec::new(),
    }
}

struct Harness {
    registry: Registry,
    session: u64,
    events: UnboundedReceiver<StreamEvent>,
}

impl Harness {
    fn connect(setup: Setup) -> Harness {
        let registry = Registry::with_timing(Timing {
            retry_default: Duration::from_millis(40),
            retry_floor: Duration::from_millis(10),
            retry_cap: Duration::from_millis(80),
            close_wait: Duration::from_millis(200),
            tick: Duration::from_millis(5),
        });
        registry.set_scope(Some(("u1".into(), "p1".into())));
        let auth = if setup.token.is_empty() {
            RequestAuth::None
        } else {
            RequestAuth::Bearer {
                token: setup.token.into(),
            }
        };
        let target = StreamTarget {
            id: "c1".into(),
            project_id: "p1".into(),
            secret_keys: Vec::new(),
            mapping: Default::default(),
            kind: StreamKind::WebSocket {
                reconnect: setup.reconnect,
                on_connect: setup
                    .on_connect
                    .iter()
                    .map(|text| StreamPayload::Text {
                        text: (*text).into(),
                    })
                    .collect(),
                ping: setup.ping.map(|(every_ms, message)| StreamPing {
                    every_ms,
                    message: message.map(Into::into),
                }),
                max_message_bytes: setup.max_message_bytes,
                participants: setup
                    .participants
                    .iter()
                    .map(|(name, token)| StreamParticipant {
                        name: (*name).into(),
                        variables: HashMap::from([("token".into(), (*token).into())]),
                        secret_names: vec!["token".into()],
                    })
                    .collect(),
                subprotocols: setup.subprotocols.iter().map(|s| (*s).to_owned()).collect(),
                request: HttpRequestDraft {
                    method: HttpMethod::Get,
                    url: setup.url,
                    params: Vec::new(),
                    headers: setup
                        .headers
                        .iter()
                        .map(|(key, value)| KeyValue {
                            key: (*key).into(),
                            value: (*value).into(),
                            enabled: true,
                        })
                        .collect(),
                    auth,
                    body: RequestBody::default(),
                    response_schema_enabled: false,
                    response_schema_source: String::new(),
                },
                socketio: None,
            },
        };
        let settings = NetworkSettings {
            timeout: Duration::from_secs(5),
            follow_redirects: true,
            proxy_url: None,
        };
        let (send, events) = unbounded_channel();
        let session = registry
            .connect(
                &Store,
                target,
                &setup.variables,
                settings,
                Arc::new(move |event| {
                    let _ = send.send(event);
                }),
            )
            .unwrap();
        Harness {
            registry,
            session,
            events,
        }
    }

    async fn event(&mut self) -> StreamEvent {
        tokio::time::timeout(Duration::from_secs(10), self.events.recv())
            .await
            .expect("no event in time")
            .expect("events ended")
    }

    /// The next state, skipping ticks.
    async fn status(&mut self) -> StreamStatus {
        loop {
            if let StreamEvent::Status { status, .. } = self.event().await {
                return status;
            }
        }
    }

    async fn live(&mut self) -> api_caffeine_core::stream::model::StreamHandshake {
        assert_eq!(self.status().await, StreamStatus::Connecting);
        match self.status().await {
            StreamStatus::Live { handshake, .. } => handshake,
            other => panic!("not live: {other:?}"),
        }
    }

    fn rows(&self) -> Vec<StreamRow> {
        self.registry.rows("c1", self.session, 0, 100).unwrap().rows
    }

    /// Waits until `count` messages have arrived, and gives them all.
    async fn received(&mut self, count: u64) -> Vec<StreamRow> {
        loop {
            if let StreamEvent::Tick { received, .. } = self.event().await
                && received >= count
            {
                return self.rows();
            }
        }
    }

    async fn send(&self, text: &str) -> Result<(), Failure> {
        let payload = StreamPayload::Text { text: text.into() };
        let variables = StreamVariables {
            values: HashMap::from([("room".into(), "lobby".into())]),
            ..StreamVariables::default()
        };
        self.registry
            .send("c1", self.session, 0, payload, &variables)
            .await
    }

    async fn close(&self, code: u16, reason: &str) -> Result<(), Failure> {
        self.registry
            .close("c1", self.session, 0, Some(code), reason.into())
            .await
    }
}

fn last(rows: &[StreamRow]) -> &StreamRow {
    rows.last().unwrap()
}

fn by_user(code: Option<u16>, reason: &str) -> StreamStatus {
    StreamStatus::Closed {
        by: StreamClosedBy::User,
        code,
        reason: reason.into(),
    }
}

#[tokio::test]
async fn rows_go_both_ways() {
    let url = serve().await;
    let mut h = Harness::connect(Setup {
        subprotocols: vec!["chat.v2"],
        ..to(url.clone())
    });
    let handshake = h.live().await;
    assert_eq!(handshake.status, 101);
    assert_eq!(handshake.subprotocol.as_deref(), Some("chat.v2"));
    assert!(handshake.url.starts_with(&url));

    h.send("hello").await.unwrap();
    let rows = h.received(1).await;
    assert_eq!(rows[0].kind, StreamRowKind::Open);
    assert_eq!(
        (rows[1].direction, rows[1].extract.as_str()),
        (StreamDirection::Sent, "hello")
    );
    assert_eq!(
        (rows[2].direction, rows[2].extract.as_str()),
        (StreamDirection::Received, "hello")
    );

    let data = StreamPayload::Base64 {
        data: "AP8H".into(),
    };
    h.registry
        .send("c1", h.session, 0, data, &StreamVariables::default())
        .await
        .unwrap();
    let rows = h.received(2).await;
    assert_eq!(last(&rows).format, StreamFormat::Binary);
    assert_eq!(
        (last(&rows).extract.as_str(), last(&rows).size),
        ("00 ff 07", 3)
    );

    let wrong = StreamPayload::Base64 { data: "?".into() };
    assert!(
        h.registry
            .send("c1", h.session, 0, wrong, &StreamVariables::default())
            .await
            .is_err()
    );
}

#[tokio::test]
async fn an_address_in_a_variable_and_a_secret_everywhere() {
    let base = serve().await;
    let mut h = Harness::connect(Setup {
        token: "{{token}}",
        headers: vec![("x-plain", "shown")],
        variables: StreamVariables {
            values: HashMap::from([
                ("base".into(), base),
                ("token".into(), "s3cr3t-value".into()),
            ]),
            secret_names: vec!["token".into()],
            missing_secrets: HashSet::new(),
        },
        ..to("{{base}}/chat")
    });
    h.live().await;

    h.send("who").await.unwrap();
    h.send("bytes").await.unwrap();
    h.send("I am s3cr3t-value").await.unwrap();
    let rows = h.received(3).await;

    for row in &rows {
        let shown = [
            h.registry.message("c1", h.session, row.sequence, "raw"),
            Ok(row.extract.clone()),
        ];
        for text in shown.into_iter().flatten() {
            assert!(!text.contains("s3cr3t"), "{text}");
            // The same in hex.
            assert!(!text.contains("73 33 63 72 33 74"), "{text}");
        }
    }
    let found = h.registry.search("c1", h.session, "x-plain").unwrap();
    assert_eq!(found.len(), 1, "the server got the header");
}

#[tokio::test]
async fn a_close_sends_the_code_and_keeps_the_answer() {
    let mut h = Harness::connect(to(serve().await));
    h.live().await;

    assert!(h.close(1006, "").await.is_err(), "not a code to send");
    h.close(4001, "Session ended").await.unwrap();

    assert_eq!(h.status().await, by_user(Some(4001), "Session ended"));
    let rows = h.rows();
    assert_eq!(last(&rows).kind, StreamRowKind::Close);
    assert_eq!(last(&rows).extract, "Closed with 4001: Session ended");
    assert_eq!(
        h.send("late").await.unwrap_err().message(),
        "Not connected."
    );
}

#[tokio::test]
async fn disconnect_closes_normally_and_drop_says_so() {
    let url = serve().await;
    let mut h = Harness::connect(to(url.clone()));
    h.live().await;
    h.registry.disconnect("c1");
    assert_eq!(h.status().await, by_user(Some(1000), ""));

    let mut h = Harness::connect(to(url));
    h.live().await;
    h.registry.drop_socket("c1", h.session, 0).unwrap();
    assert_eq!(h.status().await, by_user(None, ""));
    assert_eq!(last(&h.rows()).extract, "Dropped without a close frame");
}

#[tokio::test]
async fn the_servers_close_and_a_loss_are_told_apart() {
    let url = serve().await;
    let mut h = Harness::connect(to(url.clone()));
    h.live().await;
    h.send("bye").await.unwrap();
    assert_eq!(
        h.status().await,
        StreamStatus::Closed {
            by: StreamClosedBy::Server,
            code: Some(4000),
            reason: "Done".into()
        }
    );
    assert_eq!(last(&h.rows()).direction, StreamDirection::Received);

    let mut h = Harness::connect(to(url));
    h.live().await;
    h.send("cut").await.unwrap();
    assert!(matches!(
        h.status().await,
        StreamStatus::Lost { problem } if problem.reason == Reason::ConnectionLost
    ));
}

#[tokio::test]
async fn reconnects_after_a_loss_until_disconnected() {
    let mut h = Harness::connect(Setup {
        reconnect: true,
        ..to(serve().await)
    });
    h.live().await;
    h.send("cut").await.unwrap();

    assert!(matches!(
        h.status().await,
        StreamStatus::Reconnecting { attempt: 1, .. }
    ));
    assert!(matches!(h.status().await, StreamStatus::Live { .. }));
    h.send("number").await.unwrap();
    let rows = h.received(1).await;
    assert_eq!(last(&rows).extract, "2");
    let kinds: Vec<StreamRowKind> = rows.iter().map(|r| r.kind).collect();
    assert!(kinds.contains(&StreamRowKind::Drop) && kinds.contains(&StreamRowKind::Resume));

    h.registry.disconnect("c1");
    assert_eq!(h.status().await, by_user(Some(1000), ""));
}

#[tokio::test]
async fn a_message_over_the_limit_ends_the_session() {
    let mut h = Harness::connect(Setup {
        reconnect: true,
        ..to(serve().await)
    });
    h.live().await;
    h.send("huge").await.unwrap();

    assert!(matches!(
        h.status().await,
        StreamStatus::Lost { problem } if problem.reason == Reason::MessageTooLarge
    ));
}

#[tokio::test]
async fn a_refusal_shows_the_reply_without_the_secret() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("ws://{}", listener.local_addr().unwrap());
    tokio::spawn(async move {
        let (mut tcp, _) = listener.accept().await.unwrap();
        let mut head = [0u8; 4096];
        let _ = tcp.read(&mut head).await;
        let reply = "HTTP/1.1 403 Forbidden\r\ncontent-length: 16\r\n\r\nno, tok-123456!!";
        tcp.write_all(reply.as_bytes()).await.unwrap();
        tokio::time::sleep(Duration::from_secs(10)).await;
    });
    let mut h = Harness::connect(Setup {
        token: "tok-123456",
        ..to(url)
    });

    assert_eq!(h.status().await, StreamStatus::Connecting);
    let StreamStatus::Failed { problem } = h.status().await else {
        panic!("connected");
    };
    assert_eq!(problem.reason, Reason::Unauthorized);
    let reply = problem.reply.unwrap();
    assert_eq!(reply.status, 403);
    assert!(!reply.body.contains("tok-123456"), "{}", reply.body);
}

#[tokio::test]
async fn a_variable_without_a_value_sends_nothing() {
    let mut h = Harness::connect(to("wss://{{host}}/x"));

    assert_eq!(h.status().await, StreamStatus::Connecting);
    assert!(matches!(
        h.status().await,
        StreamStatus::Failed { problem } if problem.reason == Reason::MissingVariable
    ));
}

#[tokio::test]
async fn a_change_of_scope_ends_the_session_and_drops_the_log() {
    let mut h = Harness::connect(to(serve().await));
    h.live().await;

    h.registry.set_scope(Some(("u1".into(), "p2".into())));

    assert_eq!(h.status().await, by_user(None, ""));
    assert!(h.registry.rows("c1", h.session, 0, 10).is_err());
    assert!(h.send("late").await.is_err());
}

/// Waits until the rows satisfy `done`, and gives them.
async fn rows_until(h: &mut Harness, done: impl Fn(&[StreamRow]) -> bool) -> Vec<StreamRow> {
    loop {
        let rows = h.rows();
        if done(&rows) {
            return rows;
        }
        h.event().await;
    }
}

#[tokio::test]
async fn messages_set_for_connecting_go_first_with_their_variables_filled() {
    let mut variables = StreamVariables::default();
    variables
        .values
        .insert("key".into(), "sign-in-canary".into());
    variables.secret_names.push("key".into());
    let mut h = Harness::connect(Setup {
        on_connect: vec!["auth {{key}}", "number"],
        variables,
        ..to(serve().await)
    });
    h.live().await;
    let rows = h.received(2).await;
    let messages: Vec<&StreamRow> = rows
        .iter()
        .filter(|r| r.kind == StreamRowKind::Message)
        .collect();

    assert_eq!(rows[0].kind, StreamRowKind::Open);
    assert_eq!(messages[0].direction, StreamDirection::Sent);
    assert_eq!(messages[1].extract, "number");
    assert!(!rows.iter().any(|r| r.extract.contains("sign-in-canary")));
}

#[tokio::test]
async fn a_message_set_for_connecting_that_cannot_be_filled_opens_nothing() {
    let mut h = Harness::connect(Setup {
        on_connect: vec!["join {{room}}"],
        ..to(serve().await)
    });

    assert_eq!(h.status().await, StreamStatus::Connecting);
    assert!(matches!(
        h.status().await,
        StreamStatus::Failed { problem } if problem.reason == Reason::MissingVariable
    ));
}

#[tokio::test]
async fn a_variable_is_filled_when_a_message_is_sent() {
    let mut h = Harness::connect(to(serve().await));
    h.live().await;
    h.send("join {{room}}").await.unwrap();
    let rows = h.received(1).await;

    assert_eq!(last(&rows).extract, "join lobby");
    assert!(h.send("join {{nobody}}").await.is_err());
}

#[tokio::test]
async fn each_ping_shows_how_long_its_reply_took() {
    let mut h = Harness::connect(Setup {
        ping: Some((20, None)),
        ..to(serve().await)
    });
    h.live().await;
    let rows = rows_until(&mut h, |rows| {
        rows.iter().any(|r| r.kind == StreamRowKind::Pong)
    })
    .await;

    let pong = rows.iter().find(|r| r.kind == StreamRowKind::Pong).unwrap();
    assert!(pong.extract.starts_with("Pong after "), "{}", pong.extract);
    assert!(rows.iter().any(|r| r.kind == StreamRowKind::Ping));
}

#[tokio::test]
async fn a_ping_message_is_sent_in_place_of_a_ping() {
    let mut h = Harness::connect(Setup {
        ping: Some((20, Some("number"))),
        ..to(serve().await)
    });
    h.live().await;
    let rows = h.received(1).await;

    assert!(rows.iter().any(|r| r.extract == "number"));
    assert!(!rows.iter().any(|r| r.kind == StreamRowKind::Ping));
}

#[tokio::test]
async fn a_server_that_stops_answering_is_marked_unresponsive() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("ws://{}", listener.local_addr().unwrap());
    tokio::spawn(async move {
        let (tcp, _) = listener.accept().await.unwrap();
        // Never read again, so no ping is answered.
        let _socket = tokio_tungstenite::accept_async(tcp).await.unwrap();
        tokio::time::sleep(Duration::from_secs(10)).await;
    });
    let mut h = Harness::connect(Setup {
        ping: Some((20, None)),
        ..to(url)
    });
    h.live().await;

    assert!(matches!(
        h.status().await,
        StreamStatus::Live {
            unresponsive: true,
            ..
        }
    ));
}

#[tokio::test]
async fn a_smaller_limit_applies_to_both_directions() {
    let mut h = Harness::connect(Setup {
        max_message_bytes: Some(64),
        ..to(serve().await)
    });
    h.live().await;

    assert!(h.send(&"x".repeat(65)).await.is_err());
    h.send("who").await.unwrap();
    assert!(matches!(
        h.status().await,
        StreamStatus::Lost { problem } if problem.reason == Reason::MessageTooLarge
    ));
}

impl Harness {
    /// The next state of any participant, with whose it is.
    async fn status_of(&mut self) -> (u8, StreamStatus) {
        loop {
            if let StreamEvent::Status {
                participant,
                status,
                ..
            } = self.event().await
            {
                return (participant, status);
            }
        }
    }

    /// Waits until the first `count` participants are live.
    async fn all_live(&mut self, count: usize) {
        let mut live = HashSet::new();
        while live.len() < count {
            let (participant, status) = self.status_of().await;
            if matches!(status, StreamStatus::Live { .. }) {
                live.insert(participant);
            }
        }
    }

    async fn send_as(&self, participant: u8, text: &str) -> Result<(), Failure> {
        let payload = StreamPayload::Text { text: text.into() };
        self.registry
            .send(
                "c1",
                self.session,
                participant,
                payload,
                &StreamVariables::default(),
            )
            .await
    }

    /// Waits for a row that fits, among all kept.
    async fn row(&self, fits: impl Fn(&StreamRow) -> bool) -> StreamRow {
        for _ in 0..200 {
            if let Some(row) = self.rows().into_iter().find(&fits) {
                return row;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("no such row: {:?}", self.rows());
    }

    fn raw(&self, row: &StreamRow) -> String {
        self.registry
            .message("c1", self.session, row.sequence, "raw")
            .unwrap()
    }
}

#[tokio::test]
async fn each_participant_has_a_socket_and_values_of_its_own() {
    let mut setup = to(serve().await);
    setup.token = "{{token}}";
    setup.participants = vec![("Ali", "ali-secret"), ("Sara", "sara-secret")];
    let mut h = Harness::connect(setup);
    h.all_live(2).await;

    let answer_to = |participant: u8| {
        move |r: &StreamRow| {
            r.participant == participant
                && r.direction == StreamDirection::Received
                && r.kind == StreamRowKind::Message
        }
    };
    for participant in [0, 1] {
        h.send_as(participant, "who").await.unwrap();
        let echo = h.row(answer_to(participant)).await;
        let given = h.raw(&echo);
        assert!(given.contains("authorization"), "{given}");
        assert!(!given.contains("secret"), "{given}");
    }

    // A value of one is masked even in what another says.
    h.send_as(1, "Ali has ali-secret").await.unwrap();
    let said = h
        .row(|r| r.participant == 1 && r.extract.starts_with("Ali has"))
        .await;
    assert!(!said.extract.contains("ali-secret"), "{}", said.extract);
}

#[tokio::test]
async fn one_participant_leaves_and_connects_again() {
    let mut setup = to(serve().await);
    setup.participants = vec![("Ali", "a"), ("Sara", "s")];
    let mut h = Harness::connect(setup);
    h.all_live(2).await;

    h.registry.drop_socket("c1", h.session, 1).unwrap();
    assert_eq!(h.status_of().await, (1, by_user(None, "")));
    assert!(h.send_as(1, "gone").await.is_err());
    h.send_as(0, "still here").await.unwrap();

    h.registry.join("c1", h.session, 1).unwrap();
    assert!(h.registry.join("c1", h.session, 0).is_err(), "already in");
    h.all_live(1).await;
    h.send_as(1, "back").await.unwrap();

    h.registry.disconnect("c1");
    let mut closed = HashSet::new();
    while closed.len() < 2 {
        let (participant, status) = h.status_of().await;
        if matches!(status, StreamStatus::Closed { .. }) {
            closed.insert(participant);
        }
    }
    assert!(h.registry.join("c1", h.session, 1).is_err(), "nobody is in");
}

#[tokio::test]
async fn a_participant_without_its_secret_fails_alone() {
    let mut setup = to(serve().await);
    setup.token = "{{token}}";
    setup.participants = vec![("Ali", "a"), ("Sara", "")];
    let mut h = Harness::connect(setup);
    let (mut live, mut failed) = (false, false);
    while !(live && failed) {
        match h.status_of().await {
            (0, StreamStatus::Live { .. }) => live = true,
            (1, StreamStatus::Failed { problem }) => {
                assert_eq!(problem.reason, Reason::MissingSecret);
                failed = true;
            }
            _ => {}
        }
    }
}

#[tokio::test]
async fn a_fifth_participant_is_refused() {
    let registry = Registry::default();
    registry.set_scope(Some(("u1".into(), "p1".into())));
    let target = StreamTarget {
        id: "c1".into(),
        project_id: "p1".into(),
        secret_keys: Vec::new(),
        mapping: Default::default(),
        kind: StreamKind::WebSocket {
            request: HttpRequestDraft {
                method: HttpMethod::Get,
                url: serve().await,
                params: Vec::new(),
                headers: Vec::new(),
                auth: RequestAuth::None,
                body: RequestBody::default(),
                response_schema_enabled: false,
                response_schema_source: String::new(),
            },
            reconnect: false,
            subprotocols: Vec::new(),
            on_connect: Vec::new(),
            ping: None,
            max_message_bytes: None,
            participants: vec![StreamParticipant::default(); 5],
            socketio: None,
        },
    };
    let settings = NetworkSettings {
        timeout: Duration::from_secs(5),
        follow_redirects: true,
        proxy_url: None,
    };
    let refused = registry.connect(
        &Store,
        target,
        &StreamVariables::default(),
        settings,
        Arc::new(|_| {}),
    );
    assert!(refused.unwrap_err().message().contains("Four"));
}

#[tokio::test]
async fn a_participants_value_may_name_an_environment_variable() {
    let mut setup = to(serve().await);
    setup.token = "{{token}}";
    setup.participants = vec![("Sara", "{{saraToken}}")];
    setup.variables = StreamVariables {
        values: HashMap::from([("saraToken".into(), "from-environment".into())]),
        secret_names: vec!["saraToken".into()],
        ..StreamVariables::default()
    };
    let mut h = Harness::connect(setup);
    h.live().await;
    h.send_as(0, "who").await.unwrap();
    let echo = h
        .row(|r| r.direction == StreamDirection::Received && r.kind == StreamRowKind::Message)
        .await;
    let given = h.raw(&echo);
    assert!(given.contains("authorization"), "{given}");
    assert!(!given.contains("from-environment"), "{given}");
    assert!(!given.contains("saraToken"), "{given}");
}

#[tokio::test]
async fn a_socket_that_stops_reading_catches_up_afterwards() {
    let url = serve().await;
    let mut h = Harness::connect(to(url));
    h.live().await;
    h.registry
        .fault("c1", h.session, 0, StreamFault::StopReading { ms: 150 })
        .unwrap();
    let began = std::time::Instant::now();
    h.send("hello").await.unwrap();
    let rows = h.received(1).await;
    assert!(began.elapsed() >= Duration::from_millis(150));
    let kinds: Vec<_> = rows.iter().map(|r| r.kind).collect();
    assert!(kinds.contains(&StreamRowKind::Wait) && kinds.contains(&StreamRowKind::Resume));
    let refused = h
        .registry
        .fault("c1", h.session, 0, StreamFault::IgnorePings);
    assert!(refused.is_err());
}
