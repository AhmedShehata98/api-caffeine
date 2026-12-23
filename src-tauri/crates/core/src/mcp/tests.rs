//! The expected values come from the Dart app (`flutter/test/migration/slice8a_mcp_fixtures_test.dart`).

use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;

use serde_json::{Value, json};

use super::diagnostics::DiagnosticBody;
use super::error::McpError;
use super::model::ServerDraft;
use super::proxy;
use super::sanitizer::Sanitizer;
use super::sse::SseParser;
use super::trust::{LaunchSnapshot, Owner};
use super::{approval, secrets, trust, validator};
use crate::failure::Failure;
use crate::secrets::SecretStore;

fn fixtures() -> Value {
    serde_json::from_str(include_str!(
        "../../../../../migration/fixtures/mcp_8a.json"
    ))
    .unwrap()
}

fn text(value: &Value) -> String {
    value.as_str().unwrap().to_owned()
}

fn snapshot(value: &Value) -> LaunchSnapshot {
    LaunchSnapshot {
        command: text(&value["command"]),
        executable: text(&value["executable"]),
        cwd: text(&value["cwd"]),
        args: serde_json::from_value(value["args"].clone()).unwrap(),
        environment: serde_json::from_value(value["environment"].clone()).unwrap(),
    }
}

const OWNER: Owner = Owner {
    user_id: "u-1",
    project_id: "p-1",
    server_id: "s-1",
};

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

#[test]
fn drafts_validate_as_in_dart() {
    for case in fixtures()["drafts"].as_array().unwrap() {
        let draft: ServerDraft = serde_json::from_value(case["input"].clone()).unwrap();
        let confirmed: Vec<String> = serde_json::from_value(case["confirmed"].clone()).unwrap();
        let got = match validator::validate(&draft, &confirmed) {
            Ok(draft) => json!({ "ok": draft }),
            Err(failure) => json!({ "error": failure.message() }),
        };
        let want = match case.get("ok") {
            Some(ok) => json!({ "ok": ok }),
            None => json!({ "error": case["error"] }),
        };
        assert_eq!(got, want, "{}", case["input"]);
    }
}

#[test]
fn digests_match_dart_byte_for_byte() {
    let all = fixtures()["trust"].clone();
    let key: [u8; 32] = serde_json::from_value(all["key"].clone()).unwrap();
    let cases = all["cases"].as_array().unwrap();
    let first = trust::digest(&key, &OWNER, &snapshot(&cases[0]["snapshot"]));
    for case in cases {
        let record = trust::digest(&key, &OWNER, &snapshot(&case["snapshot"]));
        assert_eq!(json!(record), case["record"]);
        assert_eq!(
            json!(trust::compare(Some(&first), &record).changed_fields),
            case["againstFirst"]
        );
    }
}

#[test]
fn approval_holds_until_a_launch_field_changes() {
    let store = Memory::default();
    let cases = fixtures()["trust"]["cases"].clone();
    let launch = snapshot(&cases[0]["snapshot"]);
    assert!(!trust::check(&store, &OWNER, &launch).unwrap().approved);
    trust::approve(&store, &OWNER, &launch).unwrap();
    assert!(trust::check(&store, &OWNER, &launch).unwrap().approved);

    let changed = snapshot(&cases[2]["snapshot"]);
    let check = trust::check(&store, &OWNER, &changed).unwrap();
    assert!(!check.approved);
    assert_eq!(check.changed_fields, ["args", "env.A", "env.C"]);

    // Without the device key, a leftover record approves nothing.
    store.remove("mcp-trust-key:u-1").unwrap();
    assert!(!trust::check(&store, &OWNER, &launch).unwrap().approved);

    trust::approve(&store, &OWNER, &launch).unwrap();
    trust::clear(&store, &OWNER).unwrap();
    assert!(!trust::check(&store, &OWNER, &launch).unwrap().approved);
}

#[test]
fn server_secrets_are_kept_under_the_flutter_key() {
    let store = Memory::default();
    let values = BTreeMap::from([("env.T".to_owned(), "v".to_owned())]);
    secrets::write(&store, "u-1", "s-1", &values).unwrap();
    assert!(store.get("mcp-server-secrets:u-1:s-1").unwrap().is_some());
    assert_eq!(secrets::read(&store, "u-1", "s-1").unwrap(), values);
    secrets::write(&store, "u-1", "s-1", &BTreeMap::new()).unwrap();
    assert!(secrets::read(&store, "u-1", "s-1").unwrap().is_empty());
    assert!(secrets::read(&store, "u-1", "a:b").is_err());
}

#[test]
fn text_is_masked_as_in_dart() {
    let masks = fixtures()["masks"].clone();
    let draft: ServerDraft = serde_json::from_value(masks["server"].clone()).unwrap();
    for case in masks["cases"].as_array().unwrap() {
        assert_eq!(
            approval::mask(&draft, case["text"].as_str().unwrap()),
            text(&case["result"])
        );
    }
}

fn redaction() -> Value {
    serde_json::from_str(include_str!(
        "../../../../../migration/fixtures/mcp_8b.json"
    ))
    .unwrap()
}

#[test]
fn text_frames_and_headers_are_redacted_as_in_dart() {
    let all = redaction();
    let secrets: Vec<String> = serde_json::from_value(all["secrets"].clone()).unwrap();
    for case in all["texts"].as_array().unwrap() {
        let got = Sanitizer::new(&secrets).text(case["text"].as_str().unwrap());
        assert_eq!(got, text(&case["result"]), "{}", case["text"]);
    }
    for case in all["frames"].as_array().unwrap() {
        let (got, redacted) = Sanitizer::new(&secrets).frame(case["wire"].as_str().unwrap());
        assert_eq!(
            json!([got, redacted]),
            json!([case["result"], case["redacted"]])
        );
    }
    for case in all["headers"].as_array().unwrap() {
        let headers = serde_json::from_value(case["headers"].clone()).unwrap();
        let got = Sanitizer::new(&secrets).headers(&headers);
        assert_eq!(json!(got), case["result"], "{}", case["headers"]);
    }
}

#[test]
fn rpc_errors_map_as_in_dart() {
    let all = redaction();
    let secrets: Vec<String> = serde_json::from_value(all["secrets"].clone()).unwrap();
    let sanitizer = Sanitizer::new(&secrets);
    for case in all["errors"].as_array().unwrap() {
        let got = McpError::rpc(
            case["code"].as_i64().unwrap(),
            case["message"].as_str().unwrap(),
            Some(&case["data"]),
            case["method"].as_str().unwrap(),
            &sanitizer,
        );
        assert_eq!(
            json!({"message": got.message, "code": got.code, "supported": got.supported_versions}),
            case["result"],
            "{case}"
        );
    }
}

fn http_fixtures() -> Value {
    serde_json::from_str(include_str!(
        "../../../../../migration/fixtures/mcp_8c.json"
    ))
    .unwrap()
}

#[test]
fn sse_streams_parse_as_in_dart() {
    for case in http_fixtures()["sse"].as_array().unwrap() {
        let mut parser = SseParser::new(case["limit"].as_u64().unwrap() as usize);
        let step = case["step"].as_u64().unwrap() as usize;
        let mut events = Vec::new();
        let mut end = "ok";
        'wire: for chunk in case["wire"].as_str().unwrap().as_bytes().chunks(step) {
            let mut input = chunk;
            loop {
                match parser.next(&mut input) {
                    Ok(Some(e)) => events.push(
                        json!({"data": e.data, "id": e.id, "retry": e.retry_ms, "type": e.kind}),
                    ),
                    Ok(None) => break,
                    Err(_) => {
                        end = "malformed";
                        break 'wire;
                    }
                }
            }
        }
        if end == "ok" && parser.incomplete() {
            end = "incomplete";
        }
        assert_eq!(
            json!([events, end]),
            json!([case["events"], case["end"]]),
            "{}",
            case["wire"]
        );
    }
}

#[test]
fn proxies_are_chosen_as_in_dart() {
    for case in http_fixtures()["proxies"].as_array().unwrap() {
        let target = url::Url::parse(case["target"].as_str().unwrap()).unwrap();
        let environment = serde_json::from_value(case["environment"].clone()).unwrap();
        let got = match proxy::resolve(&target, case["settings"].as_str(), &environment) {
            Ok(None) => Value::Null,
            Ok(Some(p)) => json!(format!(
                "{}://{}{}@{}:{}",
                p.scheme(),
                p.username(),
                p.password().map(|w| format!(":{w}")).unwrap_or_default(),
                p.host_str().unwrap(),
                p.port_or_known_default().unwrap()
            )),
            Err(failure) => json!(failure.message),
        };
        assert_eq!(got, case["result"], "{case}");
    }
}

#[test]
fn http_statuses_map_as_in_dart() {
    let all = http_fixtures();
    let now =
        std::time::UNIX_EPOCH + std::time::Duration::from_millis(all["now"].as_u64().unwrap());
    for case in all["statuses"].as_array().unwrap() {
        let status = case["status"].as_u64().unwrap() as u16;
        let got = McpError::http_at(status, case["retryAfter"].as_str(), now);
        let mut want = case["result"].clone();
        if case["retryAfter"] == "Monday, 21-Dec-26 12:01:00 GMT" {
            // Dart reads the year as 26 and gets zero (BUGS.md B24).
            assert_eq!(want["retryMs"], 0);
            want["retryMs"] = json!(60_000);
        }
        assert_eq!(
            json!({"message": got.message, "code": got.code, "retryMs": got.retry_after_ms}),
            want,
            "{case}"
        );
    }
}

#[test]
fn captured_bodies_are_cut_as_in_dart() {
    for case in http_fixtures()["bodies"].as_array().unwrap() {
        let mut body = DiagnosticBody::new(case["limit"].as_u64().unwrap() as usize);
        for part in case["parts"].as_array().unwrap() {
            body.add(part.as_str().unwrap());
        }
        assert_eq!(
            json!([body.text, body.truncated]),
            json!([case["text"], case["truncated"]]),
            "{case}"
        );
    }
}
