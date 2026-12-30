//! Socket.IO sessions against a real server, run with Node.

use std::collections::HashMap;
use std::io::{BufRead as _, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::Duration;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::http::NetworkSettings;
use api_caffeine_core::request::{
    HttpMethod, HttpRequestDraft, KeyValue, RequestAuth, RequestBody,
};
use api_caffeine_core::secrets::SecretStore;
use api_caffeine_core::stream::model::{
    SocketIoTransport, StreamClosedBy, StreamDirection, StreamEvent, StreamFault, StreamKind,
    StreamParticipant, StreamPayload, StreamProblemReason as Reason, StreamRow, StreamRowKind,
    StreamSocketIo, StreamStatus, StreamTarget, StreamVariables,
};
use api_caffeine_core::stream::registry::{Registry, Timing};
use tokio::sync::mpsc::{UnboundedReceiver, unbounded_channel};

struct Peer {
    child: Child,
    url: String,
}

impl Drop for Peer {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Peer {
    fn start() -> Peer {
        let script =
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/socketio_peer.mjs");
        let mut child = Command::new("node")
            .arg(script)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .expect("node");
        let mut port = String::new();
        BufReader::new(child.stdout.take().unwrap())
            .read_line(&mut port)
            .unwrap();
        assert!(!port.is_empty(), "the peer needs `npm ci` to have run");
        Peer {
            child,
            url: format!("http://127.0.0.1:{}", port.trim()),
        }
    }
}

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

fn options(transport: SocketIoTransport) -> StreamSocketIo {
    StreamSocketIo {
        transport,
        ..StreamSocketIo::default()
    }
}

struct Harness {
    registry: Registry,
    session: u64,
    events: UnboundedReceiver<StreamEvent>,
}

impl Harness {
    fn connect(url: &str, socketio: StreamSocketIo) -> Harness {
        Harness::with(url, socketio, false)
    }

    /// Two users, so that one can leave and come back while the session stays.
    fn pair(url: &str, socketio: StreamSocketIo) -> Harness {
        let people = ["Ali", "Sara"].map(|name| StreamParticipant {
            name: name.into(),
            variables: HashMap::new(),
            secret_names: Vec::new(),
        });
        Harness::start(url, socketio, false, people.into())
    }

    fn with(url: &str, socketio: StreamSocketIo, reconnect: bool) -> Harness {
        Harness::start(url, socketio, reconnect, Vec::new())
    }

    fn start(
        url: &str,
        socketio: StreamSocketIo,
        reconnect: bool,
        participants: Vec<StreamParticipant>,
    ) -> Harness {
        let registry = Registry::with_timing(Timing {
            retry_default: Duration::from_millis(40),
            retry_floor: Duration::from_millis(10),
            retry_cap: Duration::from_millis(80),
            close_wait: Duration::from_millis(200),
            tick: Duration::from_millis(5),
        });
        registry.set_scope(Some(("u1".into(), "p1".into())));
        let request = request(url);
        let variables = StreamVariables {
            values: HashMap::from([("token".into(), "let-me-in".into())]),
            secret_names: vec!["token".into()],
            ..StreamVariables::default()
        };
        let (sender, events) = unbounded_channel();
        let session = registry
            .connect(
                &Store,
                StreamTarget {
                    id: "c1".into(),
                    project_id: "p1".into(),
                    secret_keys: Vec::new(),
                    kind: StreamKind::WebSocket {
                        request,
                        reconnect,
                        subprotocols: Vec::new(),
                        on_connect: Vec::new(),
                        ping: None,
                        max_message_bytes: None,
                        participants,
                        socketio: Some(socketio),
                    },
                    mapping: Default::default(),
                },
                &variables,
                NetworkSettings {
                    timeout: Duration::from_secs(5),
                    follow_redirects: false,
                    proxy_url: None,
                },
                Arc::new(move |event| {
                    let _ = sender.send(event);
                }),
            )
            .unwrap();
        Harness {
            registry,
            session,
            events,
        }
    }

    async fn status(&mut self) -> StreamStatus {
        loop {
            let event = tokio::time::timeout(Duration::from_secs(8), self.events.recv())
                .await
                .expect("no status")
                .unwrap();
            if let StreamEvent::Status { status, .. } = event {
                return status;
            }
        }
    }

    async fn live(&mut self) {
        loop {
            match self.status().await {
                StreamStatus::Connecting => {}
                StreamStatus::Live { .. } => return,
                other => panic!("expected live, got {other:?}"),
            }
        }
    }

    fn rows(&self) -> Vec<StreamRow> {
        self.registry
            .rows("c1", self.session, 0, 1000)
            .unwrap()
            .rows
    }

    async fn row(&self, wanted: impl Fn(&StreamRow) -> bool) -> StreamRow {
        for _ in 0..600 {
            if let Some(row) = self.rows().into_iter().find(&wanted) {
                return row;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("no such row among {:#?}", self.rows());
    }

    async fn event(&self, name: &str) -> StreamRow {
        self.row(|r| r.direction == StreamDirection::Received && r.event.as_deref() == Some(name))
            .await
    }

    fn raw(&self, row: &StreamRow) -> String {
        self.registry
            .message("c1", self.session, row.sequence, "raw")
            .unwrap()
    }

    async fn emit(&self, name: &str, args: &[&str], ack: bool) -> Result<(), Failure> {
        let payload = StreamPayload::Event {
            name: name.into(),
            args: args.iter().map(|a| (*a).to_owned()).collect(),
            ack,
        };
        self.registry
            .send("c1", self.session, 0, payload, &StreamVariables::default())
            .await
    }
}

fn request(url: &str) -> HttpRequestDraft {
    HttpRequestDraft {
        method: HttpMethod::Get,
        url: url.into(),
        params: Vec::new(),
        headers: vec![KeyValue {
            key: "x-trace".into(),
            value: "abc".into(),
            enabled: true,
        }],
        auth: RequestAuth::None,
        body: RequestBody::default(),
        response_schema_enabled: false,
        response_schema_source: String::new(),
    }
}

fn plain(url: &str) -> StreamTarget {
    StreamTarget {
        id: "c1".into(),
        project_id: "p1".into(),
        secret_keys: Vec::new(),
        kind: StreamKind::WebSocket {
            request: request(url),
            reconnect: false,
            subprotocols: Vec::new(),
            on_connect: Vec::new(),
            ping: None,
            max_message_bytes: None,
            participants: Vec::new(),
            socketio: None,
        },
        mapping: Default::default(),
    }
}

fn joined(namespace: &str, transport: SocketIoTransport) -> StreamSocketIo {
    StreamSocketIo {
        namespace: namespace.into(),
        auth: r#"{"token":"{{token}}"}"#.into(),
        ..options(transport)
    }
}

#[tokio::test]
async fn each_transport_joins_and_passes_events_both_ways() {
    let peer = Peer::start();
    for (transport, on, steps) in [
        (SocketIoTransport::Upgrade, "websocket", 3),
        (SocketIoTransport::Websocket, "websocket", 2),
        (SocketIoTransport::Polling, "polling", 2),
    ] {
        let mut h = Harness::connect(&peer.url, joined("support", transport));
        h.live().await;
        let welcome = h.event("welcome").await;
        assert!(h.raw(&welcome).starts_with("42/support,[\"welcome\""));
        assert!(
            welcome.extract.contains("nobody listed this"),
            "{welcome:?}"
        );
        let opened = h
            .rows()
            .iter()
            .filter(|r| r.kind == StreamRowKind::Open)
            .count();
        assert_eq!(opened, steps, "{transport:?}");
        h.emit("transport", &[], false).await.unwrap();
        let said = h.event("transport").await;
        assert_eq!(said.extract, format!("\"{on}\""), "{transport:?}");
        h.registry.disconnect("c1");
        let end = h.status().await;
        assert!(
            matches!(
                end,
                StreamStatus::Closed {
                    by: StreamClosedBy::User,
                    ..
                }
            ),
            "{end:?}"
        );
    }
}

#[tokio::test]
async fn binary_arguments_are_sent_and_read_as_base64() {
    let peer = Peer::start();
    for transport in [SocketIoTransport::Websocket, SocketIoTransport::Polling] {
        let mut h = Harness::connect(&peer.url, joined("support", transport));
        h.live().await;
        h.emit("upload", &[r#"{"$binary":"AAH/"}"#], false)
            .await
            .unwrap();
        let back = h.event("uploaded").await;
        assert_eq!(
            back.extract, r#"{"size":3,"body":{"$binary":"AAH/"}}"#,
            "{transport:?}"
        );
        let bad = h.emit("upload", &[r#"{"$binary":"?"}"#], false).await;
        assert!(bad.is_err());
        h.registry.disconnect("c1");
    }
}

#[tokio::test]
async fn an_acknowledgement_or_its_absence_is_recorded() {
    let peer = Peer::start();
    let mut socketio = joined("/support", SocketIoTransport::Upgrade);
    socketio.ack_timeout_ms = 200;
    let mut h = Harness::connect(&peer.url, socketio);
    h.live().await;
    h.emit("message", &["{\"a\":1}", "2"], true).await.unwrap();
    let ack = h.row(|r| r.kind == StreamRowKind::Ack).await;
    assert_eq!(ack.event.as_deref(), Some("message"));
    assert!(ack.extract.starts_with("Acknowledged after "), "{ack:?}");
    assert_eq!(h.raw(&ack), r#"43/support,0["got",{"a":1},2]"#);
    let sent = h
        .row(|r| r.direction == StreamDirection::Sent && r.event.is_some())
        .await;
    assert_eq!(sent.event_id, ack.event_id);

    h.emit("silence", &[], true).await.unwrap();
    let none = h.row(|r| r.kind == StreamRowKind::NoAck).await;
    assert_eq!(none.event.as_deref(), Some("silence"));

    // The server asks for one: the row carries the number.
    h.emit("ask", &[], false).await.unwrap();
    assert!(h.event("question").await.event_id.is_some());

    h.emit("bytes", &[], false).await.unwrap();
    let bytes = h.event("file").await;
    assert_eq!(bytes.extract, r#"{"$binary":"AP8H"}"#);

    let wrong = h.emit("message", &["not json"], false).await;
    assert!(matches!(wrong, Err(Failure::Validation(_))));
}

#[tokio::test]
async fn secrets_are_sent_but_not_shown() {
    let peer = Peer::start();
    let mut h = Harness::connect(&peer.url, joined("/support", SocketIoTransport::Upgrade));
    h.live().await;
    h.emit("who", &[], false).await.unwrap();
    let you = h.event("you").await;
    // The header arrived, and the token was accepted without being shown.
    assert!(you.extract.contains("abc"), "{you:?}");
    assert!(!h.raw(&you).contains("let-me-in"), "{}", h.raw(&you));
}

#[tokio::test]
async fn a_refused_namespace_says_why_and_is_not_retried() {
    let peer = Peer::start();
    let mut socketio = options(SocketIoTransport::Upgrade);
    socketio.namespace = "/support".into();
    socketio.auth = r#"{"token":"wrong"}"#.into();
    let mut h = Harness::with(&peer.url, socketio, true);
    assert_eq!(h.status().await, StreamStatus::Connecting);
    let StreamStatus::Failed { problem } = h.status().await else {
        panic!("expected a failure");
    };
    assert_eq!(problem.reason, Reason::NamespaceRefused);
    assert!(problem.message.contains("bad token"), "{problem:?}");
    assert!(
        problem.message.contains("The connection worked"),
        "{problem:?}"
    );
}

#[tokio::test]
async fn a_server_that_sends_us_away_ends_it_and_a_cut_reconnects() {
    let peer = Peer::start();
    let mut h = Harness::with(&peer.url, options(SocketIoTransport::Websocket), true);
    h.live().await;
    h.emit("cut", &[], false).await.unwrap();
    loop {
        if matches!(h.status().await, StreamStatus::Reconnecting { .. }) {
            break;
        }
    }
    h.live().await;
    assert!(h.rows().iter().any(|r| r.kind == StreamRowKind::Resume));

    // Pings are answered, or the server would have closed it by now.
    tokio::time::sleep(Duration::from_millis(1500)).await;
    h.emit("kick", &[], false).await.unwrap();
    let end = h.status().await;
    assert!(
        matches!(
            end,
            StreamStatus::Closed {
                by: StreamClosedBy::Server,
                ..
            }
        ),
        "{end:?}"
    );
}

#[tokio::test]
async fn what_is_not_a_socket_io_server_is_said() {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    tokio::spawn(async move {
        use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
        // A version 2 server frames its first poll by length.
        let bodies = ["97:0{\"sid\":\"a\"}2:40", "<html>"];
        for body in bodies {
            let (mut tcp, _) = listener.accept().await.unwrap();
            let mut request = [0u8; 2048];
            let _ = tcp.read(&mut request).await;
            let reply = format!(
                "HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            );
            let _ = tcp.write_all(reply.as_bytes()).await;
        }
    });
    for reason in [Reason::UnsupportedVersion, Reason::Protocol] {
        let mut h = Harness::connect(&url, options(SocketIoTransport::Polling));
        h.status().await;
        let StreamStatus::Failed { problem } = h.status().await else {
            panic!("expected a failure");
        };
        assert_eq!(problem.reason, reason);
    }
}

/// Types of the notes that say what happened to the session.
fn resumed(h: &Harness) -> Vec<String> {
    h.rows()
        .into_iter()
        .filter(|r| r.kind == StreamRowKind::Resume)
        .map(|r| r.extract)
        .collect()
}

#[tokio::test]
async fn a_dropped_session_is_recovered_with_what_was_missed() {
    let peer = Peer::start();
    for (namespace, expected) in [
        ("/", "Recovered the session, 1 missed event"),
        ("/forgetful", "A new session began"),
    ] {
        let mut socketio = options(SocketIoTransport::Websocket);
        socketio.namespace = namespace.into();
        let mut h = Harness::pair(&peer.url, socketio);
        h.live().await;
        // The recovery mark of this event is where Sara's next session starts from.
        h.row(|r| r.participant == 1 && r.event.as_deref() == Some("welcome"))
            .await;
        let later = StreamPayload::Event {
            name: "later".into(),
            args: vec![r#"{"text":"missed you"}"#.into()],
            ack: false,
        };
        h.registry
            .send("c1", h.session, 1, later, &StreamVariables::default())
            .await
            .unwrap();
        h.registry.drop_socket("c1", h.session, 1).unwrap();
        tokio::time::sleep(Duration::from_millis(700)).await;
        h.registry.join("c1", h.session, 1).unwrap();
        h.row(|r| r.kind == StreamRowKind::Resume).await;
        assert_eq!(resumed(&h), [expected], "{namespace}");
        if namespace == "/" {
            let missed = h.event("later").await;
            // Without the mark, which the packet still holds.
            assert_eq!(missed.extract, r#"{"text":"missed you"}"#);
            assert!(h.raw(&missed).len() > missed.extract.len());
        }
    }
}

#[tokio::test]
async fn a_plain_websocket_to_a_socket_io_server_says_so() {
    let peer = Peer::start();
    for url in [peer.url.clone(), format!("{}/socket.io/", peer.url)] {
        let registry = Registry::default();
        registry.set_scope(Some(("u1".into(), "p1".into())));
        let (sender, mut events) = unbounded_channel();
        registry
            .connect(
                &Store,
                plain(&url),
                &StreamVariables::default(),
                NetworkSettings {
                    timeout: Duration::from_secs(5),
                    follow_redirects: false,
                    proxy_url: None,
                },
                Arc::new(move |event| {
                    let _ = sender.send(event);
                }),
            )
            .unwrap();
        let problem = loop {
            let event = tokio::time::timeout(Duration::from_secs(8), events.recv())
                .await
                .expect("no status")
                .unwrap();
            if let StreamEvent::Status {
                status: StreamStatus::Failed { problem },
                ..
            } = event
            {
                break problem;
            }
        };
        assert_eq!(problem.reason, Reason::SocketIoServer, "{url}: {problem:?}");
    }
}

#[tokio::test]
async fn a_server_gives_up_on_a_client_that_ignores_its_pings() {
    let peer = Peer::start();
    let mut h = Harness::connect(&peer.url, options(SocketIoTransport::Websocket));
    h.live().await;
    h.registry
        .fault("c1", h.session, 0, StreamFault::IgnorePings)
        .unwrap();
    assert!(!matches!(h.status().await, StreamStatus::Live { .. }));
}
