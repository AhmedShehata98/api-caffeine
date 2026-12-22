//! Schema forms, output checks and tool results against what the Dart app produced
//! (`test/migration/slice8e_mcp_tools_fixtures_test.dart`).

use api_caffeine_core::mcp::error::McpError;
use api_caffeine_core::mcp::schema::{self, ArgumentsError};
use api_caffeine_core::mcp::tools::{self, Tool};
use serde_json::{Map, Value, json};

fn fixtures() -> Value {
    serde_json::from_str(include_str!(
        "../../../../../migration/fixtures/mcp_8e.json"
    ))
    .unwrap()
}

#[test]
fn plans_match_dart() {
    let fixtures = fixtures();
    let cases = fixtures["plans"].as_array().unwrap();
    assert!(cases.len() > 40);
    for case in cases {
        let got = serde_json::to_value(schema::plan(&case["schema"])).unwrap();
        assert_eq!(got, case["plan"], "{}", case["schema"]);
    }
}

#[test]
fn arguments_match_dart() {
    let fixtures = fixtures();
    for case in fixtures["arguments"].as_array().unwrap() {
        let expected = &case["result"];
        let Ok(spec) = schema::build(&case["schema"]) else {
            assert_eq!(expected, &json!({"plan": "raw"}));
            continue;
        };
        let got = match schema::arguments(&spec, &case["input"], case["coerce"].as_bool().unwrap())
        {
            Ok(map) => json!({"ok": map}),
            Err(ArgumentsError::Fields(errors)) => json!({"fields": errors.into_map()}),
            Err(other) => {
                let error = other.into_mcp();
                json!({"error": error.message, "code": error.code})
            }
        };
        assert_eq!(&got, expected, "{} <- {}", case["schema"], case["input"]);
    }
}

#[test]
fn restored_values_match_dart() {
    let fixtures = fixtures();
    for case in fixtures["restores"].as_array().unwrap() {
        let spec = schema::build(&case["schema"]).unwrap();
        assert_eq!(
            schema::restore(&spec, &case["value"]),
            case["restored"],
            "{}",
            case["value"]
        );
    }
}

#[test]
fn output_checks_match_dart() {
    let fixtures = fixtures();
    for case in fixtures["diagnostics"].as_array().unwrap() {
        let schema = Some(&case["schema"]).filter(|s| !s.is_null());
        let got = schema::diagnose_output(
            schema,
            &case["structured"],
            case["present"].as_bool().unwrap(),
            case["complete"].as_bool().unwrap(),
        );
        assert_eq!(
            serde_json::to_value(got).unwrap(),
            case["result"],
            "{}",
            case["structured"]
        );
    }
}

fn error_json(error: &McpError) -> Value {
    let code = serde_json::to_value(error.code).unwrap();
    json!({"message": error.message, "code": code})
}

#[test]
fn tool_results_match_dart() {
    let fixtures = fixtures();
    for case in fixtures["calls"].as_array().unwrap() {
        let raw: Map<String, Value> = case["raw"].as_object().unwrap().clone();
        let got = match tools::decode_call(raw, None) {
            Ok(call) => json!({"ok": {
                "resultType": serde_json::to_value(call.result_type).unwrap(),
                "isError": call.is_error,
                "hasStructuredContent": call.has_structured_content,
                "notice": call.notice,
                "content": call.content,
            }}),
            Err(error) => json!({"error": error_json(&error)}),
        };
        assert_eq!(got, case["result"], "{}", case["raw"]);
    }
}

#[tokio::test]
async fn tool_lists_match_dart() {
    let fixtures = fixtures();
    for case in fixtures["lists"].as_array().unwrap() {
        let pages = case["pages"].as_array().unwrap().clone();
        let mut sent: Vec<Value> = Vec::new();
        let mut index = 0;
        let result = tools::paged::<Tool, _, _>("tools", |params| {
            sent.push(Value::Object(params));
            let page = pages[index.min(pages.len() - 1)]
                .as_object()
                .unwrap()
                .clone();
            index += 1;
            async move { Ok(page) }
        })
        .await
        .and_then(tools::unique_names);
        let got = match result {
            Ok(list) => json!({"ok": list}),
            Err(error) => json!({"error": error_json(&error)}),
        };
        assert_eq!(got, case["result"], "{pages:?}");
        assert_eq!(Value::Array(sent), case["params"], "{pages:?}");
    }
}

#[test]
fn previews_match_dart() {
    use api_caffeine_core::mcp::preview;
    use api_caffeine_core::mcp::tools::ResourceContents;
    use base64::Engine;

    let fixtures = fixtures();
    for case in fixtures["previews"].as_array().unwrap() {
        let mut given = case["contents"].clone();
        let expected = &case["result"];
        // A large blob is not stored: rebuild it from the size Dart reported.
        if given.get("fill").is_some() {
            let size = expected["byteLength"].as_u64().unwrap() as usize;
            given["blob"] = base64::engine::general_purpose::STANDARD
                .encode(vec![0u8; size])
                .into();
        }
        let contents: ResourceContents = serde_json::from_value(given).unwrap();
        let got = preview::prepare(&contents).unwrap();
        assert_eq!(
            json!({
                "text": got.text,
                "json": got.json,
                "byteLength": got.byte_length,
                "notice": got.notice,
                "image": got.image,
            }),
            *expected,
            "{}",
            case["contents"]
        );
    }
}
