//! Session-only response previews with known secrets and marked paths removed.
//! Port of `pipeline_response_redactor.dart` and `pipeline_diagnostic_json.dart`.
//! Fixtures: `migration/fixtures/pipeline_7b_redact.json`.

use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use ts_rs::TS;

use super::assertions::decode_body;
use super::expression::{PathPart, Reference, parse_expression};
use super::prepare::dart_json_encode;
use super::values::{SensitivePath, scalar_text};
use crate::request::{encode_query_component, is_js_space};

const REDACTED: &str = "[redacted]";

/// Response header names with their values, in arrival order.
pub type Headers = [(String, Vec<String>)];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub struct Preview {
    pub text: String,
    pub truncated: bool,
    pub contains_sensitive_data: bool,
}

/// What may not appear in a preview.
pub struct Rules<'a> {
    /// The request itself carried secrets: show nothing.
    pub sensitive: bool,
    pub sensitive_paths: &'a [SensitivePath],
    pub secret_values: &'a [String],
}

fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}

/// `Uri.encodeComponent`.
pub(crate) fn encode_component(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&byte) {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

fn variants(secret: &str) -> [String; 3] {
    [
        secret.to_owned(),
        encode_component(secret),
        encode_query_component(secret),
    ]
}

/// Whether `text` holds the secret, as typed or URL-encoded.
pub fn contains_secret(text: &str, secret: &str) -> bool {
    !secret.is_empty() && variants(secret).iter().any(|v| text.contains(v.as_str()))
}

pub fn is_sensitive_key(key: &str) -> bool {
    let plain: String = key
        .to_lowercase()
        .chars()
        .filter(|c| !(*c == '-' || *c == '_' || is_js_space(*c)))
        .collect();
    [
        "authorization",
        "proxyauthorization",
        "cookie",
        "setcookie",
        "password",
        "secret",
        "clientsecret",
        "token",
        "accesstoken",
        "refreshtoken",
        "idtoken",
        "apikey",
        "xapikey",
    ]
    .contains(&plain.as_str())
}

/// Insertion-ordered set of the non-empty strings to hide.
#[derive(Default)]
struct Secrets(Vec<String>);

impl Secrets {
    fn add(&mut self, text: String) {
        if !text.is_empty() && !self.0.contains(&text) {
            self.0.push(text);
        }
    }

    fn mask(&self, text: &str) -> String {
        let mut longest: Vec<&String> = self.0.iter().collect();
        longest.sort_by_key(|s| std::cmp::Reverse(utf16_len(s)));
        let mut out = text.to_owned();
        for secret in longest {
            for variant in variants(secret) {
                out = out.replace(&variant, REDACTED);
            }
        }
        out
    }

    /// Every scalar below `value`.
    fn collect_values(&mut self, value: &Value) {
        match value {
            Value::Object(map) => map.values().for_each(|v| self.collect_values(v)),
            Value::Array(items) => items.iter().for_each(|v| self.collect_values(v)),
            Value::Null => {}
            other => self.add(scalar_text(other)),
        }
    }

    fn collect(&mut self, value: &Value, path: &mut Vec<PathPart>, marked: &[SensitivePath]) {
        if is_marked(path, marked) {
            self.collect_values(value);
            return;
        }
        match value {
            Value::Object(map) => {
                for (key, item) in map {
                    if is_sensitive_key(key) {
                        self.collect_values(item);
                    }
                    path.push(PathPart::Key(key.clone()));
                    self.collect(item, path, marked);
                    path.pop();
                }
            }
            Value::Array(items) => {
                for (index, item) in items.iter().enumerate() {
                    path.push(PathPart::Index(index as i64));
                    self.collect(item, path, marked);
                    path.pop();
                }
            }
            _ => {}
        }
    }

    fn collect_headers(&mut self, headers: &Headers, paths: &[SensitivePath]) {
        let marked: Vec<SensitivePath> = paths
            .iter()
            .filter(|path| starts_with_key(path, "headers"))
            .map(|path| {
                path.iter()
                    .enumerate()
                    .map(|(index, part)| match part {
                        PathPart::Key(k) if index == 1 => PathPart::Key(k.to_lowercase()),
                        other => other.clone(),
                    })
                    .collect()
            })
            .collect();
        for (name, values) in headers {
            for (index, value) in values.iter().enumerate() {
                let path = [
                    PathPart::Key("headers".into()),
                    PathPart::Key(name.to_lowercase()),
                    PathPart::Index(index as i64),
                ];
                if is_sensitive_key(name) || is_marked(&path, &marked) {
                    self.add(value.clone());
                }
            }
        }
    }

    fn sanitize(&self, value: &Value, path: &mut Vec<PathPart>, marked: &[SensitivePath]) -> Value {
        if is_marked(path, marked) {
            return Value::String(REDACTED.into());
        }
        match value {
            Value::Object(map) => {
                let mut out = serde_json::Map::new();
                for (key, item) in map {
                    let clean = if is_sensitive_key(key) {
                        Value::String(REDACTED.into())
                    } else {
                        path.push(PathPart::Key(key.clone()));
                        let clean = self.sanitize(item, path, marked);
                        path.pop();
                        clean
                    };
                    out.insert(self.mask(key), clean);
                }
                Value::Object(out)
            }
            Value::Array(items) => Value::Array(
                items
                    .iter()
                    .enumerate()
                    .map(|(index, item)| {
                        path.push(PathPart::Index(index as i64));
                        let clean = self.sanitize(item, path, marked);
                        path.pop();
                        clean
                    })
                    .collect(),
            ),
            Value::String(text) => Value::String(self.mask(text)),
            Value::Null => Value::Null,
            other if self.0.contains(&scalar_text(other)) => Value::String(REDACTED.into()),
            other => other.clone(),
        }
    }
}

fn starts_with_key(path: &[PathPart], name: &str) -> bool {
    matches!(path.first(), Some(PathPart::Key(k)) if k == name)
}

fn is_marked(path: &[PathPart], marked: &[SensitivePath]) -> bool {
    marked.iter().any(|candidate| path.starts_with(candidate))
}

fn body_paths(paths: &[SensitivePath]) -> Vec<SensitivePath> {
    paths
        .iter()
        .filter(|path| starts_with_key(path, "body"))
        .map(|path| path[1..].to_vec())
        .collect()
}

fn limit(text: &str, max_bytes: usize, contains_sensitive_data: bool) -> Preview {
    if text.len() <= max_bytes {
        return Preview {
            text: text.to_owned(),
            truncated: false,
            contains_sensitive_data,
        };
    }
    let cut = &text[..text.floor_char_boundary(max_bytes)];
    Preview {
        // Dart's `utf8.decode` drops a leading byte order mark.
        text: cut.strip_prefix('\u{FEFF}').unwrap_or(cut).to_owned(),
        truncated: true,
        contains_sensitive_data,
    }
}

fn value_has_secret(value: &Value, secrets: &[String]) -> bool {
    match value {
        Value::Object(map) => map.iter().any(|(key, item)| {
            secrets.iter().any(|s| contains_secret(key, s)) || value_has_secret(item, secrets)
        }),
        Value::Array(items) => items.iter().any(|item| value_has_secret(item, secrets)),
        Value::Null => false,
        other => {
            let text = scalar_text(other);
            secrets.iter().any(|s| contains_secret(&text, s))
        }
    }
}

/// The response body as it may be shown.
pub fn redact(
    body: &str,
    valid_utf8: bool,
    headers: &Headers,
    rules: &Rules,
    max_bytes: usize,
) -> Preview {
    if rules.sensitive {
        return limit(REDACTED, max_bytes, true);
    }
    if !valid_utf8 {
        return limit("[invalid UTF-8]", max_bytes, true);
    }
    if rules
        .sensitive_paths
        .iter()
        .any(|p| starts_with_key(p, "text"))
    {
        return limit(REDACTED, max_bytes, true);
    }
    let mut secrets = Secrets::default();
    for value in rules.secret_values {
        secrets.add(value.clone());
    }
    let mut detected = Secrets::default();
    detected.collect_headers(headers, rules.sensitive_paths);
    let decoded = decode_body(body);
    let marked = body_paths(rules.sensitive_paths);
    if decoded.is_none() && !marked.is_empty() {
        return limit(REDACTED, max_bytes, true);
    }
    if let Some(value) = &decoded {
        detected.collect(value, &mut Vec::new(), &marked);
    }
    for value in &detected.0 {
        secrets.add(value.clone());
    }
    let text = match &decoded {
        Some(value) => dart_json_encode(&secrets.sanitize(value, &mut Vec::new(), &marked)),
        None => secrets.mask(body),
    };
    let sensitive_data = !rules.sensitive_paths.is_empty()
        || decoded.is_none()
        || !detected.0.is_empty()
        || rules.secret_values.iter().any(|secret| {
            contains_secret(body, secret)
                || headers.iter().any(|(name, values)| {
                    contains_secret(name, secret)
                        || values.iter().any(|v| contains_secret(v, secret))
                })
        })
        || decoded
            .as_ref()
            .is_some_and(|v| value_has_secret(v, rules.secret_values));
    limit(&text, max_bytes, sensitive_data)
}

/// Expected values of `equals` body assertions, safe to show next to the result.
pub fn redact_expected_values(
    body: &str,
    valid_utf8: bool,
    headers: &Headers,
    rules: &Rules,
    assertions: &[Value],
) -> HashMap<String, String> {
    let mut result = HashMap::new();
    if !valid_utf8
        || rules.sensitive
        || utf16_len(body) > 1024 * 1024
        || rules
            .sensitive_paths
            .iter()
            .any(|p| starts_with_key(p, "text"))
    {
        return result;
    }
    let Some(decoded) = decode_body(body) else {
        return result;
    };
    let mut secrets = Secrets::default();
    for value in rules.secret_values {
        secrets.add(value.clone());
    }
    secrets.collect_headers(headers, rules.sensitive_paths);
    let marked = body_paths(rules.sensitive_paths);
    secrets.collect(&decoded, &mut Vec::new(), &marked);
    let mut counts: HashMap<&str, usize> = HashMap::new();
    for id in assertions.iter().filter_map(|a| a.get("id")?.as_str()) {
        *counts.entry(id).or_default() += 1;
    }
    for assertion in assertions.iter().take(100) {
        let text = |key: &str| assertion.get(key).and_then(Value::as_str);
        let (Some(id), Some(path), Some(expected)) =
            (text("id"), text("path"), assertion.get("expected"))
        else {
            continue;
        };
        if counts.get(id) != Some(&1)
            || assertion.get("enabled") == Some(&Value::Bool(false))
            || text("source") != Some("body")
            || text("operator") != Some("equals")
            || !diagnostic_accepts(expected)
        {
            continue;
        }
        let Some(rest) = path.strip_prefix('$') else {
            continue;
        };
        let Ok(Reference::Step { path: at, .. }) =
            parse_expression(&format!("{{{{steps._.response.body{rest}}}}}"))
        else {
            continue;
        };
        let hidden = is_marked(&at, &marked)
            || at
                .iter()
                .any(|p| matches!(p, PathPart::Key(k) if is_sensitive_key(k)));
        let clean = if hidden {
            Value::String(REDACTED.into())
        } else {
            secrets.sanitize(expected, &mut at.clone(), &marked)
        };
        if let Some(encoded) = diagnostic_encode(&clean) {
            result.insert(id.to_owned(), encoded);
        }
    }
    result
}

/// Bounds a value before it is encoded or compared for display.
pub fn diagnostic_accepts(value: &Value) -> bool {
    let mut pending: Vec<(&Value, usize)> = vec![(value, 0)];
    let mut visited = 0usize;
    while let Some((current, depth)) = pending.pop() {
        visited += 1;
        if visited > 128 || depth > 8 {
            return false;
        }
        let room = 128i64 - visited as i64 - pending.len() as i64;
        match current {
            Value::String(text) if utf16_len(text) > 256 => return false,
            Value::Array(items) => {
                if items.len() as i64 > room {
                    return false;
                }
                pending.extend(items.iter().map(|item| (item, depth + 1)));
            }
            Value::Object(map) => {
                if map.len() as i64 > room {
                    return false;
                }
                for (key, item) in map {
                    if utf16_len(key) > 256 {
                        return false;
                    }
                    pending.push((item, depth + 1));
                }
            }
            _ => {}
        }
    }
    true
}

pub fn diagnostic_encode(value: &Value) -> Option<String> {
    if !diagnostic_accepts(value) {
        return None;
    }
    Some(dart_json_encode(value)).filter(|text| utf16_len(text) <= 512)
}
