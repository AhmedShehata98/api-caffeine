//! What the editor shows while a step is being written: the bindings in a text,
//! the fields a response schema describes, and a preview of the request.
//! Port of `editablePipelineBindings`, `pipelineSchemaFields` and `PipelineRequestPreview`.

use std::collections::{HashMap, HashSet};

use serde::Serialize;
use serde_json::Value;
use ts_rs::TS;

use super::assertions::decode_body;
use super::diagnostics::{Diagnostics, describe};
use super::expression::{PathPart, Reference, parse_expression, parse_template};
use super::model::parse_definition;
use super::overrides::too_deep;
use super::preflight::{expand_environment, unresolved_by_source};
use super::prepare::prepare_step_request;
use super::sensitivity::{contains_secrets, secret_keys};
use super::values::ValueResolver;
use crate::request::{HttpRequestDraft, is_dart_space};

const MAX_FIELDS: usize = 100;
const MAX_DEPTH: usize = 12;

/// A `{{...}}` in the editor's text. Offsets count UTF-16 units, as the webview does.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub struct EditableBinding {
    #[ts(type = "number")]
    pub start: usize,
    #[ts(type = "number")]
    pub end: usize,
    pub environment_key: Option<String>,
    pub step_id: Option<String>,
    /// `body`, `headers`, `status` or `text`.
    pub field: Option<String>,
    /// The path below the field, such as `["data"][0]`.
    pub suffix: String,
}

fn binding(start: usize, end: usize, reference: Reference) -> EditableBinding {
    let mut found = EditableBinding {
        start,
        end,
        environment_key: None,
        step_id: None,
        field: None,
        suffix: String::new(),
    };
    match reference {
        Reference::Environment(key) => found.environment_key = Some(key),
        Reference::Step {
            step_id,
            field,
            path,
        } => {
            found.step_id = Some(step_id);
            found.field = Some(field);
            found.suffix = path
                .iter()
                .map(|part| format!("[{}]", serde_json::to_string(part).unwrap_or_default()))
                .collect();
        }
    }
    found
}

fn units(text: &str) -> usize {
    text.encode_utf16().count()
}

/// The bindings the user may edit or clear. In JSON only string values count,
/// and offsets point into the source text, escapes included.
pub fn editable_bindings(text: &str, json: bool) -> Vec<EditableBinding> {
    if !text.contains("{{") {
        return Vec::new();
    }
    if !json {
        return parse_template(text)
            .unwrap_or_default()
            .into_iter()
            .map(|b| binding(units(&text[..b.start]), units(&text[..b.end]), b.reference))
            .collect();
    }
    let bytes = text.as_bytes();
    let mut found = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] != b'"' {
            at += 1;
            continue;
        }
        let mut end = at + 1;
        while end < bytes.len() && bytes[end] != b'"' {
            end += if bytes[end] == b'\\' { 2 } else { 1 };
        }
        if end >= bytes.len() {
            // Unfinished: a later quote may still open a whole string.
            at += 1;
            continue;
        }
        let token = &text[at..=end];
        let is_key = text[end + 1..]
            .trim_start_matches(is_dart_space)
            .starts_with(':');
        if token.contains("{{")
            && !is_key
            && let Ok(decoded) = serde_json::from_str::<String>(token)
            && let Ok(bindings) = parse_template(&decoded)
        {
            let before = units(&text[..=at]);
            let inside = &token[1..token.len() - 1];
            for b in bindings {
                found.push(binding(
                    before + source_units(inside, units(&decoded[..b.start])),
                    before + source_units(inside, units(&decoded[..b.end])),
                    b.reference,
                ));
            }
        }
        at = end + 1;
    }
    found
}

/// How many source units spell the first `decoded` units of a JSON string.
fn source_units(source: &str, decoded: usize) -> usize {
    let mut chars = source.chars();
    let (mut taken, mut out) = (0, 0);
    while taken < decoded {
        let Some(c) = chars.next() else { break };
        if c != '\\' {
            taken += c.len_utf16();
            out += c.len_utf16();
            continue;
        }
        if chars.next() == Some('u') {
            chars.nth(3);
            out += 6;
        } else {
            out += 2;
        }
        taken += 1;
    }
    out
}

/// Which of these `{{...}}` expressions can be read.
pub fn valid_expressions(expressions: &[String]) -> Vec<bool> {
    expressions
        .iter()
        .map(|text| parse_expression(text).is_ok())
        .collect()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub struct ResponseField {
    /// Below the body, such as `["data"][0]`.
    pub path: String,
    #[ts(type = "Array<string | number>")]
    pub parts: Vec<PathPart>,
    pub kind: String,
}

/// The paths a saved JSON schema describes.
pub fn schema_fields(source: &str) -> Vec<ResponseField> {
    let mut fields = Vec::new();
    // Dart refuses to decode very large or deeply nested schemas.
    if source.len() > 1024 * 1024 {
        return fields;
    }
    if let Some(schema) = decode_body(source) {
        visit(&schema, "", 0, &mut fields);
    }
    fields
}

fn visit(node: &Value, path: &str, level: usize, fields: &mut Vec<ResponseField>) {
    let Some(node) = node.as_object() else { return };
    if level > MAX_DEPTH || fields.len() >= MAX_FIELDS {
        return;
    }
    if let Some(properties) = node.get("properties").and_then(Value::as_object) {
        for (key, definition) in properties {
            if !definition.is_object() {
                continue;
            }
            if fields.len() >= MAX_FIELDS {
                break;
            }
            let quoted = serde_json::to_string(key).unwrap_or_default();
            let field = format!("{path}[{quoted}]");
            let Ok(Reference::Step { path: parts, .. }) =
                parse_expression(&format!("{{{{steps._.response.body{field}}}}}"))
            else {
                continue;
            };
            let kind = definition["type"].as_str().unwrap_or("unknown");
            fields.push(ResponseField {
                path: field.clone(),
                parts,
                kind: kind.to_owned(),
            });
            visit(definition, &field, level + 1, fields);
        }
    }
    if let Some(items) = node.get("items") {
        visit(items, &format!("{path}[0]"), level + 1, fields);
    }
}

/// The paths seen in a complete, already redacted response preview.
pub fn sample_fields(preview: &str) -> Vec<ResponseField> {
    let mut fields = Vec::new();
    if units(preview) > 65536 || too_deep(preview) {
        return fields;
    }
    if let Some(sample) = decode_body(preview) {
        visit_sample(&sample, "", 0, &mut fields);
    }
    fields
}

fn visit_sample(value: &Value, path: &str, depth: usize, fields: &mut Vec<ResponseField>) {
    if depth > MAX_DEPTH || fields.len() >= MAX_FIELDS {
        return;
    }
    let children: Vec<(String, &Value)> = match value {
        Value::Object(map) => map
            .iter()
            .filter(|(key, _)| !key.contains("[redacted]"))
            .map(|(key, child)| {
                let quoted = serde_json::to_string(key).unwrap_or_default();
                (format!("{path}[{quoted}]"), child)
            })
            .collect(),
        Value::Array(items) => items
            .iter()
            .take(MAX_FIELDS)
            .enumerate()
            .map(|(index, child)| (format!("{path}[{index}]"), child))
            .collect(),
        _ => return,
    };
    for (field, child) in children {
        if fields.len() >= MAX_FIELDS {
            break;
        }
        let Ok(Reference::Step { path: parts, .. }) =
            parse_expression(&format!("{{{{steps._.response.body{field}}}}}"))
        else {
            continue;
        };
        let kind = match child {
            Value::String(text) if text == "[redacted]" => "masked",
            Value::Null => "null",
            Value::Bool(_) => "boolean",
            Value::Number(_) => "number",
            Value::String(_) => "string",
            Value::Array(_) => "array",
            Value::Object(_) => "object",
        };
        fields.push(ResponseField {
            path: field.clone(),
            parts,
            kind: kind.to_owned(),
        });
        visit_sample(child, &field, depth + 1, fields);
    }
}

/// The request one step would send now, described without its values.
/// Nothing when it needs an earlier response or a missing variable.
pub fn preview_step_request(
    format_version: i64,
    definition: &Value,
    step_id: &str,
    draft: &HttpRequestDraft,
    environment: &HashMap<String, String>,
    secret_environment_keys: &HashSet<String>,
) -> Option<Diagnostics> {
    let steps = parse_definition(format_version, definition).ok()?;
    let step = steps.iter().find(|step| step.id == step_id)?;
    if !unresolved_by_source(step, draft, environment).is_empty() {
        return None;
    }
    let expanded = expand_environment(environment, environment.keys());
    let keys = secret_keys(environment, secret_environment_keys);
    let responses = HashMap::new();
    let sensitive_paths = HashMap::new();
    let resolver = ValueResolver {
        environment: &expanded,
        responses: &responses,
        secret_environment_keys: &keys,
        sensitive_response_paths: &sensitive_paths,
    };
    let prepared = prepare_step_request(draft, &step.overrides, &resolver).ok()?;
    let mut secrets: Vec<String> = keys
        .iter()
        .filter_map(|k| expanded.get(k).cloned())
        .collect();
    secrets.sort();
    secrets.dedup();
    Some(describe(
        &prepared,
        contains_secrets(step, draft, &resolver),
        &secrets,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn bindings_match_dart() {
        let fixtures: Value = serde_json::from_str(include_str!(
            "../../../../../../migration/fixtures/pipeline_7c_overrides.json"
        ))
        .unwrap();
        for case in fixtures["bindings"].as_array().unwrap() {
            let found = editable_bindings(
                case["text"].as_str().unwrap(),
                case["json"].as_bool().unwrap(),
            );
            let got: Vec<Value> = found.iter().map(|b| json!([b.start, b.end])).collect();
            assert_eq!(json!(got), case["result"], "{case}");
        }
        for case in fixtures["schemas"].as_array().unwrap() {
            let got: Vec<Value> = schema_fields(case["source"].as_str().unwrap())
                .iter()
                .map(|f| json!([f.path, f.kind]))
                .collect();
            assert_eq!(json!(got), case["result"], "{case}");
        }
        for case in fixtures["samples"].as_array().unwrap() {
            let got: Vec<Value> = sample_fields(case["source"].as_str().unwrap())
                .iter()
                .map(|f| json!([f.path, f.kind]))
                .collect();
            assert_eq!(json!(got), case["result"], "{case}");
        }
    }

    #[test]
    fn preview_hides_secret_values_and_needs_every_variable() {
        let definition = json!({ "steps": [{
            "id": "s", "name": "S", "requestId": "r", "kind": "http_request",
        }] });
        let draft: HttpRequestDraft = serde_json::from_value(json!({
            "method": "GET", "url": "http://localhost/{{path}}?token={{key}}",
        }))
        .unwrap();
        let environment = HashMap::from([
            ("path".to_owned(), "a".to_owned()),
            ("key".to_owned(), "sk-secret-value".to_owned()),
        ]);
        let secrets = HashSet::from(["key".to_owned()]);
        let preview = preview_step_request(1, &definition, "s", &draft, &environment, &secrets);
        assert!(!format!("{preview:?}").contains("sk-secret-value"));
        assert!(preview.is_some());
        let none = preview_step_request(1, &definition, "s", &draft, &HashMap::new(), &secrets);
        assert!(none.is_none());
    }
}
