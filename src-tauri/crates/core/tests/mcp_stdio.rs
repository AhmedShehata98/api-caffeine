//! Real server processes. Port of `test/integration/mcp_lab/stdio_session_checks.dart`
//! and the connect service tests. Needs `node` on PATH.

use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use api_caffeine_core::failure::Failure;
use api_caffeine_core::mcp::connect::{self, Connected, Outcome, ServerIds};
use api_caffeine_core::mcp::diagnostics::{ConnectionStatus, Event, NegotiatedEra, RpcFrameKind};
use api_caffeine_core::mcp::error::{Code, McpError};
use api_caffeine_core::mcp::model::{ProtocolEra, ServerDraft, ServerSettings, Transport};
use api_caffeine_core::mcp::stdio::Sink;
use api_caffeine_core::secrets::SecretStore;
use serde_json::{Map, Value, json};

const SECRET: &str = "stdio-canary+private";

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

    fn console(&self) -> Vec<String> {
        self.all()
            .into_iter()
            .filter_map(|e| match e {
                Event::Console(line) => Some(line.text),
                _ => None,
            })
            .collect()
    }

    fn warnings(&self) -> Vec<String> {
        self.all()
            .into_iter()
            .filter_map(|e| match e {
                Event::Frame(f) if f.kind == RpcFrameKind::Warning => Some(f.raw_json),
                _ => None,
            })
            .collect()
    }

    async fn until(&self, ready: impl Fn(&Log) -> bool) {
        let deadline = Instant::now() + Duration::from_secs(5);
        while !ready(self) {
            assert!(
                Instant::now() < deadline,
                "never happened: {:?}",
                self.all()
            );
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }
}

fn draft(mode: &str, era: ProtocolEra) -> ServerDraft {
    let peer = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/mcp_peer.mjs");
    ServerDraft {
        name: mode.into(),
        transport: Transport::Stdio,
        command: Some("node".into()),
        url: None,
        args: [
            peer.to_str().unwrap(),
            &format!("--fixture={mode}"),
            "with spaces",
            "&",
            "^",
            "quote\"value",
            "--help",
        ]
        .map(String::from)
        .to_vec(),
        cwd: None,
        env: BTreeMap::from([
            ("MCP_TEST_SECRET".into(), SECRET.into()),
            ("FOO".into(), "bar".into()),
        ]),
        headers: BTreeMap::new(),
        secret_keys: vec!["env.MCP_TEST_SECRET".into()],
        settings: ServerSettings {
            protocol_era: era,
            timeout_seconds: Some(20),
        },
    }
}

fn ids() -> ServerIds {
    ServerIds {
        user_id: "u".into(),
        project_id: "p".into(),
        server_id: "s".into(),
    }
}

async fn target(draft: &ServerDraft) -> Result<connect::Target, McpError> {
    let mut inherited: BTreeMap<String, String> = std::env::vars().collect();
    inherited.insert("UNRELATED_PRIVATE_KEY".into(), "parent-canary".into());
    connect::resolve(ids(), draft, Duration::from_secs(30), None, &inherited).await
}

async fn open(mode: &str, era: ProtocolEra, log: &Log) -> Result<Box<Connected>, McpError> {
    let store = Memory::default();
    let resolved = target(&draft(mode, era)).await?;
    let Outcome::NeedsApproval(ticket) =
        connect::connect(&store, resolved, "1.0.0-test", log.sink()).await?
    else {
        panic!("an unapproved server must not start");
    };
    match connect::approve(&store, *ticket, false, "1.0.0-test", log.sink()).await? {
        Outcome::Connected(connected) => Ok(connected),
        Outcome::NeedsApproval(_) => panic!("approval was not used"),
    }
}

#[cfg(windows)]
fn environment(target: &connect::Target) -> &BTreeMap<String, String> {
    match &target.endpoint {
        connect::Endpoint::Stdio(launch) => &launch.environment,
        connect::Endpoint::Http { .. } => panic!("not a local server"),
    }
}

fn call(name: &str) -> Map<String, Value> {
    Map::from_iter([("name".to_owned(), json!(name))])
}

fn alive(pid: u64) -> bool {
    if cfg!(windows) {
        let out = std::process::Command::new("tasklist")
            .args(["/FI", &format!("PID eq {pid}"), "/NH", "/FO", "CSV"])
            .output()
            .expect("tasklist");
        String::from_utf8_lossy(&out.stdout).contains(&format!("\"{pid}\""))
    } else {
        // Not `kill -0`: that also succeeds for a zombie.
        let out = std::process::Command::new("ps")
            .args(["-o", "stat=", "-p", &pid.to_string()])
            .output()
            .expect("ps");
        let state = String::from_utf8_lossy(&out.stdout);
        !state.trim().is_empty() && !state.trim().starts_with('Z')
    }
}

async fn gone(pid: u64) -> bool {
    for _ in 0..100 {
        if !alive(pid) {
            return true;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    false
}

#[tokio::test]
async fn legacy_session_keeps_secrets_out_of_diagnostics() {
    let log = Log::default();
    let connected = open("noisy", ProtocolEra::Legacy, &log).await.unwrap();
    assert_eq!(connected.negotiation.era, NegotiatedEra::Legacy);
    let session = &connected.session;

    let result = session
        .request("tools/call", call("echo"), Some(json!(777)), None)
        .await
        .unwrap();
    // The caller gets the real value; only diagnostic copies are cleaned.
    assert_eq!(result["content"][0]["text"], SECRET);
    assert_eq!(result["foo"], "bar");
    assert_eq!(result["parentLeaked"], false);
    let args = result["args"].as_array().unwrap();
    assert!(args.contains(&json!("quote\"value")) && args.contains(&json!("&")));

    let asked = session
        .request("tools/call", call("ask"), None, None)
        .await
        .unwrap();
    assert_eq!(asked["clientErrorCode"], -32601);

    log.until(|log| !log.console().is_empty()).await;
    assert!(!log.warnings().is_empty());
    assert!(!format!("{:?}", log.all()).contains(SECRET));
    assert!(log.all().iter().any(|e| matches!(e, Event::Frame(f)
        if f.id == Some(json!(777)) && f.raw_json.contains("x-wire-extension"))));

    let reused = session
        .request("tools/call", call("echo"), Some(json!(777)), None)
        .await;
    assert_eq!(reused.unwrap_err().code, Some(Code::InvalidParams));
    let late = session
        .request(
            "tools/call",
            call("never"),
            None,
            Some(Duration::from_millis(50)),
        )
        .await;
    assert_eq!(late.unwrap_err().message, "MCP request timed out.");
    session.close().await.unwrap();
    session.close().await.unwrap();
    assert!(matches!(
        log.all().last(),
        Some(Event::Status(ConnectionStatus::Disconnected {
            failure: None
        }))
    ));
}

#[tokio::test]
async fn modern_session_sends_metadata_and_replays_nothing() {
    let log = Log::default();
    let connected = open("basic", ProtocolEra::Modern, &log).await.unwrap();
    assert_eq!(connected.negotiation.era, NegotiatedEra::Modern);
    let result = connected
        .session
        .request("tools/call", call("needs-input"), None, None)
        .await
        .unwrap();
    assert_eq!(result["resultType"], "input_required");
    assert_eq!(result["methods"], json!(["server/discover", "tools/call"]));
    let meta = &result["observedMeta"];
    assert_eq!(
        meta["io.modelcontextprotocol/protocolVersion"],
        "2026-07-28"
    );
    assert_eq!(
        meta["io.modelcontextprotocol/clientInfo"]["name"],
        "API Caffeine"
    );
    connected.session.close().await.unwrap();
}

#[tokio::test]
async fn auto_falls_back_and_an_unknown_version_is_refused() {
    let log = Log::default();
    let connected = open("legacy-only", ProtocolEra::Auto, &log).await.unwrap();
    assert_eq!(connected.negotiation.era, NegotiatedEra::Legacy);
    connected.session.close().await.unwrap();

    let refused = open("old", ProtocolEra::Legacy, &Log::default()).await;
    assert_eq!(
        refused.err().and_then(|e| e.code),
        Some(Code::ProtocolVersionUnsupported)
    );
}

#[tokio::test]
async fn a_crash_fails_the_call_with_clean_details() {
    let log = Log::default();
    let connected = open("crash", ProtocolEra::Legacy, &log).await.unwrap();
    let failure = connected
        .session
        .request("tools/call", call("echo"), None, None)
        .await
        .unwrap_err();
    assert_eq!(failure.exit_code, Some(7));
    let tail = failure.stderr_tail.unwrap();
    assert!(tail.contains("crash") && !tail.contains(SECRET), "{tail}");
    connected.session.close().await.unwrap();
}

#[tokio::test]
async fn close_cancels_calls_and_stops_a_stubborn_server() {
    let connected = open("hang", ProtocolEra::Legacy, &Log::default())
        .await
        .unwrap();
    let session = &connected.session;
    let started = Instant::now();
    let (pending, closed) = tokio::join!(
        session.request("tools/call", call("never"), None, None),
        async {
            tokio::time::sleep(Duration::from_millis(100)).await;
            session.close().await
        }
    );
    closed.unwrap();
    assert!(pending.is_err());
    assert!(started.elapsed() < Duration::from_secs(5));
}

#[tokio::test]
async fn close_and_crash_take_the_whole_process_tree() {
    let log = Log::default();
    let connected = open("basic", ProtocolEra::Legacy, &log).await.unwrap();
    let child = connected
        .session
        .request("tools/call", call("spawn-child"), None, None)
        .await
        .unwrap()["pid"]
        .as_u64()
        .unwrap();
    assert!(alive(child));
    connected.session.close().await.unwrap();
    assert!(gone(child).await, "the server's child outlived close");

    let log = Log::default();
    let connected = open("basic", ProtocolEra::Legacy, &log).await.unwrap();
    let failure = connected
        .session
        .request("tools/call", call("exit-leaving-child"), None, None)
        .await
        .unwrap_err();
    assert_eq!(failure.exit_code, Some(3));
    let child: u64 = log
        .console()
        .iter()
        .find_map(|line| line.strip_prefix("child "))
        .unwrap()
        .parse()
        .unwrap();
    connected.session.close().await.unwrap();
    assert!(gone(child).await, "the server's child outlived its crash");
}

/// Where the copy of this test binary that plays the app writes the process IDs.
const HARD_KILL_REPORT: &str = "API_CAFFEINE_TEST_HARD_KILL_REPORT";

/// The app is killed and cleans up nothing. The server ignores the end of its input, so
/// only the job object (Windows) or the watchdog (macOS, Linux) can end it.
#[tokio::test]
async fn a_hard_kill_of_the_app_takes_the_whole_process_tree() {
    if let Some(report) = std::env::var_os(HARD_KILL_REPORT) {
        return play_the_app(report.into()).await;
    }
    let folder = tempfile::tempdir().unwrap();
    let report = folder.path().join("pids");
    let mut app = std::process::Command::new(std::env::current_exe().unwrap())
        .args([
            "--exact",
            "a_hard_kill_of_the_app_takes_the_whole_process_tree",
        ])
        .env(HARD_KILL_REPORT, &report)
        .stdout(std::process::Stdio::null())
        .spawn()
        .unwrap();
    let deadline = Instant::now() + Duration::from_secs(30);
    let pids: Vec<u64> = loop {
        let text = std::fs::read_to_string(&report).unwrap_or_default();
        if let Some(line) = text.strip_suffix('\n') {
            break line.split(' ').map(|pid| pid.parse().unwrap()).collect();
        }
        assert!(Instant::now() < deadline, "the server never started");
        assert!(app.try_wait().unwrap().is_none(), "the app ended early");
        tokio::time::sleep(Duration::from_millis(50)).await;
    };
    let [server, child] = pids[..] else {
        panic!("expected two process IDs: {pids:?}");
    };
    assert!(alive(server) && alive(child));

    app.kill().unwrap(); // SIGKILL or TerminateProcess
    app.wait().unwrap();
    let (server_gone, child_gone) = (gone(server).await, gone(child).await);
    if cfg!(unix) {
        // Leave nothing behind when the test fails.
        for pid in [server, child] {
            let _ = std::process::Command::new("kill")
                .args(["-9", &pid.to_string()])
                .stderr(std::process::Stdio::null())
                .status();
        }
    }
    assert!(server_gone, "the server outlived the app");
    assert!(child_gone, "the server's child outlived the app");
}

async fn play_the_app(report: PathBuf) {
    let connected = open("hang", ProtocolEra::Legacy, &Log::default())
        .await
        .unwrap();
    let pids = connected
        .session
        .request("tools/call", call("spawn-child"), None, None)
        .await
        .unwrap();
    std::fs::write(report, format!("{} {}\n", pids["serverPid"], pids["pid"])).unwrap();
    // Longer than the test waits; it kills this process long before.
    tokio::time::sleep(Duration::from_secs(60)).await;
}

#[tokio::test]
async fn startup_output_reaches_the_monitor_redacted() {
    let log = Log::default();
    let connected = open("startup", ProtocolEra::Legacy, &log).await.unwrap();
    log.until(|log| !log.console().is_empty() && !log.warnings().is_empty())
        .await;
    assert!(log.console()[0].contains("[REDACTED]"));
    assert!(log.warnings()[0].contains("[REDACTED]"));
    assert!(!format!("{:?}", log.all()).contains(SECRET));
    connected.session.close().await.unwrap();
}

#[tokio::test]
async fn large_results_pass_and_an_oversized_frame_disconnects() {
    let connected = open("basic", ProtocolEra::Legacy, &Log::default())
        .await
        .unwrap();
    let big = connected
        .session
        .request("tools/call", call("binary-20-mib"), None, None)
        .await
        .unwrap();
    assert!(big["content"][0]["data"].as_str().unwrap().len() > 27_000_000);
    let failure = connected
        .session
        .request("tools/call", call("oversized-frame"), None, None)
        .await
        .unwrap_err();
    assert_eq!(failure.code, Some(Code::Unreachable));
    connected.session.close().await.unwrap();
}

#[tokio::test]
async fn remembered_approval_holds_until_the_launch_changes() {
    let store = Memory::default();
    let server = draft("basic", ProtocolEra::Legacy);
    let first = target(&server).await.unwrap();
    let Outcome::NeedsApproval(ticket) =
        connect::connect(&store, first, "t", Log::default().sink())
            .await
            .unwrap()
    else {
        panic!("expected a ticket");
    };
    let Outcome::Connected(connected) =
        connect::approve(&store, *ticket, true, "t", Log::default().sink())
            .await
            .unwrap()
    else {
        panic!("expected a session");
    };
    assert!(connected.remember_failure.is_none());
    connected.session.close().await.unwrap();

    let again = target(&server).await.unwrap();
    let outcome = connect::connect(&store, again, "t", Log::default().sink())
        .await
        .unwrap();
    let Outcome::Connected(connected) = outcome else {
        panic!("the approval was not remembered");
    };
    connected.session.close().await.unwrap();

    let mut changed = server.clone();
    changed.env.insert("FOO".into(), "other".into());
    let changed = target(&changed).await.unwrap();
    let Outcome::NeedsApproval(ticket) =
        connect::connect(&store, changed, "t", Log::default().sink())
            .await
            .unwrap()
    else {
        panic!("a changed launch must ask again");
    };
    assert_eq!(ticket.changed_fields, ["env.FOO"]);
}

#[cfg(windows)]
#[tokio::test]
async fn inherited_names_are_upper_case_as_in_dart() {
    let mut inherited: BTreeMap<String, String> = std::env::vars()
        .map(|(key, value)| (key.to_uppercase(), value))
        .collect();
    let root = inherited.remove("SYSTEMROOT").unwrap();
    inherited.insert("SystemRoot".into(), root);
    let server = draft("basic", ProtocolEra::Legacy);
    let resolved = connect::resolve(ids(), &server, Duration::from_secs(30), None, &inherited)
        .await
        .unwrap();
    assert!(environment(&resolved).contains_key("SYSTEMROOT"));
    assert!(!environment(&resolved).contains_key("SystemRoot"));
}

#[tokio::test]
async fn launch_problems_are_reported_without_details() {
    let mut missing = draft("basic", ProtocolEra::Legacy);
    missing.command = Some("no-such-program-4f1c".into());
    let failure = target(&missing).await.err().unwrap();
    assert_eq!(failure.message, "Executable not found.");

    let mut nowhere = draft("basic", ProtocolEra::Legacy);
    nowhere.cwd = Some("no-such-directory-4f1c".into());
    let failure = target(&nowhere).await.err().unwrap();
    assert_eq!(failure.message, "Working directory not found.");

    let mut unset = draft("basic", ProtocolEra::Legacy);
    unset.env.insert("MCP_TEST_SECRET".into(), String::new());
    let failure = target(&unset).await.err().unwrap();
    assert_eq!(
        failure.message,
        "Set the missing device secret \"env.MCP_TEST_SECRET\" before connecting."
    );
}

/// A folder laid out as npm does it: `probe` for POSIX shells next to `probe.cmd`.
#[cfg(windows)]
struct Shims(PathBuf);

#[cfg(windows)]
impl Shims {
    fn new(name: &str) -> Shims {
        // The space is on purpose: `C:\Program Files\nodejs` has one.
        let dir =
            std::env::temp_dir().join(format!("caffeine shims {name} {}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let peer = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/mcp_peer.mjs");
        std::fs::write(dir.join("probe"), "#!/bin/sh\nexit 1\n").unwrap();
        std::fs::write(
            dir.join("probe.cmd"),
            format!(
                "@ECHO OFF\r\nSETLOCAL\r\nSET \"PEER={}\"\r\n\"node\" \"%PEER%\" %*\r\n",
                peer.display()
            ),
        )
        .unwrap();
        Shims(dir)
    }

    fn draft(&self, command: &str, args: &[&str]) -> ServerDraft {
        let mut draft = draft("noisy", ProtocolEra::Legacy);
        draft.command = Some(command.into());
        draft.args = std::iter::once("--fixture=noisy")
            .chain(args.iter().copied())
            .map(String::from)
            .collect();
        let path = std::env::var("PATH").unwrap();
        draft
            .env
            .insert("PATH".into(), format!("{};{path}", self.0.display()));
        draft
    }
}

#[cfg(windows)]
impl Drop for Shims {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[cfg(windows)]
async fn open_draft(draft: &ServerDraft, log: &Log) -> Result<Box<Connected>, McpError> {
    let store = Memory::default();
    let Outcome::NeedsApproval(ticket) =
        connect::connect(&store, target(draft).await?, "1.0.0-test", log.sink()).await?
    else {
        panic!("an unapproved server must not start");
    };
    match connect::approve(&store, *ticket, false, "1.0.0-test", log.sink()).await? {
        Outcome::Connected(connected) => Ok(connected),
        Outcome::NeedsApproval(_) => panic!("approval was not used"),
    }
}

#[cfg(windows)]
#[tokio::test]
async fn a_bare_name_finds_the_windows_shim_and_not_the_shell_script() {
    let shims = Shims::new("resolve");
    for command in [
        "probe".to_owned(),
        shims.0.join("probe").display().to_string(),
    ] {
        let resolved = target(&shims.draft(&command, &[])).await.unwrap();
        let connect::Endpoint::Stdio(launch) = &resolved.endpoint else {
            panic!("not a local server");
        };
        assert!(
            launch.executable.ends_with("probe.cmd"),
            "{}",
            launch.executable
        );
    }
    // A file that only exists without an ending is still found.
    std::fs::remove_file(shims.0.join("probe.cmd")).unwrap();
    assert!(target(&shims.draft("probe", &[])).await.is_ok());
}

/// The safety gate for `.cmd` files: `cmd.exe` parses their command line, so every
/// argument has to arrive unchanged and none may start another command.
#[cfg(windows)]
#[tokio::test]
async fn arguments_reach_a_windows_shim_unchanged() {
    let shims = Shims::new("arguments");
    let canary = shims.0.join("canary.txt");
    let inject = [
        format!("\" & echo x> \"{}\" & \"", canary.display()),
        format!("& echo x> \"{}\"", canary.display()),
        format!("\"&echo x>\"{}\"", canary.display()),
        format!("%COMSPEC:~0,0%\"&echo x>{}&", canary.display()),
    ];
    let mut args = vec![
        "with spaces",
        "",
        "&",
        "|",
        "^",
        "^^&",
        "<in",
        ">out",
        "(a)",
        "a,b;c=d",
        "quote\"value",
        "\"quoted\"",
        "\"\"",
        "%PATH%",
        "%",
        "%%",
        "100%",
        "%~dp0",
        "%*",
        "%1",
        "!PATH!",
        "!",
        "C:\\dir\\",
        "C:\\my dir\\",
        "\\\\server\\share",
        "a\\\"b",
        "\\",
        "\ttab",
        "'single'",
        "`tick`",
        "日本語",
        "مرحبا",
        "é😀",
        "{\"a\": [1, \"b c\"]}",
        "-y",
        "@scope/package@1.2.3",
        "*",
        "?",
    ];
    args.extend(inject.iter().map(String::as_str));
    let log = Log::default();
    let connected = open_draft(&shims.draft("probe", &args), &log)
        .await
        .unwrap();
    let result = connected
        .session
        .request("tools/call", call("echo"), None, None)
        .await
        .unwrap();
    let got: Vec<&str> = result["args"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a.as_str().unwrap())
        .collect();
    connected.session.close().await.unwrap();
    assert_eq!(got[1..], args[..]);
    assert!(!canary.exists(), "an argument ran as a command");
}

#[cfg(windows)]
#[tokio::test]
async fn an_argument_a_shim_cannot_carry_is_refused_clearly() {
    let shims = Shims::new("refused");
    for bad in ["two\nlines", "two\r\nlines"] {
        let error = open_draft(&shims.draft("probe", &[bad]), &Log::default())
            .await
            .err()
            .expect("must not start");
        assert_eq!(
            error.message,
            "A Windows script (.cmd or .bat) cannot take an argument with a line break."
        );
    }
}

#[cfg(windows)]
#[tokio::test]
async fn closing_a_shim_takes_the_server_behind_it_too() {
    let shims = Shims::new("tree");
    let mut server = shims.draft("probe", &[]);
    server.args = vec!["--fixture=basic".into()];
    let connected = open_draft(&server, &Log::default()).await.unwrap();
    let child = connected
        .session
        .request("tools/call", call("spawn-child"), None, None)
        .await
        .unwrap()["pid"]
        .as_u64()
        .unwrap();
    assert!(alive(child));
    connected.session.close().await.unwrap();
    assert!(gone(child).await, "the server's child outlived close");
}
