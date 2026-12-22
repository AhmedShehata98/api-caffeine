//! Assertions on a step's response. Port of `pipeline_assertions.dart`.
//! Fixtures: `migration/fixtures/pipeline_assertions.json`.

use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use ts_rs::TS;

use super::expression::{Reference, Responses, parse_expression, resolve_reference};
use crate::json_format::{Json, parse_json, with_stack_for};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub enum AssertionStatus {
    Passed,
    Failed,
    MissingValue,
    InvalidResponse,
    InvalidAssertion,
}

/// Runtime data: redact before showing it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssertionResult {
    pub id: Option<String>,
    pub status: AssertionStatus,
    pub expected: Option<Value>,
    pub actual: Option<Value>,
}

fn body_path(path: &str) -> Option<Reference> {
    let rest = path.strip_prefix('$')?;
    parse_expression(&format!("{{{{steps._.response.body{rest}}}}}")).ok()
}

fn int_of(value: Option<&Value>) -> Option<i64> {
    value.and_then(Value::as_i64)
}

pub fn is_valid(assertion: &Value) -> bool {
    let Some(map) = assertion.as_object() else {
        return false;
    };
    match map.get("enabled") {
        None | Some(Value::Null) => {}
        Some(Value::Bool(false)) => return true,
        Some(Value::Bool(true)) => {}
        Some(_) => return false,
    }
    if !matches!(map.get("id"), Some(Value::String(id)) if !id.is_empty()) {
        return false;
    }
    let operator = map.get("operator").and_then(Value::as_str);
    if map.get("source").and_then(Value::as_str) == Some("status") {
        return match operator {
            Some("equals") => int_of(map.get("expected")).is_some(),
            Some("in_range") => match map.get("expected") {
                Some(Value::Object(range)) => matches!(
                    (int_of(range.get("min")), int_of(range.get("max"))),
                    (Some(min), Some(max)) if min <= max
                ),
                _ => false,
            },
            _ => false,
        };
    }
    let (Some("body"), Some(Value::String(path))) =
        (map.get("source").and_then(Value::as_str), map.get("path"))
    else {
        return false;
    };
    if body_path(path).is_none() {
        return false;
    }
    match operator {
        Some("exists") => true,
        Some("equals") => map.contains_key("expected"),
        _ => false,
    }
}

fn to_value(json: &Json) -> Value {
    match json {
        Json::Null => Value::Null,
        Json::Bool(b) => Value::Bool(*b),
        Json::Int(i) => Value::from(*i),
        Json::Double(d) => serde_json::Number::from_f64(*d).map_or(Value::Null, Value::Number),
        Json::Str(units) => Value::String(String::from_utf16_lossy(units)),
        Json::Array(items) => Value::Array(items.iter().map(to_value).collect()),
        Json::Object(members) => {
            let mut map = serde_json::Map::new();
            for (key, item) in members {
                map.insert(String::from_utf16_lossy(key), to_value(item));
            }
            Value::Object(map)
        }
    }
}

/// Reads a response body the way Dart's `jsonDecode` does.
pub fn decode_body(body: &str) -> Option<Value> {
    with_stack_for(body, || parse_json(body).map(|json| to_value(&json)))
}

/// Runs every enabled assertion. A response with no status assertion must be 2xx.
pub fn evaluate(
    assertions: &[Value],
    status_code: i64,
    body: &str,
    valid_utf8: bool,
) -> Vec<AssertionResult> {
    let active: Vec<&Value> = assertions
        .iter()
        .filter(|a| a.get("enabled") != Some(&Value::Bool(false)))
        .collect();
    let mut results = Vec::new();
    if !active
        .iter()
        .any(|a| a.get("source").and_then(Value::as_str) == Some("status"))
    {
        results.push(AssertionResult {
            id: None,
            status: if (200..300).contains(&status_code) {
                AssertionStatus::Passed
            } else {
                AssertionStatus::Failed
            },
            expected: Some(serde_json::json!({"min": 200, "max": 299})),
            actual: Some(Value::from(status_code)),
        });
    }
    // `None` until a body assertion needs it; `Some(None)` when the body is not JSON.
    let mut decoded: Option<Option<Value>> = None;
    for assertion in active {
        let id = assertion
            .get("id")
            .and_then(Value::as_str)
            .map(str::to_owned);
        if !is_valid(assertion) {
            results.push(AssertionResult {
                id,
                status: AssertionStatus::InvalidAssertion,
                expected: None,
                actual: None,
            });
            continue;
        }
        let expected = assertion.get("expected").cloned();
        if assertion.get("source").and_then(Value::as_str) == Some("status") {
            let passed = if assertion.get("operator").and_then(Value::as_str) == Some("equals") {
                Some(status_code) == int_of(expected.as_ref())
            } else {
                let range = expected.as_ref().and_then(Value::as_object);
                let min = int_of(range.and_then(|r| r.get("min")));
                let max = int_of(range.and_then(|r| r.get("max")));
                matches!((min, max), (Some(min), Some(max)) if status_code >= min && status_code <= max)
            };
            results.push(AssertionResult {
                id,
                status: if passed {
                    AssertionStatus::Passed
                } else {
                    AssertionStatus::Failed
                },
                expected,
                actual: Some(Value::from(status_code)),
            });
            continue;
        }
        let body_value = decoded
            .get_or_insert_with(|| if valid_utf8 { decode_body(body) } else { None })
            .as_ref();
        let Some(body_value) = body_value else {
            results.push(AssertionResult {
                id,
                status: AssertionStatus::InvalidResponse,
                expected,
                actual: None,
            });
            continue;
        };
        let reference = assertion
            .get("path")
            .and_then(Value::as_str)
            .and_then(body_path);
        let mut fields = serde_json::Map::new();
        fields.insert("body".into(), body_value.clone());
        let responses: Responses = HashMap::from([("_".to_owned(), fields)]);
        let found = reference.and_then(|r| resolve_reference(&r, &HashMap::new(), &responses));
        let status = match &found {
            None => AssertionStatus::MissingValue,
            Some(value)
                if assertion.get("operator").and_then(Value::as_str) == Some("exists")
                    || Some(value) == expected.as_ref() =>
            {
                AssertionStatus::Passed
            }
            Some(_) => AssertionStatus::Failed,
        };
        results.push(AssertionResult {
            id,
            status,
            expected,
            actual: found,
        });
    }
    results
}
