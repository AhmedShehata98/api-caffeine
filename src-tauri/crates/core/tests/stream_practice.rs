//! The practice server, through the registry as the app uses it.

use std::sync::Arc;
use std::time::Duration;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::http::NetworkSettings;
use api_caffeine_core::request::{HttpMethod, HttpRequestDraft, RequestAuth, RequestBody};
use api_caffeine_core::secrets::SecretStore;
use api_caffeine_core::stream::model::{
    StreamClosedBy, StreamEvent, StreamKind, StreamProblemReason, StreamStatus, StreamTarget,
    StreamVariables,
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

fn connect(registry: &Registry, id: &str, url: &str) -> UnboundedReceiver<StreamStatus> {
    let (sender, receiver) = unbounded_channel();
    let target = StreamTarget {
        id: id.into(),
        project_id: "p1".into(),
        secret_keys: Vec::new(),
        mapping: Default::default(),
        kind: StreamKind::Sse {
            request: HttpRequestDraft {
                method: HttpMethod::Get,
                url: url.into(),
                params: Vec::new(),
                headers: Vec::new(),
                auth: RequestAuth::None,
                body: RequestBody::default(),
                response_schema_enabled: false,
                response_schema_source: String::new(),
            },
            reconnect: false,
        },
    };
    // A proxy that would fail: practice connections never use it.
    let settings = NetworkSettings {
        proxy_url: Some("http://127.0.0.1:1".into()),
        timeout: Duration::from_secs(5),
        follow_redirects: true,
    };
    registry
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
    receiver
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
    let mut socket = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    let request = format!("GET {path} HTTP/1.1\r\nHost: {host}\r\n\r\n");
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
