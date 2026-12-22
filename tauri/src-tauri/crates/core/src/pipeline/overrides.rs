//! Turns editor input into stored overrides and assertions, and back.
//! Port of `PipelineHeaderOverride`, `PipelineQueryOverride`, `PipelineUrlOverride`,
//! `PipelineBodyOverride` and `PipelineAssertionDraft`.
//! Fixtures: `migration/fixtures/pipeline_7c_overrides.json`.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use ts_rs::TS;

use super::assertions::{decode_body, is_valid};
use super::expression::{
    PathPart, Reference, parse_expression, parse_reference_value, parse_template,
};
use super::sensitivity::is_sensitive_query;
use crate::request::{BodyType, is_dart_space};

const MAX_BYTES: usize = 1024 * 1024;
const MAX_DEPTH: usize = 64;

const INVALID_EXPRESSION: &str = "Invalid variable expression.";
const TOO_LARGE: &str = "Body override exceeds 1 MiB.";
const INVALID_JSON: &str = "Invalid JSON or variable expression.";
const SECRET_JSON: &str = "Use a variable reference for sensitive JSON fields.";
const INVALID_URL: &str = "Invalid URL or variable expression.";

type Built = Result<Value, &'static str>;

/// What an override dialog holds.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export, export_to = "pipeline.ts")]
pub enum OverrideInput {
    Header {
        name: String,
        remove: bool,
        value: String,
    },
    Query {
        name: String,
        remove: bool,
        value: String,
    },
    Url {
        value: String,
    },
    JsonBody {
        text: String,
        interpret_bindings: bool,
    },
    RawBody {
        text: String,
    },
    RemoveBody,
}

pub fn build_override(input: &OverrideInput) -> Built {
    match input {
        OverrideInput::Header {
            name,
            remove,
            value,
        } => header(name, *remove, value),
        OverrideInput::Query {
            name,
            remove,
            value,
        } => query(name, *remove, value),
        OverrideInput::Url { value } => url(value),
        OverrideInput::JsonBody {
            text,
            interpret_bindings,
        } => json_body(text, *interpret_bindings),
        OverrideInput::RawBody { text } => raw_body(text),
        OverrideInput::RemoveBody => {
            Ok(json!({ "target": { "kind": "body" }, "operation": "remove" }))
        }
    }
}

fn template(text: &str) -> Value {
    json!({ "kind": "template", "text": text })
}

/// One reference and nothing around it, after an optional prefix.
fn single_reference(text: &str, bearer_allowed: bool) -> Result<bool, &'static str> {
    let bindings = parse_template(text).map_err(|_| INVALID_EXPRESSION)?;
    let [binding] = bindings.as_slice() else {
        return Ok(false);
    };
    let prefix = &text[..binding.start];
    Ok(
        (prefix.is_empty() || (bearer_allowed && prefix.to_lowercase() == "bearer "))
            && binding.end == text.len(),
    )
}

fn header(name: &str, remove: bool, value: &str) -> Built {
    let key = name.trim_matches(is_dart_space);
    let token = |c: char| c.is_ascii_alphanumeric() || "!#$%&'*+.^_`|~-".contains(c);
    if key.is_empty() || !key.chars().all(token) {
        return Err("Enter a valid HTTP header name.");
    }
    let target = json!({ "kind": "header", "key": key });
    if remove {
        return Ok(json!({ "target": target, "operation": "remove" }));
    }
    if value.contains(['\r', '\n']) {
        return Err("Header values cannot contain line breaks.");
    }
    let safe = single_reference(value, true)?;
    let sensitive = [
        "authorization",
        "proxy-authorization",
        "cookie",
        "set-cookie",
        "x-api-key",
    ]
    .contains(&key.to_lowercase().as_str());
    if sensitive && !safe {
        return Err(
            "Use a single variable reference for sensitive headers. An optional Bearer prefix is allowed.",
        );
    }
    Ok(json!({ "target": target, "operation": "set", "value": template(value) }))
}

fn query(name: &str, remove: bool, value: &str) -> Built {
    if name.trim_matches(is_dart_space).is_empty() || name.contains(['\r', '\n']) {
        return Err("Enter a valid query parameter name.");
    }
    let target = json!({ "kind": "query", "key": name });
    if remove {
        return Ok(json!({ "target": target, "operation": "remove" }));
    }
    let safe = single_reference(value, false)?;
    if is_sensitive_query(name) && !safe {
        return Err("Use a single variable reference for sensitive parameters.");
    }
    Ok(json!({ "target": target, "operation": "set", "value": template(value) }))
}

/// `Uri.decodeQueryComponent`: `+` is a space, and a broken escape is an error.
fn decode_query(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        match bytes[at] {
            b'+' => out.push(b' '),
            b'%' => {
                let hex = text.get(at + 1..at + 3)?;
                if !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
                    return None;
                }
                out.push(u8::from_str_radix(hex, 16).ok()?);
                at += 2;
            }
            byte => out.push(byte),
        }
        at += 1;
    }
    String::from_utf8(out).ok()
}

struct Address<'a> {
    scheme: String,
    host: &'a str,
    credentials: bool,
    query: &'a str,
}

/// The parts of `Uri.parse` that the check reads. Relative references are allowed.
fn parse_address(text: &str) -> Option<Address<'_>> {
    let text = text.split('#').next().unwrap_or("");
    let (before, query) = text.split_once('?').unwrap_or((text, ""));
    let mut rest = before;
    let mut scheme = String::new();
    if let Some(colon) = before.find(':')
        && !before[..colon].contains('/')
    {
        let name = &before[..colon];
        let valid = name.starts_with(|c: char| c.is_ascii_alphabetic())
            && name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "+-.".contains(c));
        if !valid {
            return None;
        }
        scheme = name.to_ascii_lowercase();
        rest = &before[colon + 1..];
    }
    let mut host = "";
    let mut credentials = false;
    if let Some(after) = rest.strip_prefix("//") {
        let authority = after.split('/').next().unwrap_or("");
        let server = match authority.rsplit_once('@') {
            Some((user, server)) => {
                credentials = !user.is_empty();
                server
            }
            None => authority,
        };
        let (name, port) = if let Some(end) = server.find(']') {
            let (name, tail) = server.split_at(end + 1);
            (name, tail.strip_prefix(':').unwrap_or(tail))
        } else if server.starts_with('[') {
            return None;
        } else {
            server.split_once(':').unwrap_or((server, ""))
        };
        if !port.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        host = name;
    }
    Some(Address {
        scheme,
        host,
        credentials,
        query,
    })
}

fn url(value: &str) -> Built {
    let text = value.trim_matches(is_dart_space);
    if text.is_empty() || text.contains(['\r', '\n']) {
        return Err("Enter a valid URL or variable expression.");
    }
    let bindings = parse_template(text).map_err(|_| INVALID_URL)?;
    let mut literals = String::new();
    let mut from = 0;
    for binding in &bindings {
        literals.push_str(&text[from..binding.start]);
        from = binding.end;
    }
    literals.push_str(&text[from..]);
    let decoded = decode_query(&literals).ok_or(INVALID_URL)?;
    // Each variable becomes a word that cannot be mistaken for typed text.
    let mut markers = Vec::new();
    let mut masked = String::new();
    let mut at = 0;
    for (index, binding) in bindings.iter().enumerate() {
        let mut marker = format!("pipelinevariable{index}placeholder");
        while literals.contains(&marker) || decoded.contains(&marker) {
            marker.push('x');
        }
        masked.push_str(&text[at..binding.start]);
        masked.push_str(&marker);
        markers.push(marker);
        at = binding.end;
    }
    masked.push_str(&text[at..]);

    const NOT_HTTP: &str = "Enter a valid HTTP or HTTPS URL.";
    let address = parse_address(&masked).ok_or(NOT_HTTP)?;
    let http = matches!(address.scheme.as_str(), "http" | "https");
    if (!address.scheme.is_empty() && !http)
        || (bindings.is_empty() && (!http || address.host.is_empty()))
    {
        return Err(NOT_HTTP);
    }
    if address.credentials {
        return Err(
            "Do not include credentials in a URL. Use a secret variable containing the full URL.",
        );
    }
    for pair in address.query.split('&').filter(|pair| !pair.is_empty()) {
        let (name, value) = pair.split_once('=').unwrap_or((pair, ""));
        let name = decode_query(name).ok_or(INVALID_URL)?;
        let value = decode_query(value).ok_or(INVALID_URL)?;
        if is_sensitive_query(&name) && !markers.contains(&value) {
            return Err("Use a single variable reference for sensitive URL parameters.");
        }
    }
    Ok(json!({ "target": { "kind": "url" }, "operation": "set", "value": template(text) }))
}

fn set_body(value: Value, format: &str) -> Value {
    json!({ "target": { "kind": "body" }, "operation": "set", "bodyFormat": format, "value": value })
}

fn raw_body(text: &str) -> Built {
    if text.len() > MAX_BYTES {
        return Err(TOO_LARGE);
    }
    parse_template(text).map_err(|_| INVALID_EXPRESSION)?;
    Ok(set_body(template(text), "raw"))
}

pub(super) fn too_deep(text: &str) -> bool {
    let mut depth = 0i64;
    let (mut quoted, mut escaped) = (false, false);
    for byte in text.bytes() {
        if escaped {
            escaped = false;
        } else if quoted && byte == b'\\' {
            escaped = true;
        } else if byte == b'"' {
            quoted = !quoted;
        } else if !quoted && (byte == b'[' || byte == b'{') {
            depth += 1;
            if depth > MAX_DEPTH as i64 {
                return true;
            }
        } else if !quoted && (byte == b']' || byte == b'}') {
            depth -= 1;
        }
    }
    false
}

fn json_body(text: &str, interpret_bindings: bool) -> Built {
    if text.len() > MAX_BYTES {
        return Err(TOO_LARGE);
    }
    if too_deep(text) {
        return Err(INVALID_JSON);
    }
    let decoded = decode_body(text).ok_or(INVALID_JSON)?;
    check_secrets(&decoded, interpret_bindings)?;
    let value = if interpret_bindings {
        compile(&decoded, 0)?
    } else {
        json!({ "kind": "literal", "value": decoded })
    };
    Ok(set_body(value, "json"))
}

fn check_secrets(input: &Value, interpret_bindings: bool) -> Result<(), &'static str> {
    let mut pending = vec![(input, 0)];
    while let Some((node, depth)) = pending.pop() {
        if depth > MAX_DEPTH {
            return Err(INVALID_JSON);
        }
        match node {
            Value::Object(map) => {
                for (key, value) in map {
                    if is_sensitive_query(key) && !safe_secret(value, interpret_bindings)? {
                        return Err(SECRET_JSON);
                    }
                    pending.push((value, depth + 1));
                }
            }
            Value::Array(items) => pending.extend(items.iter().map(|v| (v, depth + 1))),
            _ => {}
        }
    }
    Ok(())
}

fn safe_secret(value: &Value, interpret_bindings: bool) -> Result<bool, &'static str> {
    match value {
        Value::Null => Ok(true),
        Value::String(text) if text.is_empty() => Ok(true),
        Value::String(text) if interpret_bindings => {
            single_reference(text, false).map_err(|_| INVALID_JSON)
        }
        _ => Ok(false),
    }
}

/// Strings that hold variables become references or templates.
fn compile(value: &Value, depth: usize) -> Built {
    if depth > MAX_DEPTH {
        return Err(INVALID_JSON);
    }
    Ok(match value {
        Value::String(text) => {
            let bindings = parse_template(text).map_err(|_| INVALID_JSON)?;
            match bindings.as_slice() {
                [] => json!({ "kind": "literal", "value": text }),
                [only] if only.start == 0 && only.end == text.len() => {
                    stored_reference(&only.reference)
                }
                _ => template(text),
            }
        }
        Value::Array(items) => Value::Array(
            items
                .iter()
                .map(|item| compile(item, depth + 1))
                .collect::<Result<_, _>>()?,
        ),
        Value::Object(map) => Value::Object(
            map.iter()
                .map(|(key, item)| Ok((key.clone(), compile(item, depth + 1)?)))
                .collect::<Result<Map<_, _>, &'static str>>()?,
        ),
        other => other.clone(),
    })
}

fn part_value(part: &PathPart) -> Value {
    match part {
        PathPart::Key(key) => json!(key),
        PathPart::Index(at) => json!(at),
    }
}

fn stored_reference(reference: &Reference) -> Value {
    match reference {
        Reference::Environment(key) => {
            json!({ "kind": "reference", "source": "env", "path": [key] })
        }
        Reference::Step {
            step_id,
            field,
            path,
        } => {
            let mut parts = vec![json!(field)];
            parts.extend(path.iter().map(part_value));
            json!({ "kind": "reference", "source": "step", "stepId": step_id, "path": parts })
        }
    }
}

/// The text a user types for a reference.
pub fn reference_text(reference: &Reference) -> String {
    let quoted = |text: &str| serde_json::to_string(text).unwrap_or_default();
    match reference {
        Reference::Environment(key) => format!("{{{{env[{}]}}}}", quoted(key)),
        Reference::Step {
            step_id,
            field,
            path,
        } => {
            let mut suffix = format!("[{}]", quoted(field));
            for part in path {
                suffix.push_str(&match part {
                    PathPart::Key(key) => format!("[{}]", quoted(key)),
                    PathPart::Index(at) => format!("[{at}]"),
                });
            }
            format!("{{{{steps[{}].response{suffix}}}}}", quoted(step_id))
        }
    }
}

fn decode_stored(value: &Value, depth: usize) -> Option<Value> {
    if depth > MAX_DEPTH {
        return None;
    }
    let map = match value {
        Value::Array(items) => {
            let items: Option<Vec<_>> = items.iter().map(|v| decode_stored(v, depth + 1)).collect();
            return items.map(Value::Array);
        }
        Value::Object(map) => map,
        other => return Some(other.clone()),
    };
    match map.get("kind").and_then(Value::as_str) {
        Some("literal") if map.contains_key("value") => return map.get("value").cloned(),
        Some("template") if map.get("text").is_some_and(Value::is_string) => {
            return map.get("text").cloned();
        }
        Some("reference") => {
            return Some(json!(reference_text(&parse_reference_value(map).ok()?)));
        }
        _ => {}
    }
    map.iter()
        .map(|(key, item)| Some((key.clone(), decode_stored(item, depth + 1)?)))
        .collect::<Option<Map<_, _>>>()
        .map(Value::Object)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub struct EditableBody {
    pub text: String,
    pub interpret_bindings: bool,
}

/// The dialog text of a stored body override, or nothing when the editor could
/// not write it back unchanged.
pub fn editable_body(item: &Value, body_type: BodyType) -> Option<EditableBody> {
    if item["operation"] != "set" {
        return None;
    }
    let value = item.get("value")?;
    let format = if body_type == BodyType::Json {
        "json"
    } else {
        "raw"
    };
    if item["bodyFormat"] != format {
        return None;
    }
    if format == "raw" {
        if value["kind"] != "template" {
            return None;
        }
        return Some(EditableBody {
            text: value["text"].as_str()?.to_owned(),
            interpret_bindings: true,
        });
    }
    let literal = value["kind"] == "literal";
    let decoded = if literal {
        value.get("value").cloned().unwrap_or(Value::Null)
    } else {
        decode_stored(value, 0)?
    };
    let text = serde_json::to_string_pretty(&decoded).ok()?;
    let compiled = json_body(&text, !literal).ok()?;
    (compiled.get("value") == Some(value)).then_some(EditableBody {
        text,
        interpret_bindings: !literal,
    })
}

/// What the assertion dialog holds.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub struct AssertionInput {
    pub id: String,
    pub source: String,
    pub operator: String,
    pub enabled: bool,
    pub path: String,
    pub expected: String,
    pub maximum: String,
}

fn status(text: &str) -> Option<i64> {
    text.trim_matches(is_dart_space)
        .parse::<i64>()
        .ok()
        .filter(|code| (100..=599).contains(code))
}

pub fn build_assertion(input: &AssertionInput) -> Built {
    let mut assertion = json!({
        "id": input.id,
        "source": input.source,
        "operator": input.operator,
        "enabled": input.enabled,
    });
    if input.source == "status" {
        const CODES: &str = "Enter valid HTTP status codes from 100 to 599.";
        let min = status(&input.expected).ok_or(CODES)?;
        assertion["expected"] = if input.operator == "in_range" {
            let max = status(&input.maximum)
                .filter(|max| *max >= min)
                .ok_or(CODES)?;
            json!({ "min": min, "max": max })
        } else {
            json!(min)
        };
    } else if input.source == "body" {
        let path = input.path.trim_matches(is_dart_space);
        assertion["path"] = json!(path);
        if input.operator == "equals" {
            let parsed = json_body(&input.expected, false).map_err(|message| {
                if message == SECRET_JSON {
                    "Do not store credentials in assertion values."
                } else {
                    "Enter a valid JSON value (up to 1 MiB)."
                }
            })?;
            let value = parsed["value"]["value"].clone();
            let reference = path
                .strip_prefix('$')
                .and_then(|rest| {
                    parse_expression(&format!("{{{{steps._.response.body{rest}}}}}")).ok()
                })
                .ok_or("Enter a valid JSON path.")?;
            if let Reference::Step { path, .. } = reference {
                let secret = path
                    .iter()
                    .any(|part| matches!(part, PathPart::Key(key) if is_sensitive_query(key)));
                if !value.is_null() && secret {
                    return Err("Do not store credentials in assertion values.");
                }
            }
            assertion["expected"] = value;
        }
    }
    let mut checked = assertion.clone();
    checked["enabled"] = json!(true);
    if !is_valid(&checked) {
        return Err("Enter a valid assertion and JSON path.");
    }
    Ok(assertion)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pipeline::editor::{StepEdit, edit_definition};

    #[test]
    fn overrides_match_dart() {
        let fixtures: Value = serde_json::from_str(include_str!(
            "../../../../../../migration/fixtures/pipeline_7c_overrides.json"
        ))
        .unwrap();
        let mut wrong = Vec::new();
        let mut check = |case: &Value, got: Value| {
            if got != case["result"] {
                wrong.push(format!("{case}\n  got {got}"));
            }
        };
        let message = |built: Built| built.unwrap_or_else(|message| json!(message));
        for case in fixtures["overrides"].as_array().unwrap() {
            let input: OverrideInput = serde_json::from_value(case["input"].clone()).unwrap();
            check(case, message(build_override(&input)));
        }
        for case in fixtures["assertions"].as_array().unwrap() {
            let input: AssertionInput = serde_json::from_value(case["input"].clone()).unwrap();
            check(case, message(build_assertion(&input)));
        }
        for case in fixtures["editable"].as_array().unwrap() {
            let body_type: BodyType = serde_json::from_value(case["type"].clone()).unwrap();
            check(case, json!(editable_body(&case["override"], body_type)));
        }
        for case in fixtures["edits"].as_array().unwrap() {
            let edit: StepEdit = serde_json::from_value(case["edit"].clone()).unwrap();
            let got = edit_definition(1, &case["definition"], &edit);
            check(case, got.unwrap_or_else(|message| json!(message)));
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    }
}
