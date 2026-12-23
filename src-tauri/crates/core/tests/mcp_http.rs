//! A real HTTP server. Port of `http_session_checks.dart`,
//! `deprecated_sse_checks.dart` and the notification tests. Needs `node` on PATH.

use std::collections::{BTreeMap, HashMap};
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use api_caffeine_core::failure::Failure;
use api_caffeine_core::mcp::connect::{self, Connected, Outcome, ServerIds};
use api_caffeine_core::mcp::diagnostics::{ConnectionStatus, Event, NegotiatedEra, NetworkEntry};
use api_caffeine_core::mcp::error::{Code, McpError};
use api_caffeine_core::mcp::model::{ProtocolEra, ServerDraft, ServerSettings, Transport};
use api_caffeine_core::mcp::stdio::Sink;
use api_caffeine_core::secrets::SecretStore;
use serde_json::{Map, Value, json};

const SECRET: &str = "http-canary+private";
const OLD_TOKEN: &str = "old-endpoint-private";

struct NoStore;

impl SecretStore for NoStore {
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

#[derive(Clone, Default)]
struct Log(Arc<Mutex<Vec<Event>>>);

impl Log {
    fn sink(&self) -> Sink {
        let events = self.0.clone();
        Arc::new(move |event| events.lock().unwrap().push(event))
    }

    fn all(&self) -> Vec<Event> {
        self.0.lock().unwrap().clone()
    }

    fn network(&self) -> Vec<NetworkEntry> {
        self.all()
            .into_iter()
            .filter_map(|e| match e {
                Event::Network(entry) => Some(entry),
                _ => None,
            })
            .collect()
    }

    fn console(&self) -> Vec<String> {
        self.all()
            .into_iter()
            .filter_map(|e| match e {
                Event::Console(line) => Some(line.text),
                _ => None,
            })
            .collect()
    }

    /// Everything a monitor could show.
    fn text(&self) -> String {
        serde_json::to_string(&self.all()).unwrap()
    }
}

struct Peer {
    child: Child,
    base: String,
    http: reqwest::Client,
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
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/mcp_http_peer.mjs");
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
        Peer {
            child,
            base: format!("http://127.0.0.1:{}", port.trim()),
            http: reqwest::Client::builder().no_proxy().build().unwrap(),
        }
    }

    async fn control(&self, command: Value) {
        let response = self
            .http
            .post(format!("{}/__control", self.base))
            .body(command.to_string())
            .send()
            .await
            .unwrap();
        assert!(response.status().is_success());
    }

    async fn flags(&self, flags: Value) {
        self.control(json!({ "flags": flags })).await;
    }

    async fn state(&self) -> Value {
        let response = self
            .http
            .get(format!("{}/__state", self.base))
            .send()
            .await
            .unwrap();
        serde_json::from_str(&response.text().await.unwrap()).unwrap()
    }

    async fn until(&self, ready: impl Fn(&Value) -> bool) -> Value {
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            let state = self.state().await;
            if ready(&state) {
                return state;
            }
            assert!(Instant::now() < deadline, "never happened: {state}");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }

    async fn connect(
        &self,
        transport: Transport,
        era: ProtocolEra,
        seconds: i64,
        log: &Log,
    ) -> Result<Box<Connected>, McpError> {
        let path = if transport == Transport::Sse {
            "sse"
        } else {
            "mcp"
        };
        let draft = ServerDraft {
            name: "HTTP".into(),
            transport,
            command: None,
            url: Some(format!("{}/{path}", self.base)),
            args: Vec::new(),
            cwd: None,
            env: BTreeMap::new(),
            headers: HashMap::from([
                ("Authorization", format!("Bearer {SECRET}")),
                ("x-team", "qa".into()),
                ("last-event-id", "must-not-send".into()),
            ])
            .into_iter()
            .map(|(k, v)| (k.to_owned(), v))
            .collect(),
            secret_keys: vec!["header.Authorization".into()],
            settings: ServerSettings {
                protocol_era: era,
                timeout_seconds: Some(seconds),
            },
        };
        let ids = ServerIds {
            user_id: "u".into(),
            project_id: "p".into(),
            server_id: "s".into(),
        };
        let target =
            connect::resolve(ids, &draft, Duration::from_secs(30), None, &BTreeMap::new()).await?;
        match connect::connect(&NoStore, target, "1.0.0-test", log.sink()).await? {
            Outcome::Connected(connected) => Ok(connected),
            Outcome::NeedsApproval(_) => panic!("a URL needs no launch approval"),
        }
    }

    async fn legacy(&self, log: &Log) -> Box<Connected> {
        self.connect(Transport::Http, ProtocolEra::Legacy, 5, log)
            .await
            .unwrap()
    }

    async fn modern(&self, log: &Log) -> Box<Connected> {
        self.connect(Transport::Http, ProtocolEra::Modern, 5, log)
            .await
            .unwrap()
    }
}

fn call(name: &str) -> Map<String, Value> {
    Map::from_iter([("name".to_owned(), json!(name))])
}

async fn tool(connected: &Connected, name: &str) -> Result<Map<String, Value>, McpError> {
    connected
        .session
        .request("tools/call", call(name), None, None)
        .await
}

fn last<'a>(state: &'a Value, list: &str) -> &'a Value {
    state[list].as_array().unwrap().last().unwrap()
}

#[tokio::test]
async fn legacy_json_and_sse_with_session_headers_and_redaction() {
    let peer = Peer::start();
    let log = Log::default();
    let connected = peer.legacy(&log).await;
    assert_eq!(connected.negotiation.era, NegotiatedEra::Legacy);
    let session = &connected.session;

    let result = session
        .request("tools/call", call("echo"), Some(json!(777)), None)
        .await
        .unwrap();
    assert_eq!(result["content"][0]["text"], SECRET);
    let state = peer.state().await;
    let headers = last(&state, "headers");
    assert_eq!(headers["mcp-session-id"], "fixture-session");
    assert_eq!(headers["mcp-protocol-version"], "2025-11-25");
    assert_eq!(headers["x-team"], "qa");
    assert!(headers.get("last-event-id").is_none());
    assert!(log.all().iter().any(|e| matches!(e, Event::Frame(f)
        if f.id == Some(json!(777)) && f.raw_json.contains("x-wire-extension"))));
    assert!(
        session
            .request("tools/call", call("echo"), Some(json!(777)), None)
            .await
            .is_err()
    );

    peer.flags(json!({"sse": true})).await;
    assert_eq!(tool(&connected, "echo").await.unwrap()["label"], "雪");
    assert_eq!(
        tool(&connected, "ask").await.unwrap()["clientErrorCode"],
        -32601
    );
    session.close().await.unwrap();
    assert_eq!(peer.state().await["deletes"], 1);

    let shown = log.text();
    assert!(!shown.contains(SECRET) && !shown.contains("response-canary"));
    assert!(log.network().iter().any(|n| n.method == "DELETE"));
    assert!(matches!(
        log.all().last(),
        Some(Event::Status(ConnectionStatus::Disconnected {
            failure: None
        }))
    ));
}

#[tokio::test]
async fn modern_routing_headers_no_replay_and_rate_limits() {
    let peer = Peer::start();
    let log = Log::default();
    let connected = peer.modern(&log).await;
    peer.flags(json!({"sse": true})).await;
    let result = tool(&connected, "needs-input").await.unwrap();
    assert_eq!(result["resultType"], "input_required");
    let state = peer.state().await;
    assert_eq!(state["bodies"].as_array().unwrap().len(), 2);
    let headers = last(&state, "headers");
    assert_eq!(headers["mcp-method"], "tools/call");
    assert_eq!(headers["mcp-name"], "needs-input");
    assert!(headers.get("mcp-session-id").is_none());

    peer.flags(json!({"cut": true})).await;
    let lost = tool(&connected, "echo").await.unwrap_err();
    assert_eq!(lost.message, "Stream lost. Retry with a new request ID.");
    let state = peer.state().await;
    assert_eq!(state["gets"], 0);
    assert_eq!(state["bodies"].as_array().unwrap().len(), 3);

    peer.flags(json!({"cut": false})).await;
    tool(&connected, "echo").await.unwrap();
    peer.flags(json!({"status": 429})).await;
    let limited = tool(&connected, "echo").await.unwrap_err();
    assert_eq!(limited.code, Some(Code::RateLimited));
    assert_eq!(limited.retry_after_ms, Some(2000));
    connected.session.close().await.unwrap();
    assert_eq!(peer.state().await["deletes"], 0);
}

#[tokio::test]
async fn modern_tool_arguments_are_mirrored_into_headers() {
    let peer = Peer::start();
    let log = Log::default();
    let connected = peer.modern(&log).await;
    let listed = connected
        .session
        .request("tools/list", Map::new(), None, None)
        .await
        .unwrap();
    assert_eq!(listed["tools"].as_array().unwrap().len(), 1);
    assert_eq!(log.console().len(), 2);
    let mut params = call("routed");
    params.insert("arguments".into(), json!({"region": " eu "}));
    connected
        .session
        .request("tools/call", params, None, None)
        .await
        .unwrap();
    let state = peer.state().await;
    assert_eq!(
        last(&state, "headers")["mcp-param-region"],
        "=?base64?IGV1IA==?="
    );
    connected.session.close().await.unwrap();
}

#[tokio::test]
async fn an_expired_session_fails_every_call_and_stays_closed() {
    let peer = Peer::start();
    let log = Log::default();
    let connected = peer.legacy(&log).await;
    peer.flags(json!({"holdCalls": true})).await;
    let held = tool(&connected, "held");
    let expire = async {
        peer.until(|s| s["bodies"].as_array().unwrap().len() == 3)
            .await;
        peer.flags(json!({"status": 404, "holdCalls": false})).await;
        tool(&connected, "expire").await
    };
    let (held, expired) = tokio::join!(held, expire);
    assert_eq!(
        expired.unwrap_err().message,
        "MCP session expired. Reconnect to continue."
    );
    assert!(held.is_err());
    let before = peer.state().await["bodies"].as_array().unwrap().len();
    assert!(tool(&connected, "again").await.is_err());
    connected.session.close().await.unwrap();
    let state = peer.state().await;
    assert_eq!(state["bodies"].as_array().unwrap().len(), before);
    assert_eq!(state["deletes"], 0);
}

#[tokio::test]
async fn a_hanging_delete_is_bounded_and_reported() {
    let peer = Peer::start();
    let connected = peer.legacy(&Log::default()).await;
    peer.flags(json!({"holdCalls": true, "holdDelete": true}))
        .await;
    let started = Instant::now();
    let (pending, closed) = tokio::join!(tool(&connected, "held"), async {
        peer.until(|s| s["bodies"].as_array().unwrap().len() == 3)
            .await;
        connected.session.close().await
    });
    assert!(closed.is_err() && pending.is_err());
    assert!(started.elapsed() < Duration::from_secs(5));
    assert!(tool(&connected, "again").await.is_err());
}

#[tokio::test]
async fn a_legacy_stream_is_resumed_once_and_nothing_is_posted_again() {
    let peer = Peer::start();
    let log = Log::default();
    let connected = peer.legacy(&log).await;
    peer.flags(json!({"resume": true})).await;
    let (first, second) = tokio::join!(tool(&connected, "first"), tool(&connected, "second"));
    assert_eq!(first.unwrap()["content"][0]["text"], SECRET);
    assert_eq!(second.unwrap()["content"][0]["text"], SECRET);
    // One is the optional notification stream, which this server refuses.
    assert_eq!(peer.state().await["gets"], 3);
    assert_eq!(
        log.network().iter().filter(|n| n.method == "GET").count(),
        3
    );
    assert!(!log.text().contains(SECRET));

    peer.flags(json!({"resumeStatus": 405})).await;
    assert!(tool(&connected, "refused").await.is_err());
    let state = peer.state().await;
    assert_eq!(state["gets"], 4);
    let calls = state["bodies"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|b| b["method"] == "tools/call")
        .count();
    assert_eq!(calls, 3);
    connected.session.close().await.unwrap();
}

#[tokio::test]
async fn malformed_answers_and_timeouts_keep_the_session() {
    let peer = Peer::start();
    let log = Log::default();
    let connected = peer.legacy(&log).await;
    peer.flags(json!({"malformed": true})).await;
    let lost = tool(&connected, "echo").await.unwrap_err();
    assert_eq!(lost.message, "Stream lost. Retry with a new request ID.");
    assert!(!log.text().contains(SECRET));
    peer.flags(json!({"malformed": false, "holdCalls": true}))
        .await;
    let late = connected
        .session
        .request(
            "tools/call",
            call("slow"),
            None,
            Some(Duration::from_millis(100)),
        )
        .await;
    assert_eq!(late.unwrap_err().message, "MCP request timed out.");
    // The abandoned exchange is still shown.
    assert!(log.network().last().unwrap().request_body.is_some());
    peer.flags(json!({"holdCalls": false})).await;
    tool(&connected, "echo").await.unwrap();
    connected.session.close().await.unwrap();
}

#[tokio::test]
async fn the_optional_notification_stream_delivers_and_may_end() {
    let peer = Peer::start();
    peer.flags(json!({"notificationStream": true})).await;
    let log = Log::default();
    let connected = peer.legacy(&log).await;
    peer.control(
        json!({"notify": {"jsonrpc": "2.0", "method": "notifications/message", "params": {}}}),
    )
    .await;
    peer.control(json!({"notify": {"jsonrpc": "2.0", "id": "optional-ask", "method": "ping"}}))
        .await;
    assert_eq!(peer.until(|s| !s["reply"].is_null()).await["reply"], -32601);
    assert!(log.all().iter().any(|e| matches!(e, Event::Frame(f)
        if f.method.as_deref() == Some("notifications/message"))));
    peer.control(json!({"end": "notifications"})).await;
    let deadline = Instant::now() + Duration::from_secs(5);
    while log.console().is_empty() {
        assert!(Instant::now() < deadline);
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert_eq!(
        log.console()[0],
        "Optional notification stream ended. Request calls remain available."
    );
    tool(&connected, "echo").await.unwrap();
    connected.session.close().await.unwrap();
}

#[tokio::test]
async fn a_refused_notification_stream_is_only_a_warning() {
    let peer = Peer::start();
    peer.flags(json!({"notificationStream": true, "notificationStatus": 500}))
        .await;
    let log = Log::default();
    let connected = peer.legacy(&log).await;
    tool(&connected, "echo").await.unwrap();
    assert_eq!(
        log.console(),
        ["Optional notification stream is unavailable. Request calls remain available."]
    );
    connected.session.close().await.unwrap();
}

#[tokio::test]
async fn deprecated_sse_routes_answers_from_the_stream() {
    let peer = Peer::start();
    let log = Log::default();
    let connected = peer
        .connect(Transport::Sse, ProtocolEra::Legacy, 2, &log)
        .await
        .unwrap();
    let session = &connected.session;
    let (first, second) = tokio::join!(
        session.request("tools/call", call("first"), Some(json!(7)), None),
        session.request("tools/call", call("second"), Some(json!("7")), None),
    );
    assert_eq!(first.unwrap()["id"], 7);
    let second = second.unwrap();
    assert_eq!(second["id"], "7");
    assert_eq!(second["text"], SECRET);
    let state = peer.state().await;
    assert_eq!(state["gets"], 1);
    assert!(
        state["urls"]
            .as_array()
            .unwrap()
            .iter()
            .all(|url| { url.as_str().unwrap() == format!("/messages?sessionId={OLD_TOKEN}") })
    );

    peer.control(json!({"push": {"jsonrpc": "2.0", "id": "ask", "method": "sampling/createMessage", "params": {}}}))
        .await;
    assert_eq!(peer.until(|s| !s["reply"].is_null()).await["reply"], -32601);

    peer.flags(json!({"silentCalls": true})).await;
    let late = session
        .request(
            "tools/call",
            call("timeout"),
            None,
            Some(Duration::from_millis(100)),
        )
        .await;
    assert!(late.is_err());
    peer.flags(json!({"silentCalls": false})).await;
    tool(&connected, "after-timeout").await.unwrap();
    let shown = log.text();
    assert!(!shown.contains(SECRET) && !shown.contains(OLD_TOKEN));

    peer.flags(json!({"silentCalls": true})).await;
    let before = peer.state().await["bodies"].as_array().unwrap().len();
    let (pending, ()) = tokio::join!(tool(&connected, "cut"), async {
        peer.until(|s| s["bodies"].as_array().unwrap().len() > before)
            .await;
        peer.control(json!({"end": "old"})).await;
    });
    assert_eq!(
        pending.unwrap_err().message,
        "Deprecated SSE stream lost. Reconnect to continue."
    );
    assert!(tool(&connected, "again").await.is_err());
    session.close().await.unwrap();
    let state = peer.state().await;
    assert_eq!(state["gets"], 1);
    assert_eq!(state["deletes"], 0);
}

#[tokio::test]
async fn deprecated_sse_refuses_unsafe_or_missing_endpoints() {
    for endpoint in [
        "http://127.0.0.1:1/messages",
        "//untrusted.invalid/post",
        "/messages#fragment",
        "http://@127.0.0.1/messages",
    ] {
        let peer = Peer::start();
        peer.flags(json!({ "endpoint": endpoint })).await;
        let refused = peer
            .connect(Transport::Sse, ProtocolEra::Legacy, 2, &Log::default())
            .await;
        assert_eq!(
            refused.err().and_then(|e| e.code),
            Some(Code::InvalidParams),
            "{endpoint}"
        );
        assert_eq!(peer.state().await["bodies"], json!([]));
    }
    let silent = Peer::start();
    silent.flags(json!({"silentEndpoint": true})).await;
    let started = Instant::now();
    let refused = silent
        .connect(Transport::Sse, ProtocolEra::Legacy, 1, &Log::default())
        .await;
    assert!(refused.is_err());
    assert!(started.elapsed() < Duration::from_secs(4));
}
