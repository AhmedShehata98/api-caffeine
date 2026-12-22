//! Session ownership across accounts and projects. Port of the owner cases in
//! `mcp_session_owner_test.dart`. Needs `node` on PATH.

use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use api_caffeine_core::failure::Failure;
use api_caffeine_core::mcp::error::{Code, Kind, McpError};
use api_caffeine_core::mcp::model::{ProtocolEra, ServerDraft, ServerSettings, Transport};
use api_caffeine_core::mcp::primitives;
use api_caffeine_core::mcp::registry::{ConnectReply, Environment, Registry, ServerRef};
use api_caffeine_core::mcp::schema::OutputStatus;
use api_caffeine_core::mcp::stdio::Sink;
use api_caffeine_core::mcp::tools;
use api_caffeine_core::secrets::SecretStore;
use serde_json::json;

const SECRET: &str = "registry-canary+private";

#[derive(Default)]
struct Memory(Mutex<HashMap<String, String>>);

impl SecretStore for Memory {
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

/// A saved server: the secret value is a placeholder, as the database holds it.
fn server(id: &str, mode: &str) -> ServerRef {
    let peer = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/mcp_peer.mjs");
    ServerRef {
        id: id.into(),
        project_id: "p".into(),
        draft: ServerDraft {
            name: mode.into(),
            transport: Transport::Stdio,
            command: Some("node".into()),
            url: None,
            args: vec![
                peer.to_str().unwrap().into(),
                format!("--fixture={mode}"),
                SECRET.into(),
            ],
            cwd: None,
            env: BTreeMap::from([("MCP_TEST_SECRET".into(), String::new())]),
            headers: BTreeMap::new(),
            secret_keys: vec!["env.MCP_TEST_SECRET".into()],
            settings: ServerSettings {
                protocol_era: ProtocolEra::Legacy,
                timeout_seconds: Some(20),
            },
        },
    }
}

fn environment() -> Environment {
    Environment {
        default_timeout: Duration::from_secs(30),
        proxy_url: None,
        inherited: std::env::vars().collect(),
        client_version: "1.0.0-test".into(),
    }
}

fn sink() -> Sink {
    Arc::new(|_| {})
}

async fn ready(ids: &[&str]) -> (Arc<Registry>, Arc<Memory>) {
    let registry = Arc::new(Registry::default());
    let store = Arc::new(Memory::default());
    registry
        .set_scope(Some(("u".into(), "p".into())))
        .await
        .unwrap();
    for id in ids {
        let values = BTreeMap::from([("env.MCP_TEST_SECRET".into(), SECRET.into())]);
        registry
            .write_secrets(store.as_ref(), "p", id, &values)
            .unwrap();
    }
    (registry, store)
}

async fn connect(
    registry: &Registry,
    store: &Memory,
    server: ServerRef,
) -> Result<ConnectReply, McpError> {
    registry.connect(store, server, environment(), sink()).await
}

fn needs_approval(reply: &ConnectReply) -> bool {
    matches!(reply, ConnectReply::NeedsApproval { .. })
}

#[tokio::test]
async fn approval_is_masked_used_once_and_remembered() {
    let (registry, store) = ready(&["s"]).await;
    let reply = connect(&registry, &store, server("s", "basic"))
        .await
        .unwrap();
    let ConnectReply::NeedsApproval { approval } = reply else {
        panic!("an unapproved server must not start");
    };
    assert!(!approval.arguments.contains(SECRET));
    assert!(approval.arguments.contains("[REDACTED]"));
    assert_eq!(
        approval
            .environment_keys
            .iter()
            .filter(|k| *k == "MCP_TEST_SECRET")
            .count(),
        1
    );

    let reply = registry
        .approve(store.as_ref(), "s", true, "1.0.0-test")
        .await
        .unwrap();
    assert!(matches!(reply, ConnectReply::Connected { .. }));
    // A live session is not replaced, and a used ticket cannot be approved again.
    assert!(
        connect(&registry, &store, server("s", "basic"))
            .await
            .is_err()
    );
    assert!(
        registry
            .approve(store.as_ref(), "s", true, "1.0.0-test")
            .await
            .is_err()
    );

    registry.disconnect("s").await.unwrap();
    let reply = connect(&registry, &store, server("s", "basic"))
        .await
        .unwrap();
    assert!(matches!(reply, ConnectReply::Connected { .. }));
    registry.set_scope(None).await.unwrap();
}

#[tokio::test]
async fn leaving_the_project_drops_tickets_and_secret_access() {
    let (registry, store) = ready(&["s"]).await;
    let reply = connect(&registry, &store, server("s", "basic"))
        .await
        .unwrap();
    assert!(needs_approval(&reply));

    registry
        .set_scope(Some(("u".into(), "other".into())))
        .await
        .unwrap();
    assert!(
        registry
            .approve(store.as_ref(), "s", false, "1.0.0-test")
            .await
            .is_err()
    );
    let refused = connect(&registry, &store, server("s", "basic"))
        .await
        .unwrap_err();
    assert_eq!(refused.kind, Kind::Auth);
    assert!(registry.read_secrets(store.as_ref(), "p", "s").is_err());
    assert!(registry.retain("p", &[]).await.is_err());
}

#[tokio::test]
async fn a_scope_change_stops_an_attempt_that_is_still_opening() {
    let (registry, store) = ready(&["s"]).await;
    assert!(needs_approval(
        &connect(&registry, &store, server("s", "silent"))
            .await
            .unwrap()
    ));
    let started = Instant::now();
    let opening = tokio::spawn({
        let (registry, store) = (registry.clone(), store.clone());
        async move {
            registry
                .approve(store.as_ref(), "s", false, "1.0.0-test")
                .await
        }
    });
    tokio::time::sleep(Duration::from_millis(300)).await;
    // Still opening: it cannot be disconnected or started twice.
    assert!(registry.disconnect("s").await.is_err());
    assert!(
        connect(&registry, &store, server("s", "silent"))
            .await
            .is_err()
    );

    registry.set_scope(None).await.unwrap();
    assert_eq!(opening.await.unwrap().unwrap_err().kind, Kind::Auth);
    assert!(started.elapsed() < Duration::from_secs(10));
}

#[tokio::test]
async fn the_limit_counts_waiting_and_open_servers() {
    let ids: Vec<String> = (0..9).map(|n| format!("s{n}")).collect();
    let (registry, store) = ready(&ids.iter().map(String::as_str).collect::<Vec<_>>()).await;
    for id in &ids[..8] {
        let reply = connect(&registry, &store, server(id, "basic"))
            .await
            .unwrap();
        assert!(needs_approval(&reply));
    }
    assert!(
        connect(&registry, &store, server("s8", "basic"))
            .await
            .is_err()
    );
    // A server the catalog no longer lists frees its place.
    registry.retain("p", &ids[1..]).await.unwrap();
    assert!(
        connect(&registry, &store, server("s8", "basic"))
            .await
            .is_ok()
    );
}

#[tokio::test]
async fn a_missing_device_secret_stops_before_approval() {
    let (registry, store) = ready(&[]).await;
    let failure = connect(&registry, &store, server("s", "basic"))
        .await
        .unwrap_err();
    assert!(failure.message.contains("env.MCP_TEST_SECRET"));
    let inspection = registry
        .inspect(store.as_ref(), &server("s", "basic"))
        .unwrap();
    assert_eq!(inspection.missing_secret_keys, ["env.MCP_TEST_SECRET"]);
    // The slot is free again after a failure.
    assert!(
        connect(&registry, &store, server("s", "basic"))
            .await
            .is_err()
    );
    registry.disconnect("s").await.unwrap();
}

async fn connected(registry: &Registry, store: &Memory, id: &str, mode: &str) {
    let reply = connect(registry, store, server(id, mode)).await.unwrap();
    assert!(needs_approval(&reply));
    registry
        .approve(store, id, false, "1.0.0-test")
        .await
        .unwrap();
}

#[tokio::test]
async fn tools_are_listed_across_pages_and_called() {
    let (registry, store) = ready(&["t"]).await;
    connected(&registry, &store, "t", "tools").await;
    let tools = tools::list_tools(&registry, "t").await.unwrap();
    let names: Vec<&str> = tools.iter().map(|t| t.name.as_str()).collect();
    assert_eq!(
        names,
        ["echo", "wipe", "fail", "raw-only", "pending", "never"]
    );

    let schema = &json!(tools[0].input_schema);
    let output = json!(tools[0].output_schema);
    let call = tools::call_tool(
        &registry,
        "t",
        "echo",
        r#"{"text":"hi","times":2}"#,
        Some(schema),
        Some(&output),
    )
    .await
    .unwrap();
    assert!(!call.is_error);
    assert!(call.has_structured_content);
    assert!(call.structured_text.unwrap().contains("\"times\": 2"));
    assert_eq!(call.output_check.unwrap().status, OutputStatus::Valid);

    // The form path refuses arguments the schema does not allow, and sends nothing.
    let refused = tools::call_tool(&registry, "t", "echo", r#"{"times":2}"#, Some(schema), None)
        .await
        .unwrap_err();
    assert_eq!(refused.kind, Kind::Validation);
    // The raw path sends the text as written, extra properties included.
    let raw = tools::call_tool(&registry, "t", "echo", r#"{"anything":[1,2]}"#, None, None)
        .await
        .unwrap();
    assert!(raw.raw_text.contains("\"anything\""));
    assert!(raw.output_check.is_none());
    assert!(
        tools::call_tool(&registry, "t", "echo", "[1]", None, None)
            .await
            .is_err()
    );

    let failed = tools::call_tool(&registry, "t", "fail", "{}", None, None)
        .await
        .unwrap();
    assert!(failed.is_error);
    let pending = tools::call_tool(&registry, "t", "pending", "{}", None, None)
        .await
        .unwrap();
    assert!(pending.notice.is_some());
    registry.set_scope(None).await.unwrap();
}

#[tokio::test]
async fn a_server_without_tools_lists_none_and_refuses_a_call() {
    let (registry, store) = ready(&["b"]).await;
    connected(&registry, &store, "b", "basic").await;
    assert!(tools::list_tools(&registry, "b").await.unwrap().is_empty());
    let error = tools::call_tool(&registry, "b", "x", "{}", None, None)
        .await
        .unwrap_err();
    assert_eq!(error.code, Some(Code::MissingCapability));
    registry.set_scope(None).await.unwrap();
}

#[tokio::test]
async fn an_answer_for_an_ended_session_is_stale() {
    let (registry, store) = ready(&["t"]).await;
    // Not connected at all.
    let error = tools::call_tool(&registry, "t", "echo", "{}", None, None)
        .await
        .unwrap_err();
    assert_eq!(error.kind, Kind::Auth);
    connected(&registry, &store, "t", "tools").await;
    let waiting = {
        let registry = registry.clone();
        tokio::spawn(
            async move { tools::call_tool(&registry, "t", "never", "{}", None, None).await },
        )
    };
    tokio::time::sleep(Duration::from_millis(300)).await;
    registry.disconnect("t").await.unwrap();
    let error = waiting.await.unwrap().unwrap_err();
    assert_eq!(error.kind, Kind::Auth);
    assert!(error.message.contains("no longer active"));
}

#[tokio::test]
async fn resources_and_prompts_are_listed_read_and_completed() {
    let (registry, store) = ready(&["r"]).await;
    connected(&registry, &store, "r", "primitives").await;

    let first = primitives::list_resources(&registry, "r", false, None)
        .await
        .unwrap();
    assert_eq!(first.items[0].name, "Alpha");
    assert_eq!(first.next_cursor.as_deref(), Some("r2"));
    let second = primitives::list_resources(&registry, "r", false, Some("r2"))
        .await
        .unwrap();
    assert_eq!(second.items[0].uri, "file:///b.bin");
    assert!(second.next_cursor.is_none());
    let templates = primitives::list_resources(&registry, "r", true, None)
        .await
        .unwrap();
    assert_eq!(templates.items[0].uri, "file:///{+path}{?q}");

    let text = primitives::read_resource(&registry, "r", "file:///a.txt")
        .await
        .unwrap();
    assert_eq!(text.contents[0].text.as_deref(), Some("alpha"));
    let blob = primitives::read_resource(&registry, "r", "file:///b.bin")
        .await
        .unwrap();
    assert_eq!(
        primitives::export_bytes(&blob.contents[0]).unwrap(),
        vec![0, 1, 2]
    );
    // Text or blob, never neither.
    let bad = primitives::read_resource(&registry, "r", "file:///bad")
        .await
        .unwrap_err();
    assert_eq!(bad.message, "The MCP server returned an invalid result.");
    let missing = primitives::read_resource(&registry, "r", "file:///nope")
        .await
        .unwrap_err();
    assert_eq!(missing.message, "Resource not found.");
    // Nothing is sent for a template that was not filled in.
    let unresolved = primitives::read_resource(&registry, "r", "file:///{path}")
        .await
        .unwrap_err();
    assert_eq!(unresolved.code, Some(Code::InvalidParams));

    let prompts = primitives::list_prompts(&registry, "r").await.unwrap();
    assert_eq!(prompts.len(), 2);
    let greet = &prompts[0];
    let refused = primitives::get_prompt(&registry, "r", greet, &serde_json::Map::new())
        .await
        .unwrap_err();
    assert_eq!(refused.message, "Fill all required prompt arguments.");
    let arguments = json!({"who": "Ada"}).as_object().unwrap().clone();
    let result = primitives::get_prompt(&registry, "r", greet, &arguments)
        .await
        .unwrap();
    assert_eq!(result.description.as_deref(), Some("Greeting for Ada"));
    assert_eq!(result.messages.len(), 1);

    let inputs = vec![template_input("path", "ab"), template_input("q", "x")];
    let suggestions =
        primitives::complete_template(&registry, "r", "file:///{+path}{?q}", "path", &inputs)
            .await
            .unwrap();
    assert_eq!(suggestions.values, ["ab1", "ab2"]);
    assert_eq!(suggestions.total, Some(2));
    let by_prompt = primitives::complete_prompt(&registry, "r", greet, "who", &arguments)
        .await
        .unwrap();
    assert_eq!(by_prompt.values, ["Ada1", "Ada2"]);
    registry.set_scope(None).await.unwrap();
}

fn template_input(name: &str, text: &str) -> api_caffeine_core::mcp::uri_template::TemplateInput {
    api_caffeine_core::mcp::uri_template::TemplateInput {
        name: name.into(),
        text: text.into(),
        kind: api_caffeine_core::mcp::uri_template::InputKind::Text,
    }
}

#[tokio::test]
async fn a_server_without_resources_refuses_a_list_and_has_no_prompts() {
    let (registry, store) = ready(&["b"]).await;
    connected(&registry, &store, "b", "basic").await;
    let error = primitives::list_resources(&registry, "b", false, None)
        .await
        .unwrap_err();
    assert_eq!(error.code, Some(Code::MissingCapability));
    assert!(
        primitives::list_prompts(&registry, "b")
            .await
            .unwrap()
            .is_empty()
    );
    let error = primitives::complete_prompt(
        &registry,
        "b",
        &primitives::Prompt {
            name: "x".into(),
            title: None,
            description: None,
            arguments: vec![primitives::PromptArgument {
                name: "a".into(),
                title: None,
                description: None,
                required: false,
            }],
        },
        "a",
        &serde_json::Map::new(),
    )
    .await
    .unwrap_err();
    assert_eq!(error.code, Some(Code::MissingCapability));
    registry.set_scope(None).await.unwrap();
}

#[tokio::test]
async fn the_monitor_keeps_a_connections_traffic_until_it_ends() {
    use api_caffeine_core::mcp::diagnostics::{ConnectionStatus, Event};
    use api_caffeine_core::mcp::monitor::{Filter, Kind as MonitorKind};

    let (registry, store) = ready(&["s"]).await;
    let seen: Arc<Mutex<Vec<&'static str>>> = Arc::default();
    let sink: Sink = {
        let seen = seen.clone();
        Arc::new(move |event| {
            seen.lock().unwrap().push(match event {
                Event::Status(ConnectionStatus::Connected { .. }) => "connected",
                Event::Status(_) => "status",
                Event::Monitor => "monitor",
                _ => "capture",
            });
        })
    };
    let reply = registry
        .connect(store.as_ref(), server("s", "basic"), environment(), sink)
        .await
        .unwrap();
    assert!(needs_approval(&reply));
    registry
        .approve(store.as_ref(), "s", false, "1.0.0-test")
        .await
        .unwrap();
    tokio::time::sleep(Duration::from_millis(100)).await;

    // The webview hears about status and about new captures, never the captures themselves.
    let seen = seen.lock().unwrap().clone();
    assert!(seen.contains(&"connected"));
    assert!(seen.contains(&"monitor"));
    assert!(!seen.contains(&"capture"));

    let monitor = registry.monitor("s").unwrap();
    let rows = monitor.snapshot(MonitorKind::Protocol, &Filter::default());
    assert!(rows.rows.iter().any(|row| row.title.contains("initialize")));
    assert!(rows.rows.iter().any(|row| row.paired_sequence.is_some()));
    let export = monitor
        .export(MonitorKind::Protocol, &Filter::default())
        .unwrap();
    assert!(!export.contains(SECRET));

    registry.disconnect("s").await.unwrap();
    assert!(registry.monitor("s").is_err());
    // The old handle is spent too.
    assert!(
        monitor
            .copy(
                MonitorKind::Protocol,
                0,
                api_caffeine_core::mcp::monitor::Side::Response
            )
            .is_err()
    );
}
