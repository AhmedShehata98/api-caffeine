//! SSE sessions against a small server on a local port.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::http::NetworkSettings;
use api_caffeine_core::request::{
    HttpMethod, HttpRequestDraft, KeyValue, RequestAuth, RequestBody,
};
use api_caffeine_core::secrets::SecretStore;
use api_caffeine_core::stream::model::{
    StreamClosedBy, StreamEvent, StreamKind, StreamProblem, StreamProblemReason as Reason,
    StreamRow, StreamRowKind, StreamStatus, StreamTarget, StreamVariables,
};
use api_caffeine_core::stream::registry::{Registry, Timing};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc::{UnboundedReceiver, unbounded_channel};

const STREAM_HEAD: &str =
    "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n";

/// The request heads the server received, in order.
type Seen = Arc<Mutex<Vec<String>>>;

async fn read_head(socket: &mut TcpStream) -> Option<String> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 4096];
    while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
        let n = socket.read(&mut chunk).await.ok().filter(|n| *n > 0)?;
        buf.extend_from_slice(&chunk[..n]);
    }
    Some(String::from_utf8_lossy(&buf).into_owned())
}

async fn send(socket: &mut TcpStream, text: impl AsRef<[u8]>) {
    let _ = socket.write_all(text.as_ref()).await;
    let _ = socket.flush().await;
}

async fn pause(ms: u64) {
    tokio::time::sleep(Duration::from_millis(ms)).await;
}

async fn answer(mut socket: TcpStream, seen: Seen) {
    let Some(head) = read_head(&mut socket).await else {
        return;
    };
    let path = head.split_whitespace().nth(1).unwrap_or("/").to_owned();
    let count = {
        let mut seen = seen.lock().unwrap();
        seen.push(head.clone());
        seen.iter()
            .filter(|h| h.split_whitespace().nth(1) == Some(path.as_str()))
            .count()
    };
    let socket = &mut socket;
    let path = path.split('?').next().unwrap_or("/");
    match path {
        "/events" => {
            send(socket, STREAM_HEAD).await;
            send(
                socket,
                ": hello\r\nid: 1\r\nevent: note\r\ndata: one\r\ndata: two\r\n\r\n",
            )
            .await;
            send(socket, "data: spl").await;
            pause(20).await;
            send(socket, "it\n\n").await;
            send(socket, b"data: a\xffb\n\n").await;
        }
        "/lines" => {
            send(
                socket,
                "HTTP/1.1 200 OK\r\ncontent-type: application/x-ndjson\r\nconnection: close\r\n\r\n",
            )
            .await;
            send(socket, "{\"response\":\"Hel\"}\n{\"resp").await;
            pause(20).await;
            send(socket, "onse\":\"lo\"}\n\n{\"done\":true}").await;
        }
        "/huge" => {
            send(socket, STREAM_HEAD).await;
            send(socket, "data: ").await;
            send(socket, vec![b'x'; 17 * 1024 * 1024]).await;
        }
        "/quiet" => {
            send(socket, STREAM_HEAD).await;
            send(socket, "data: first\n\n").await;
            pause(700).await;
            send(socket, "data: second\n\n").await;
        }
        "/forever" => {
            send(socket, STREAM_HEAD).await;
            send(socket, "data: hi\n\n").await;
            // Until the client goes away.
            let _ = socket.read(&mut [0u8; 16]).await;
        }
        "/hang" => {
            let _ = socket.read(&mut [0u8; 16]).await;
        }
        "/resume" => match count {
            1 => {
                send(socket, STREAM_HEAD).await;
                send(socket, "id: 5\nretry: 30\ndata: a\n\n").await;
            }
            // Dropped without a reply: tried again.
            2 => {}
            3 => {
                send(socket, STREAM_HEAD).await;
                send(socket, "data: b\n\n").await;
            }
            _ => {
                send(
                    socket,
                    "HTTP/1.1 204 No Content\r\nconnection: close\r\n\r\n",
                )
                .await
            }
        },
        "/then-500" => match count {
            1 => {
                send(socket, STREAM_HEAD).await;
                send(socket, "retry: 10\ndata: a\n\n").await;
            }
            _ => {
                send(
                    socket,
                    "HTTP/1.1 500 Oops\r\ncontent-length: 4\r\nconnection: close\r\n\r\nboom",
                )
                .await;
            }
        },
        "/stop" => {
            send(
                socket,
                "HTTP/1.1 204 No Content\r\nconnection: close\r\n\r\n",
            )
            .await
        }
        "/html" => {
            send(socket, "HTTP/1.1 200 OK\r\ncontent-type: text/html\r\ncontent-length: 7\r\nconnection: close\r\n\r\n<p>x</p").await;
        }
        "/zipped" => {
            send(socket, "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ncontent-encoding: gzip\r\nconnection: close\r\n\r\nxx").await;
        }
        "/redirect" => {
            send(socket, "HTTP/1.1 302 Found\r\nlocation: /events\r\ncontent-length: 0\r\nconnection: close\r\n\r\n").await;
        }
        // Sends back everything it was told, in every place it can.
        "/echo" => {
            let given = head.replace('\r', "").replace('\n', " ");
            send(socket, "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nset-cookie: s=cookie-value\r\nconnection: close\r\n\r\n").await;
            send(
                socket,
                format!(": {given}\nid: {given}\nevent: {given}\ndata: {given}\n\n"),
            )
            .await;
        }
        "/denied" => {
            let body = head.replace('\r', "");
            let length = body.len();
            send(socket, format!("HTTP/1.1 401 Unauthorized\r\ncontent-type: text/plain\r\ncontent-length: {length}\r\nconnection: close\r\n\r\n{body}")).await;
        }
        _ => {
            send(
                socket,
                "HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n",
            )
            .await
        }
    }
    let _ = socket.shutdown().await;
}

async fn serve() -> (String, Seen) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let seen = Seen::default();
    let shared = seen.clone();
    tokio::spawn(async move {
        while let Ok((socket, _)) = listener.accept().await {
            tokio::spawn(answer(socket, shared.clone()));
        }
    });
    (base, seen)
}

#[derive(Default)]
struct Store(Mutex<HashMap<String, String>>);

impl SecretStore for Store {
    fn get(&self, key: &str) -> Result<Option<String>, Failure> {
        Ok(self.0.lock().unwrap().get(key).cloned())
    }
    fn set(&self, key: &str, value: &str) -> Result<(), Failure> {
        self.0.lock().unwrap().insert(key.into(), value.into());
        Ok(())
    }
    fn remove(&self, key: &str) -> Result<(), Failure> {
        self.0.lock().unwrap().remove(key);
        Ok(())
    }
}

struct Setup {
    url: String,
    reconnect: bool,
    auth: RequestAuth,
    headers: Vec<(&'static str, &'static str)>,
    secret_keys: Vec<&'static str>,
    variables: StreamVariables,
    proxy: Option<&'static str>,
}

fn to(url: String) -> Setup {
    Setup {
        url,
        reconnect: false,
        auth: RequestAuth::None,
        headers: Vec::new(),
        secret_keys: Vec::new(),
        variables: StreamVariables::default(),
        proxy: None,
    }
}

struct Harness {
    registry: Registry,
    store: Store,
}

struct Running {
    id: String,
    session: u64,
    events: UnboundedReceiver<StreamEvent>,
}

impl Running {
    /// The next state, skipping ticks.
    async fn status(&mut self) -> StreamStatus {
        loop {
            let event = tokio::time::timeout(Duration::from_secs(10), self.events.recv())
                .await
                .expect("no event in time")
                .expect("events ended");
            if let StreamEvent::Status {
                session, status, ..
            } = event
            {
                assert_eq!(session, self.session);
                return status;
            }
        }
    }

    async fn live(&mut self) {
        assert_eq!(self.status().await, StreamStatus::Connecting);
        let status = self.status().await;
        assert!(matches!(status, StreamStatus::Live { .. }), "{status:?}");
    }

    async fn failed(&mut self) -> StreamProblem {
        assert_eq!(self.status().await, StreamStatus::Connecting);
        match self.status().await {
            StreamStatus::Failed { problem } => problem,
            other => panic!("expected a failure, got {other:?}"),
        }
    }
}

impl Harness {
    fn new() -> Harness {
        let registry = Registry::with_timing(Timing {
            retry_default: Duration::from_millis(40),
            retry_floor: Duration::from_millis(10),
            tick: Duration::from_millis(5),
            ..Timing::default()
        });
        registry.set_scope(Some(("u1".into(), "p1".into())));
        Harness {
            registry,
            store: Store::default(),
        }
    }

    fn try_connect(&self, id: &str, setup: Setup) -> Result<Running, Failure> {
        let (send, events) = unbounded_channel();
        let row = |(key, value): &(&str, &str)| KeyValue {
            key: (*key).into(),
            value: (*value).into(),
            enabled: true,
        };
        let target = StreamTarget {
            id: id.into(),
            project_id: "p1".into(),
            secret_keys: setup.secret_keys.iter().map(|k| (*k).to_owned()).collect(),
            mapping: Default::default(),
            kind: StreamKind::Sse {
                reconnect: setup.reconnect,
                request: HttpRequestDraft {
                    method: HttpMethod::Get,
                    url: setup.url,
                    params: Vec::new(),
                    headers: setup.headers.iter().map(row).collect(),
                    auth: setup.auth,
                    body: RequestBody::default(),
                    response_schema_enabled: false,
                    response_schema_source: String::new(),
                },
            },
        };
        let settings = NetworkSettings {
            timeout: Duration::from_millis(200),
            follow_redirects: true,
            proxy_url: setup.proxy.map(str::to_owned),
        };
        let session = self.registry.connect(
            &self.store,
            target,
            &setup.variables,
            settings,
            Arc::new(move |event| {
                let _ = send.send(event);
            }),
        )?;
        Ok(Running {
            id: id.into(),
            session,
            events,
        })
    }

    fn connect(&self, setup: Setup) -> Running {
        self.try_connect("c1", setup).unwrap()
    }

    fn rows(&self, running: &Running) -> Vec<StreamRow> {
        self.registry
            .rows(&running.id, running.session, 0, 100)
            .unwrap()
            .rows
    }

    fn extracts(&self, running: &Running) -> Vec<String> {
        self.rows(running).into_iter().map(|r| r.extract).collect()
    }
}

fn closed(by: StreamClosedBy) -> StreamStatus {
    StreamStatus::Closed {
        by,
        code: None,
        reason: String::new(),
    }
}

#[tokio::test]
async fn events_are_read_as_they_came() {
    let (base, seen) = serve().await;
    let h = Harness::new();
    let mut run = h.connect(to(format!("{base}/events")));
    run.live().await;
    assert_eq!(run.status().await, closed(StreamClosedBy::Server));

    assert_eq!(
        h.extracts(&run),
        ["hello", "one two", "split", "a\u{fffd}b"]
    );
    let rows = h.rows(&run);
    assert_eq!(rows[0].kind, StreamRowKind::Comment);
    assert_eq!(rows[1].event.as_deref(), Some("note"));
    assert_eq!(rows[1].event_id.as_deref(), Some("1"));
    assert_eq!(rows[2].event.as_deref(), Some("message"));
    let raw = h.registry.message("c1", run.session, 2, "raw").unwrap();
    assert_eq!(raw, ": hello\nid: 1\nevent: note\ndata: one\ndata: two");
    assert_eq!(h.registry.search("c1", run.session, "TWO").unwrap(), [2]);

    let head = seen.lock().unwrap()[0].to_lowercase();
    assert!(head.contains("accept: text/event-stream"), "{head}");
    assert!(head.contains("accept-encoding: identity"), "{head}");
}

#[tokio::test]
async fn silence_longer_than_the_timeout_does_not_end_the_stream() {
    let (base, _) = serve().await;
    let h = Harness::new();
    let mut run = h.connect(to(format!("{base}/quiet")));
    run.live().await;
    assert_eq!(run.status().await, closed(StreamClosedBy::Server));
    assert_eq!(h.extracts(&run), ["first", "second"]);
}

#[tokio::test]
async fn a_message_over_the_limit_closes_the_connection() {
    let (base, _) = serve().await;
    let h = Harness::new();
    let mut setup = to(format!("{base}/huge"));
    setup.reconnect = true;
    let mut run = h.connect(setup);
    run.live().await;
    let status = run.status().await;
    assert!(
        matches!(&status, StreamStatus::Lost { problem } if problem.reason == Reason::MessageTooLarge),
        "{status:?}"
    );
}

#[tokio::test]
async fn a_reply_that_is_not_a_stream_says_why() {
    let (base, _) = serve().await;
    let h = Harness::new();

    let problem = h.connect(to(format!("{base}/html"))).failed().await;
    assert_eq!(problem.reason, Reason::NotAStream);
    assert_eq!(problem.reply.unwrap().body, "<p>x</p");

    let problem = h.connect(to(format!("{base}/zipped"))).failed().await;
    assert_eq!(problem.reason, Reason::NotAStream);
    assert!(problem.message.contains("gzip"), "{}", problem.message);

    let problem = h.connect(to(format!("{base}/nowhere"))).failed().await;
    assert_eq!(problem.reason, Reason::HttpStatus);

    let mut run = h.connect(to(format!("{base}/stop")));
    assert_eq!(run.status().await, StreamStatus::Connecting);
    assert_eq!(
        run.status().await,
        closed(StreamClosedBy::ServerAskedToStop)
    );
}

#[tokio::test]
async fn a_redirect_is_followed() {
    let (base, _) = serve().await;
    let h = Harness::new();
    let mut run = h.connect(to(format!("{base}/redirect")));
    assert_eq!(run.status().await, StreamStatus::Connecting);
    match run.status().await {
        StreamStatus::Live { handshake, .. } => assert_eq!(handshake.url, format!("{base}/events")),
        other => panic!("{other:?}"),
    }
}

#[tokio::test]
async fn reconnecting_sends_the_last_id_waits_retry_and_stops_on_204() {
    let (base, seen) = serve().await;
    let h = Harness::new();
    let mut setup = to(format!("{base}/resume"));
    setup.reconnect = true;
    let mut run = h.connect(setup);
    run.live().await;

    match run.status().await {
        StreamStatus::Reconnecting {
            attempt, delay_ms, ..
        } => assert_eq!((attempt, delay_ms), (1, 30)),
        other => panic!("{other:?}"),
    }
    // The second attempt got no reply.
    match run.status().await {
        StreamStatus::Reconnecting {
            attempt, problem, ..
        } => {
            assert_eq!(attempt, 2);
            assert!(problem.reply.is_none());
        }
        other => panic!("{other:?}"),
    }
    assert!(matches!(run.status().await, StreamStatus::Live { .. }));
    assert!(matches!(
        run.status().await,
        StreamStatus::Reconnecting { attempt: 1, .. }
    ));
    assert_eq!(
        run.status().await,
        closed(StreamClosedBy::ServerAskedToStop)
    );

    let kinds: Vec<StreamRowKind> = h.rows(&run).iter().map(|r| r.kind).collect();
    use StreamRowKind::{Drop, Message, Resume, Wait};
    assert_eq!(
        kinds,
        [Message, Drop, Wait, Wait, Resume, Message, Drop, Wait]
    );
    let heads = seen.lock().unwrap();
    assert!(!heads[0].to_lowercase().contains("last-event-id"));
    assert!(
        heads[2].to_lowercase().contains("last-event-id: 5"),
        "{}",
        heads[2]
    );
}

#[tokio::test]
async fn an_error_status_while_reconnecting_stops() {
    let (base, _) = serve().await;
    let h = Harness::new();
    let mut setup = to(format!("{base}/then-500"));
    setup.reconnect = true;
    let mut run = h.connect(setup);
    run.live().await;
    assert!(matches!(
        run.status().await,
        StreamStatus::Reconnecting { .. }
    ));
    match run.status().await {
        StreamStatus::Failed { problem } => {
            assert_eq!(problem.reason, Reason::HttpStatus);
            assert_eq!(problem.reply.unwrap().body, "boom");
        }
        other => panic!("{other:?}"),
    }
}

#[tokio::test]
async fn connections_that_cannot_be_made_say_why() {
    let (base, seen) = serve().await;
    let h = Harness::new();

    // The port is free again as soon as the listener is dropped.
    let closed_port = {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.local_addr().unwrap().port()
    };
    let problem = h
        .connect(to(format!("http://127.0.0.1:{closed_port}/")))
        .failed()
        .await;
    assert!(
        matches!(problem.reason, Reason::NoAnswer | Reason::TimedOut),
        "{problem:?}"
    );

    let problem = h.connect(to(format!("{base}/hang"))).failed().await;
    assert_eq!(problem.reason, Reason::TimedOut);

    let mut setup = to("http://example.invalid/".into());
    setup.proxy = Some("http://127.0.0.1:1");
    assert_eq!(h.connect(setup).failed().await.reason, Reason::Proxy);

    seen.lock().unwrap().clear();
    let mut setup = to(format!("{base}/events"));
    setup.headers = vec![("x-room", "{{room}}")];
    let problem = h.connect(setup).failed().await;
    assert_eq!(problem.reason, Reason::MissingVariable);
    assert_eq!(problem.message, "Undefined variable: {{room}}.");

    let mut setup = to(format!("{base}/events"));
    setup.auth = RequestAuth::Bearer {
        token: String::new(),
    };
    setup.secret_keys = vec!["auth.token"];
    assert_eq!(
        h.connect(setup).failed().await.reason,
        Reason::MissingSecret
    );

    let mut setup = to(format!("{base}/events"));
    setup.headers = vec![("x-key", "{{key}}")];
    setup.variables.missing_secrets = HashSet::from(["key".to_owned()]);
    assert_eq!(
        h.connect(setup).failed().await.reason,
        Reason::MissingSecret
    );

    assert!(seen.lock().unwrap().is_empty(), "nothing may be sent");
}

#[tokio::test]
async fn disconnect_works_in_every_state() {
    let (base, _) = serve().await;
    let h = Harness::new();

    let mut connecting = h.connect(to(format!("{base}/hang")));
    assert_eq!(connecting.status().await, StreamStatus::Connecting);
    h.registry.disconnect("c1");
    assert_eq!(connecting.status().await, closed(StreamClosedBy::User));

    let mut live = h.connect(to(format!("{base}/forever")));
    live.live().await;
    h.registry.disconnect("c1");
    assert_eq!(live.status().await, closed(StreamClosedBy::User));
    assert_eq!(h.extracts(&live), ["hi"], "the messages stay");

    let slow = Registry::with_timing(Timing {
        retry_floor: Duration::from_secs(60),
        ..Timing::default()
    });
    slow.set_scope(Some(("u1".into(), "p1".into())));
    let h = Harness {
        registry: slow,
        store: Store::default(),
    };
    let mut setup = to(format!("{base}/events"));
    setup.reconnect = true;
    let mut waiting = h.connect(setup);
    waiting.live().await;
    assert!(matches!(
        waiting.status().await,
        StreamStatus::Reconnecting { .. }
    ));
    h.registry.disconnect("c1");
    assert_eq!(waiting.status().await, closed(StreamClosedBy::User));
}

#[tokio::test]
async fn another_scope_ends_sessions_and_drops_their_messages() {
    let (base, _) = serve().await;
    let h = Harness::new();
    let mut run = h.connect(to(format!("{base}/forever")));
    run.live().await;

    h.registry.set_scope(Some(("u2".into(), "p2".into())));

    assert_eq!(run.status().await, closed(StreamClosedBy::User));
    assert!(h.registry.rows("c1", run.session, 0, 10).is_err());
    assert!(h.try_connect("c1", to(format!("{base}/forever"))).is_err());
}

#[tokio::test]
async fn the_eleventh_live_connection_is_refused() {
    let (base, _) = serve().await;
    let h = Harness::new();
    let mut open = Vec::new();
    for i in 0..10 {
        let mut run = h
            .try_connect(&format!("c{i}"), to(format!("{base}/forever")))
            .unwrap();
        run.live().await;
        open.push(run);
    }

    let failure = h
        .try_connect("c10", to(format!("{base}/forever")))
        .err()
        .unwrap();
    assert!(
        failure.message().starts_with("10 connections"),
        "{}",
        failure.message()
    );

    // Connecting one of the ten again is not an eleventh.
    let mut again = h.try_connect("c0", to(format!("{base}/forever"))).unwrap();
    again.live().await;

    // A closed one makes room, and its log goes first.
    h.registry.disconnect("c1");
    assert_eq!(open[1].status().await, closed(StreamClosedBy::User));
    h.try_connect("c10", to(format!("{base}/forever"))).unwrap();
    assert!(h.registry.rows("c1", open[1].session, 0, 1).is_err());
}

const SECRETS: [&str; 5] = [
    "device-token-1",
    "env-secret-2",
    "header-secret-3",
    "dXNlcjpwYXNzLXNlY3JldC00",
    "cookie-value",
];

#[tokio::test]
async fn secrets_are_masked_in_everything_shown() {
    let (base, seen) = serve().await;
    let h = Harness::new();
    h.store
        .set("stream-secrets:u1:c1", r#"{"auth.token":"device-token-1"}"#)
        .unwrap();
    let setup_for = |path: &str, auth: RequestAuth| {
        let mut setup = to(format!("{base}{path}?v={{{{secret}}}}"));
        setup.auth = auth;
        setup.headers = vec![("x-api-key", "header-secret-3"), ("x-plain", "{{secret}}")];
        setup.secret_keys = vec!["auth.token"];
        setup.variables.values = HashMap::from([("secret".to_owned(), "env-secret-2".to_owned())]);
        setup.variables.secret_names = vec!["secret".to_owned()];
        setup
    };
    let bearer = RequestAuth::Bearer {
        token: String::new(),
    };
    let basic = RequestAuth::Basic {
        username: "user".into(),
        password: "pass-secret-4".into(),
    };

    let mut shown = String::new();
    for auth in [bearer, basic] {
        let mut run = h.connect(setup_for("/echo", auth.clone()));
        shown.push_str(&format!("{:?}{:?}", run.status().await, run.status().await));
        shown.push_str(&format!("{:?}", run.status().await));
        for row in h.rows(&run) {
            shown.push_str(&format!("{row:?}"));
            shown.push_str(
                &h.registry
                    .message("c1", run.session, row.sequence, "raw")
                    .unwrap(),
            );
            shown.push_str(
                &h.registry
                    .message("c1", run.session, row.sequence, "pretty")
                    .unwrap(),
            );
        }
        let problem = h.connect(setup_for("/denied", auth)).failed().await;
        assert_eq!(problem.reason, Reason::Unauthorized);
        shown.push_str(&format!("{problem:?}"));
    }

    // The server did get them.
    let heads = seen.lock().unwrap().join("\n");
    for secret in SECRETS.iter().take(4) {
        assert!(heads.contains(secret), "{secret} was not sent");
        assert!(!shown.contains(secret), "{secret} is shown: {shown}");
    }
    assert!(!shown.contains("cookie-value"), "{shown}");
    assert!(shown.contains("[REDACTED]"));
}

#[tokio::test]
async fn newline_delimited_json_is_read_one_message_a_line() {
    let (base, _) = serve().await;
    let harness = Harness::new();
    let mut running = harness.connect(to(format!("{base}/lines")));
    running.live().await;
    let status = running.status().await;
    assert!(matches!(status, StreamStatus::Closed { .. }), "{status:?}");
    let lines: Vec<String> = harness
        .rows(&running)
        .into_iter()
        .filter(|row| row.kind == StreamRowKind::Message)
        .map(|row| row.extract)
        .collect();
    assert_eq!(
        lines,
        [
            r#"{"response":"Hel"}"#,
            r#"{"response":"lo"}"#,
            r#"{"done":true}"#
        ]
    );
}
