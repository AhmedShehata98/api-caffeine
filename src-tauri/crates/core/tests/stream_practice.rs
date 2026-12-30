//! The practice server, through the registry as the app uses it.

use std::sync::Arc;
use std::time::Duration;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::http::NetworkSettings;
use api_caffeine_core::request::{HttpMethod, HttpRequestDraft, RequestAuth, RequestBody};
use api_caffeine_core::secrets::SecretStore;
use api_caffeine_core::stream::model::{
    StreamClosedBy, StreamDirection, StreamEvent, StreamFault, StreamKind, StreamParticipant,
    StreamPayload, StreamPracticeAct, StreamProblemReason, StreamRowKind, StreamStatus,
    StreamTarget, StreamVariables,
};
use api_caffeine_core::stream::practice::Practice;
use api_caffeine_core::stream::registry::Registry;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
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

fn registry() -> Registry {
    let registry = Registry::default();
    registry.set_scope(Some(("u1".into(), "p1".into())));
    registry
}

fn request(url: &str) -> HttpRequestDraft {
    HttpRequestDraft {
        method: HttpMethod::Get,
        url: url.into(),
        params: Vec::new(),
        headers: Vec::new(),
        auth: RequestAuth::None,
        body: RequestBody::default(),
        response_schema_enabled: false,
        response_schema_source: String::new(),
    }
}

fn connect(registry: &Registry, id: &str, url: &str) -> UnboundedReceiver<StreamStatus> {
    let kind = StreamKind::Sse {
        request: request(url),
        reconnect: false,
    };
    open(registry, id, kind).1
}

fn socket(
    registry: &Registry,
    id: &str,
    url: &str,
    on_connect: &[&str],
) -> (u64, UnboundedReceiver<StreamStatus>) {
    let kind = StreamKind::WebSocket {
        request: request(url),
        reconnect: false,
        subprotocols: Vec::new(),
        on_connect: on_connect.iter().map(|text| text_of(text)).collect(),
        ping: None,
        max_message_bytes: None,
        participants: Vec::new(),
        socketio: None,
    };
    open(registry, id, kind)
}

fn text_of(text: &str) -> StreamPayload {
    StreamPayload::Text { text: text.into() }
}

fn open(registry: &Registry, id: &str, kind: StreamKind) -> (u64, UnboundedReceiver<StreamStatus>) {
    let (sender, receiver) = unbounded_channel();
    let target = StreamTarget {
        id: id.into(),
        project_id: "p1".into(),
        secret_keys: Vec::new(),
        mapping: Default::default(),
        kind,
    };
    // A proxy that would fail: practice connections never use it.
    let settings = NetworkSettings {
        proxy_url: Some("http://127.0.0.1:1".into()),
        timeout: Duration::from_secs(5),
        follow_redirects: true,
    };
    let session = registry
        .connect(
            &NoSecrets,
            target,
            &StreamVariables::default(),
            settings,
            Arc::new(move |event| {
                if let StreamEvent::Status { status, .. } = event {
                    let _ = sender.send(status);
                }
            }),
        )
        .unwrap();
    (session, receiver)
}

/// Waits for a received message that holds `part`.
async fn received(registry: &Registry, id: &str, session: u64, part: &str) {
    for _ in 0..200 {
        let rows = registry.rows(id, session, 0, 1_000).unwrap().rows;
        if rows
            .iter()
            .any(|r| r.direction == StreamDirection::Received && r.extract.contains(part))
        {
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("{id} never received {part}");
}

async fn next(receiver: &mut UnboundedReceiver<StreamStatus>) -> StreamStatus {
    tokio::time::timeout(Duration::from_secs(20), receiver.recv())
        .await
        .expect("no status in time")
        .expect("the session is gone")
}

/// The URL the session reached.
async fn live(receiver: &mut UnboundedReceiver<StreamStatus>) -> url::Url {
    loop {
        match next(receiver).await {
            StreamStatus::Connecting => {}
            StreamStatus::Live { handshake, .. } => {
                return url::Url::parse(&handshake.url).unwrap();
            }
            other => panic!("not live: {other:?}"),
        }
    }
}

async fn status_line(port: u16, path: &str, host: &str) -> String {
    head_line(port, path, host, "").await
}

async fn head_line(port: u16, path: &str, host: &str, headers: &str) -> String {
    let mut socket = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    let request = format!("GET {path} HTTP/1.1\r\nHost: {host}\r\n{headers}\r\n");
    socket.write_all(request.as_bytes()).await.unwrap();
    let mut reply = [0u8; 15];
    socket.read_exact(&mut reply).await.unwrap();
    String::from_utf8_lossy(&reply).into_owned()
}

#[tokio::test(flavor = "multi_thread")]
async fn the_answer_streams_to_its_end_marker() {
    let registry = registry();
    let mut events = connect(&registry, "c1", "practice:ai");
    live(&mut events).await;
    assert_eq!(
        next(&mut events).await,
        StreamStatus::Closed {
            by: StreamClosedBy::Server,
            code: None,
            reason: String::new()
        }
    );
    let rows = registry.rows("c1", 1, 0, 1_000).unwrap().rows;
    assert_eq!(rows.last().unwrap().extract, "[DONE]");
    assert!(rows.iter().any(|r| r.extract.contains("reasoning_content")));
    assert!(rows.iter().any(|r| r.extract.contains("\"usage\"")));
}

#[tokio::test(flavor = "multi_thread")]
async fn connections_share_one_server_that_stops_with_the_last() {
    let registry = registry();
    let mut first = connect(&registry, "c1", "practice:notifications");
    let mut second = connect(&registry, "c2", "practice:values");
    let port = live(&mut first).await.port().unwrap();
    assert_eq!(live(&mut second).await.port(), Some(port));

    registry.disconnect("c1");
    registry.disconnect("c2");
    while !matches!(next(&mut first).await, StreamStatus::Closed { .. }) {}
    while !matches!(next(&mut second).await, StreamStatus::Closed { .. }) {}
    for _ in 0..100 {
        if TcpStream::connect(("127.0.0.1", port)).await.is_err() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("the practice server still listens");
}

#[tokio::test(flavor = "multi_thread")]
async fn only_its_own_address_and_token_are_answered() {
    let server = Practice::start().unwrap();
    let url = url::Url::parse(&server.url("values").unwrap()).unwrap();
    let port = url.port().unwrap();
    let host = format!("127.0.0.1:{port}");
    let ok = "HTTP/1.1 200 OK";
    let missing = "HTTP/1.1 404 No";
    assert_eq!(status_line(port, url.path(), &host).await, ok);
    assert_eq!(status_line(port, "/wrong/values", &host).await, missing);
    let elsewhere = format!("evil.example:{port}");
    assert_eq!(status_line(port, url.path(), &elsewhere).await, missing);
    assert_eq!(server.url("unknown"), None);
}

#[tokio::test(flavor = "multi_thread")]
async fn an_unknown_example_fails_without_sending() {
    let registry = registry();
    let mut events = connect(&registry, "c1", "practice:nothing");
    assert_eq!(next(&mut events).await, StreamStatus::Connecting);
    let StreamStatus::Failed { problem } = next(&mut events).await else {
        panic!("expected a failure");
    };
    assert_eq!(problem.reason, StreamProblemReason::InvalidAddress);
}

async fn say(registry: &Registry, session: u64, text: &str) {
    registry
        .send("c1", session, 0, text_of(text), &StreamVariables::default())
        .await
        .unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn the_room_passes_messages_on_and_answers_one_who_is_alone() {
    let registry = registry();
    let (first, mut events) = socket(&registry, "c1", "practice:chat", &[]);
    live(&mut events).await;
    received(&registry, "c1", first, "Welcome").await;

    say(
        &registry,
        first,
        r#"{"type":"message","id":"a1","text":"Alone"}"#,
    )
    .await;
    received(&registry, "c1", first, "\"clientId\":\"a1\"").await;
    received(&registry, "c1", first, "\"typing\"").await;
    received(&registry, "c1", first, "One flat white").await;

    let (second, mut events) = socket(&registry, "c2", "practice:chat", &[]);
    live(&mut events).await;
    received(&registry, "c2", second, "Welcome").await;
    say(&registry, first, "Plain words").await;
    received(&registry, "c2", second, "Plain words").await;
}

#[tokio::test(flavor = "multi_thread")]
async fn prices_start_after_a_subscribe_message() {
    let registry = registry();
    let (session, mut events) = socket(
        &registry,
        "c1",
        "practice:prices",
        &[r#"{"type":"subscribe"}"#],
    );
    live(&mut events).await;
    received(&registry, "c1", session, "\"coffee\"").await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_socket_needs_the_token_and_a_socket_example() {
    let server = Practice::start().unwrap();
    let chat = url::Url::parse(&server.url("chat").unwrap()).unwrap();
    let values = url::Url::parse(&server.url("values").unwrap()).unwrap();
    let port = chat.port().unwrap();
    let host = format!("127.0.0.1:{port}");
    let upgrade = "Upgrade: websocket\r\nConnection: Upgrade\r\n\
        Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n";
    let switched = "HTTP/1.1 101 Sw";
    let missing = "HTTP/1.1 404 No";
    assert_eq!(head_line(port, chat.path(), &host, upgrade).await, switched);
    for path in [values.path(), "/wrong/chat"] {
        assert_eq!(head_line(port, path, &host, upgrade).await, missing);
    }
    assert_eq!(status_line(port, chat.path(), &host).await, missing);
}

#[tokio::test(flavor = "multi_thread")]
async fn each_participant_is_named_in_the_room() {
    let registry = registry();
    let kind = StreamKind::WebSocket {
        request: request("practice:chat"),
        reconnect: false,
        subprotocols: Vec::new(),
        on_connect: Vec::new(),
        ping: None,
        max_message_bytes: None,
        participants: ["Ali", "Sara K"]
            .map(|name| StreamParticipant {
                name: name.into(),
                ..StreamParticipant::default()
            })
            .into(),
        socketio: None,
    };
    let (session, mut events) = open(&registry, "c1", kind);
    let mut lives = 0;
    while lives < 2 {
        if matches!(next(&mut events).await, StreamStatus::Live { .. }) {
            lives += 1;
        }
    }
    registry
        .send(
            "c1",
            session,
            1,
            text_of("Hello"),
            &StreamVariables::default(),
        )
        .await
        .unwrap();
    received(&registry, "c1", session, "\"from\":\"Sara K\"").await;
}

/// The IDs received so far, once there are at least `count`.
async fn ids(registry: &Registry, id: &str, count: usize) -> Vec<String> {
    for _ in 0..200 {
        let rows = registry.rows(id, 1, 0, 1_000).unwrap().rows;
        let ids: Vec<String> = rows
            .iter()
            .filter(|r| r.kind == StreamRowKind::Message)
            .filter_map(|r| r.event_id.clone())
            .collect();
        if ids.len() >= count {
            return ids;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("{id} never received {count} events");
}

fn ask(registry: &Registry, act: StreamPracticeAct) {
    registry
        .fault("c1", 1, 0, StreamFault::Practice { act })
        .unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_dropped_stream_resumes_after_its_last_id_even_without_reconnect() {
    let registry = registry();
    let mut events = connect(&registry, "c1", "practice:notifications");
    live(&mut events).await;
    ids(&registry, "c1", 1).await;
    registry.drop_socket("c1", 1, 0).unwrap();
    assert!(matches!(
        next(&mut events).await,
        StreamStatus::Reconnecting { .. }
    ));
    live(&mut events).await;
    let got = ids(&registry, "c1", 2).await;
    assert_eq!(&got[..2], ["1", "2"]);
    let rows = registry.rows("c1", 1, 0, 1_000).unwrap().rows;
    let resumed = rows.iter().find(|r| r.kind == StreamRowKind::Resume);
    assert_eq!(resumed.unwrap().event_id.as_deref(), Some("1"));
    registry.disconnect("c1");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_practice_server_misbehaves_when_asked() {
    let registry = registry();
    let mut events = connect(&registry, "c1", "practice:notifications");
    live(&mut events).await;
    ids(&registry, "c1", 1).await;
    ask(&registry, StreamPracticeAct::SkipId);
    assert_eq!(ids(&registry, "c1", 2).await, ["1", "3"]);

    ask(&registry, StreamPracticeAct::Refuse);
    registry.drop_socket("c1", 1, 0).unwrap();
    loop {
        match next(&mut events).await {
            StreamStatus::Reconnecting { .. } => {}
            StreamStatus::Failed { problem } => {
                assert_eq!(problem.reply.unwrap().status, 503);
                break;
            }
            other => panic!("not refused: {other:?}"),
        }
    }

    let mut events = connect(&registry, "c2", "practice:values");
    live(&mut events).await;
    registry
        .fault(
            "c2",
            2,
            0,
            StreamFault::Practice {
                act: StreamPracticeAct::CloseEarly,
            },
        )
        .unwrap();
    assert!(matches!(
        next(&mut events).await,
        StreamStatus::Closed {
            by: StreamClosedBy::Server,
            ..
        }
    ));
}
