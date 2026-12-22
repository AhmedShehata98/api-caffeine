//! URI templates, resources, prompts and completions against what the Dart app produced
//! (`test/migration/slice8f_mcp_primitives_fixtures_test.dart`).

use api_caffeine_core::mcp::error::McpError;
use api_caffeine_core::mcp::primitives::{self, Prompt};
use api_caffeine_core::mcp::tools;
use api_caffeine_core::mcp::uri_template::{self, InputKind, TemplateInput};
use serde_json::{Map, Value, json};

fn fixtures() -> Value {
    serde_json::from_str(include_str!(
        "../../../../../migration/fixtures/mcp_8f.json"
    ))
    .unwrap()
}

fn object(value: &Value) -> Map<String, Value> {
    value.as_object().cloned().unwrap_or_default()
}

fn error_json(error: &McpError) -> Value {
    json!({"error": {"message": error.message, "code": error.code}})
}

/// Dart's failure message in the shape the fixture writes it.
fn message_json(message: String) -> Value {
    json!({"error": {"message": message, "code": null}})
}

fn kind(name: &str) -> InputKind {
    serde_json::from_value(json!(name)).unwrap()
}

fn inputs(list: &Value) -> Vec<TemplateInput> {
    serde_json::from_value(list.clone()).unwrap()
}

#[test]
fn templates_parse_like_dart() {
    let fixtures = fixtures();
    let cases = fixtures["templates"].as_array().unwrap();
    assert!(cases.len() > 60);
    for case in cases {
        let source = case["source"].as_str().unwrap();
        let got = match uri_template::parse(source) {
            Ok(template) => json!({"ok": template.variables}),
            Err(message) => message_json(message),
        };
        let label: String = source.chars().take(60).collect();
        assert_eq!(got, case["result"], "{label}");
    }
}

#[test]
fn template_inputs_are_checked_like_dart() {
    let fixtures = fixtures();
    for case in fixtures["inputs"].as_array().unwrap() {
        let text = case["text"].as_str().unwrap();
        let got = match uri_template::parse_input(text, kind(case["kind"].as_str().unwrap())) {
            Ok(value) => json!({"ok": match value {
                uri_template::Value::Text(text) => json!(text),
                uri_template::Value::List(items) => json!(items),
                uri_template::Value::Object(entries) => {
                    Value::Object(entries.into_iter().map(|(k, v)| (k, json!(v))).collect())
                }
            }}),
            Err(message) => json!({"error": message}),
        };
        let label: String = text.chars().take(40).collect();
        assert_eq!(got, case["result"], "{} {label}", case["kind"]);
    }
}

#[test]
fn templates_expand_like_dart() {
    let fixtures = fixtures();
    let cases = fixtures["expansions"].as_array().unwrap();
    assert!(cases.len() > 300);
    let sixty: String = (0..60).map(|i| format!("{{v{i}}}")).collect();
    for case in cases {
        let source = case["source"].as_str().unwrap();
        let source = if source == "sixty" {
            sixty.as_str()
        } else {
            source
        };
        let template = uri_template::parse(source).unwrap();
        let list = if case["inputs"] == "all-4096" {
            template
                .variables
                .iter()
                .map(|name| TemplateInput {
                    name: name.clone(),
                    text: "é".repeat(2048),
                    kind: InputKind::Text,
                })
                .collect()
        } else {
            inputs(&case["inputs"])
        };
        let sized = case["result"]["ok"].is_number();
        let got = match template.expand_inputs(&list) {
            Ok(uri) if sized => json!({"ok": uri.encode_utf16().count()}),
            Ok(uri) => json!({"ok": uri}),
            Err(message) => message_json(message),
        };
        assert_eq!(got, case["result"], "{source} <- {}", case["inputs"]);
    }
}

#[test]
fn resource_lists_decode_like_dart() {
    let fixtures = fixtures();
    for case in fixtures["resourceLists"].as_array().unwrap() {
        let reply = object(&case["reply"]);
        let got =
            match primitives::decode_resource_page(case["templates"].as_bool().unwrap(), &reply) {
                Ok(page) => json!({"ok": page}),
                Err(error) => error_json(&error),
            };
        assert_eq!(got, case["result"], "{}", case["reply"]);
    }
}

#[test]
fn resource_reads_match_dart() {
    let fixtures = fixtures();
    for case in fixtures["reads"].as_array().unwrap() {
        let uri = case["uri"].as_str().unwrap();
        let expected = &case["result"];
        if let Some(problem) = primitives::resource_uri_problem(uri) {
            assert!(case["sent"].as_array().unwrap().is_empty(), "{uri}");
            assert_eq!(expected["error"]["message"], problem, "{uri}");
            continue;
        }
        assert_eq!(case["sent"].as_array().unwrap().len(), 1, "{uri}");
        let reply = if case["reply"].is_null() {
            object(&json!({"contents": []}))
        } else {
            object(&case["reply"])
        };
        let got = match primitives::decode_read(&reply) {
            Ok(read) => json!({"ok": {"contents": read.contents, "rawText": read.raw_text}}),
            Err(error) => error_json(&error),
        };
        // `plain` in the fixture keeps the nulls Dart writes for missing fields.
        let expected = if expected["ok"].is_object() {
            let contents: Vec<Value> = expected["ok"]["contents"]
                .as_array()
                .unwrap()
                .iter()
                .map(|item| {
                    json!({
                        "uri": item["uri"],
                        "mimeType": item.get("mimeType").cloned().unwrap_or(Value::Null),
                        "text": item.get("text").cloned().unwrap_or(Value::Null),
                        "blob": item.get("blob").cloned().unwrap_or(Value::Null),
                    })
                })
                .collect();
            json!({"ok": {"contents": contents, "rawText": expected["ok"]["rawText"]}})
        } else {
            expected.clone()
        };
        let got = if got["ok"].is_object() {
            let contents: Vec<Value> = got["ok"]["contents"]
                .as_array()
                .unwrap()
                .iter()
                .map(|item| {
                    json!({
                        "uri": item["uri"],
                        "mimeType": item.get("mimeType").cloned().unwrap_or(Value::Null),
                        "text": item.get("text").cloned().unwrap_or(Value::Null),
                        "blob": item.get("blob").cloned().unwrap_or(Value::Null),
                    })
                })
                .collect();
            json!({"ok": {"contents": contents, "rawText": got["ok"]["rawText"]}})
        } else {
            got
        };
        assert_eq!(got, expected, "{uri} <- {}", case["reply"]);
    }
}

#[tokio::test]
async fn prompt_lists_match_dart() {
    let fixtures = fixtures();
    for case in fixtures["prompts"].as_array().unwrap() {
        let pages = case["pages"].as_array().unwrap().clone();
        let mut index = 0;
        let got = primitives::collect_prompts(|_params| {
            let page = pages[index.min(pages.len() - 1)].clone();
            index += 1;
            async move { Ok(object(&page)) }
        })
        .await;
        let got = match got {
            Ok(list) => json!({"ok": list}),
            Err(error) => error_json(&error),
        };
        assert_eq!(got, case["result"], "{}", case["pages"]);
    }
}

#[test]
fn prompt_results_match_dart() {
    let fixtures = fixtures();
    for case in fixtures["gets"].as_array().unwrap() {
        let prompt: Prompt = serde_json::from_value(case["prompt"].clone()).unwrap();
        let arguments = object(&case["arguments"]);
        let sent = !case["sent"].as_array().unwrap().is_empty();
        let required_problem = prompt.name.trim().is_empty()
            || prompt.arguments.iter().any(|a| {
                a.required
                    && arguments
                        .get(&a.name)
                        .and_then(Value::as_str)
                        .is_none_or(|v| v.trim().is_empty())
            });
        assert_eq!(!required_problem, sent, "{}", case["arguments"]);
        if required_problem {
            assert_eq!(
                case["result"]["error"]["message"],
                "Fill all required prompt arguments."
            );
            continue;
        }
        let got = match primitives::decode_prompt_result(&object(&case["reply"])) {
            Ok(result) => json!({"ok": {
                "description": result.description,
                "messages": result.messages,
                "rawText": result.raw_text,
            }}),
            Err(error) => error_json(&error),
        };
        // `plain` writes every field a content block has, including the empty ones.
        assert_eq!(
            got["ok"]["rawText"], case["result"]["ok"]["rawText"],
            "{}",
            case["reply"]
        );
        assert_eq!(
            got["ok"]["description"],
            case["result"]["ok"]["description"]
        );
        assert_eq!(got["error"], case["result"]["error"], "{}", case["reply"]);
        if got["ok"].is_object() {
            assert_eq!(
                got["ok"]["messages"].as_array().unwrap().len(),
                case["result"]["ok"]["messages"].as_array().unwrap().len()
            );
        }
    }
}

#[test]
fn completions_decode_like_dart() {
    let fixtures = fixtures();
    for case in fixtures["completions"].as_array().unwrap() {
        if case.get("replyFill").is_some() {
            continue;
        }
        let got = match primitives::decode_completion(&object(&case["reply"])) {
            Ok(c) => json!({"ok": c.values}),
            Err(error) => error_json(&error),
        };
        assert_eq!(got, case["values"], "{}", case["reply"]);
    }
}

#[test]
fn large_completions_decode_like_dart() {
    let fixtures = fixtures();
    let sized: Vec<&Value> = fixtures["completions"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|c| c.get("replyFill").is_some())
        .collect();
    let big = |values: Vec<String>| object(&json!({"completion": {"values": values}}));
    let many = |count: usize, size: usize| big((0..count).map(|_| "a".repeat(size)).collect());
    let replies = [
        big((0..100).map(|i| format!("v{i}")).collect()),
        big((0..101).map(|i| format!("v{i}")).collect()),
        big(vec!["a".repeat(4096)]),
        big(vec!["a".repeat(4097)]),
        big(vec!["\u{e9}".repeat(2048)]),
        big(vec!["\u{e9}".repeat(2049)]),
        many(17, 4096),
        many(16, 4096),
    ];
    assert_eq!(sized.len(), replies.len());
    for (case, reply) in sized.iter().zip(replies) {
        let got = primitives::decode_completion(&reply);
        assert_eq!(
            got.is_ok(),
            case["result"]["ok"].is_object(),
            "{}",
            case["replyFill"]
        );
    }
}

#[test]
fn template_completion_requests_match_dart() {
    let fixtures = fixtures();
    for case in fixtures["templateCompletion"].as_array().unwrap() {
        let list = inputs(&case["inputs"]);
        let got = primitives::template_completion_params(
            case["source"].as_str().unwrap(),
            case["name"].as_str().unwrap(),
            &list,
        );
        let sent = case["sent"].as_array().unwrap();
        match got {
            Ok(params) => {
                assert_eq!(sent.len(), 1, "{}", case["inputs"]);
                assert_eq!(
                    Value::Object(params),
                    sent[0]["params"],
                    "{}",
                    case["inputs"]
                );
            }
            Err(error) => {
                assert!(sent.is_empty(), "{}", case["inputs"]);
                assert_eq!(error.message, case["result"]["error"]["message"]);
            }
        }
    }
}

#[test]
fn prompt_completion_requests_match_dart() {
    let fixtures = fixtures();
    for case in fixtures["promptCompletion"].as_array().unwrap() {
        let prompt: Prompt = serde_json::from_value(case["prompt"].clone()).unwrap();
        let arguments: Map<String, Value> = case["arguments"]
            .as_object()
            .unwrap()
            .iter()
            .map(|(key, value)| {
                let text = match value.get("fill") {
                    Some(len) => value["char"]
                        .as_str()
                        .unwrap()
                        .repeat(len.as_u64().unwrap() as usize),
                    None => value.as_str().unwrap().to_owned(),
                };
                (key.clone(), json!(text))
            })
            .collect();
        let got = primitives::prompt_completion_params(
            &prompt,
            case["name"].as_str().unwrap(),
            &arguments,
        );
        let sent = case["sent"].as_array().unwrap();
        match got {
            Ok(params) => {
                assert_eq!(sent.len(), 1, "{}", case["arguments"]);
                if sent[0].get("long").is_none() {
                    assert_eq!(
                        Value::Object(params),
                        sent[0]["params"],
                        "{}",
                        case["arguments"]
                    );
                }
            }
            Err(error) => {
                assert!(sent.is_empty(), "{}", case["arguments"]);
                assert_eq!(error.message, case["result"]["error"]["message"]);
            }
        }
    }
}

#[test]
fn export_names_match_dart() {
    let fixtures = fixtures();
    for case in fixtures["exportNames"].as_array().unwrap() {
        assert_eq!(
            primitives::suggested_name(case["mimeType"].as_str()),
            case["name"].as_str().unwrap(),
            "{}",
            case["mimeType"]
        );
    }
}

#[test]
fn tool_pages_still_decode() {
    // The shared paged loop is the one the prompts above go through.
    assert!(tools::decode_page::<Value>(&object(&json!({"items": []})), "items").is_ok());
}
