//! Bounded assertion diagnostics that keep no raw values.
//! Port of `pipeline_assertion_summary.dart`.

use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use ts_rs::TS;

use super::assertions::{AssertionResult, AssertionStatus, decode_body, evaluate};
use super::model::Step;
use super::redactor::{Preview, contains_secret, diagnostic_accepts, diagnostic_encode};
use super::values::SensitivePath;
use crate::pipeline::expression::PathPart;

pub const LIMIT: usize = 100;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub struct AssertionSummary {
    pub status: AssertionStatus,
    pub is_status: bool,
    pub expected: Option<String>,
    pub actual: Option<String>,
}

pub fn marks(paths: &[SensitivePath], field: &str) -> bool {
    paths
        .iter()
        .any(|path| matches!(path.first(), Some(PathPart::Key(k)) if k == field))
}

fn has_value(status: AssertionStatus) -> bool {
    matches!(status, AssertionStatus::Passed | AssertionStatus::Failed)
}

/// The redacted value, or a marker when redaction changed it.
fn safe_value(original: &Value, redacted: &Value) -> Option<String> {
    if !diagnostic_accepts(original) || !diagnostic_accepts(redacted) {
        return None;
    }
    if original != redacted {
        return Some("\"[redacted]\"".into());
    }
    diagnostic_encode(redacted)
}

fn safe_status(value: Option<&Value>, secrets: &[String]) -> Option<String> {
    let value = value?;
    let text = match value.as_i64() {
        Some(code) => code.to_string(),
        None => {
            let bound = |key: &str| value.get(key).and_then(Value::as_i64);
            format!("{}–{}", bound("min")?, bound("max")?)
        }
    };
    (!secrets.iter().any(|s| contains_secret(&text, s))).then_some(text)
}

/// The body assertions run again on the redacted preview.
fn preview_results(step: &Step, preview: Option<&Preview>) -> HashMap<String, AssertionResult> {
    let Some(preview) = preview.filter(|p| !p.truncated) else {
        return HashMap::new();
    };
    if decode_body(&preview.text).is_none() {
        return HashMap::new();
    }
    let body: Vec<Value> = step
        .assertions
        .iter()
        .filter(|a| a.get("source").and_then(Value::as_str) == Some("body"))
        .take(LIMIT)
        .cloned()
        .collect();
    evaluate(&body, 200, &preview.text, true)
        .into_iter()
        .filter_map(|result| Some((result.id.clone()?, result)))
        .collect()
}

pub fn summarize(
    step: &Step,
    results: &[AssertionResult],
    sensitive_inputs: bool,
    secrets: &[String],
    preview: Option<&Preview>,
    safe_expected: &HashMap<String, String>,
) -> Vec<AssertionSummary> {
    let status_sensitive = sensitive_inputs || marks(&step.sensitive_paths, "status");
    let definitions: HashMap<Option<&str>, &Value> = step
        .assertions
        .iter()
        .map(|a| (a.get("id").and_then(Value::as_str), a))
        .collect();
    let displayed = if sensitive_inputs || marks(&step.sensitive_paths, "text") {
        HashMap::new()
    } else {
        preview_results(step, preview)
    };
    results
        .iter()
        .take(LIMIT)
        .map(|result| {
            let definition = definitions.get(&result.id.as_deref());
            let field = |key: &str| definition.and_then(|d| d.get(key)).and_then(Value::as_str);
            let is_status = result.id.is_none() || field("source") == Some("status");
            if !is_status {
                let id = result.id.as_deref().unwrap_or_default();
                let actual = displayed
                    .get(id)
                    .filter(|d| has_value(d.status) && has_value(result.status))
                    .and_then(|d| {
                        safe_value(
                            result.actual.as_ref().unwrap_or(&Value::Null),
                            d.actual.as_ref().unwrap_or(&Value::Null),
                        )
                    });
                let expected = if field("operator") == Some("exists") {
                    Some("Present".into())
                } else {
                    safe_expected.get(id).cloned().or_else(|| {
                        (result.status == AssertionStatus::Passed)
                            .then(|| actual.clone())
                            .flatten()
                    })
                };
                return AssertionSummary {
                    status: result.status,
                    is_status: false,
                    expected,
                    actual,
                };
            }
            if status_sensitive {
                return AssertionSummary {
                    status: result.status,
                    is_status,
                    expected: None,
                    actual: None,
                };
            }
            AssertionSummary {
                status: result.status,
                is_status: true,
                expected: safe_status(result.expected.as_ref(), secrets),
                actual: safe_status(result.actual.as_ref(), secrets),
            }
        })
        .collect()
}
