//! Which requests carry secrets. Port of `pipeline_input_sensitivity.dart`,
//! `pipeline_secret_keys.dart` and `isSensitivePipelineQuery`.

use serde_json::Value;
use std::collections::{HashMap, HashSet};

use super::model::Step;
use super::values::ValueResolver;
use crate::request::{BodyType, HttpRequestDraft, RequestAuth, is_js_space};
use crate::variables::{VariableResolver, names_in};

const SENSITIVE_HEADERS: [&str; 5] = [
    "authorization",
    "proxy-authorization",
    "cookie",
    "set-cookie",
    "x-api-key",
];

pub fn is_sensitive_query(name: &str) -> bool {
    let plain: String = name
        .to_lowercase()
        .chars()
        .filter(|c| !(*c == '-' || *c == '_' || is_js_space(*c)))
        .collect();
    [
        "token",
        "accesstoken",
        "refreshtoken",
        "idtoken",
        "apikey",
        "password",
        "secret",
        "clientsecret",
        "authorization",
    ]
    .contains(&plain.as_str())
}

/// Secrecy spreads through environment variables that refer to a secret one.
pub fn secret_keys(values: &HashMap<String, String>, secrets: &HashSet<String>) -> HashSet<String> {
    let mut result = secrets.clone();
    loop {
        let found: Vec<String> = values
            .iter()
            .filter(|(key, value)| {
                !result.contains(*key) && names_in(value).iter().any(|n| result.contains(n))
            })
            .map(|(key, _)| key.clone())
            .collect();
        if found.is_empty() {
            return result;
        }
        result.extend(found);
    }
}

/// Percent decoding the way a parsed Dart `Uri` reads it back: a stray `%` stays.
/// `None` when the bytes are not UTF-8.
fn decode_parsed(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let digit = |i: usize| bytes.get(i).and_then(|b| (*b as char).to_digit(16));
        match (bytes[at], digit(at + 1), digit(at + 2)) {
            (b'%', Some(h), Some(l)) => {
                out.push((h * 16 + l) as u8);
                at += 2;
            }
            (b'+', ..) => out.push(b' '),
            (b, ..) => out.push(b),
        }
        at += 1;
    }
    String::from_utf8(out).ok()
}

/// `Uri.queryParametersAll`: each name in first-seen order with how often it appears.
/// `None` where Dart throws a `FormatException`.
pub fn query_parameters(query: &str) -> Option<Vec<(String, usize)>> {
    let mut found: Vec<(String, usize)> = Vec::new();
    for pair in query.split('&') {
        let name = match pair.find('=') {
            None if pair.is_empty() => continue,
            None => pair,
            Some(at) => {
                decode_parsed(&pair[at + 1..])?;
                &pair[..at]
            }
        };
        let name = decode_parsed(name)?;
        match found.iter_mut().find(|(existing, _)| *existing == name) {
            Some(entry) => entry.1 += 1,
            None => found.push((name, 1)),
        }
    }
    Some(found)
}

fn has_sensitive_query(url: &str) -> bool {
    if crate::dart_uri::parse(url).is_none() {
        return false;
    }
    let before_fragment = url.split('#').next().unwrap_or(url);
    let Some((_, query)) = before_fragment.split_once('?') else {
        return false;
    };
    query_parameters(query).is_some_and(|all| all.iter().any(|(name, _)| is_sensitive_query(name)))
}

/// Object keys anywhere below `value` that name a secret. Very large values count as secret.
fn has_sensitive_fields(value: &Value) -> bool {
    let mut pending = vec![value];
    let mut visited = 0;
    while let Some(node) = pending.pop() {
        visited += 1;
        if visited > 10000 {
            return true;
        }
        match node {
            Value::Object(map) => {
                for (key, item) in map {
                    if is_sensitive_query(key) {
                        return true;
                    }
                    pending.push(item);
                }
            }
            Value::Array(items) => pending.extend(items),
            _ => {}
        }
    }
    false
}

fn sensitive_json(text: &str, variables: &VariableResolver) -> bool {
    let too_long = |t: &str| t.encode_utf16().count() > 65536;
    if too_long(text) {
        return true;
    }
    let resolved = variables.resolve(text);
    if !resolved.unresolved.is_empty() || too_long(&resolved.text) {
        return true;
    }
    let (mut depth, mut in_string, mut escaped) = (0i64, false, false);
    for byte in resolved.text.bytes() {
        if in_string {
            if escaped {
                escaped = false;
            } else if byte == b'\\' {
                escaped = true;
            } else if byte == b'"' {
                in_string = false;
            }
        } else if byte == b'"' {
            in_string = true;
        } else if byte == b'{' || byte == b'[' {
            depth += 1;
            if depth > 64 {
                return true;
            }
        } else if byte == b'}' || byte == b']' {
            depth -= 1;
        }
    }
    super::assertions::decode_body(&resolved.text).is_none_or(|v| has_sensitive_fields(&v))
}

fn target_kind(item: &Value) -> Option<&str> {
    item.get("target")?.get("kind")?.as_str()
}

/// Whether the request this step sends carries anything secret.
pub fn contains_secrets(step: &Step, draft: &HttpRequestDraft, resolver: &ValueResolver) -> bool {
    for item in &step.overrides {
        if item.get("operation").and_then(Value::as_str) != Some("set") {
            continue;
        }
        let raw = item.get("value").cloned().unwrap_or(Value::Null);
        let resolved = resolver.resolve_tracked(&raw).ok();
        if resolved.as_ref().is_some_and(|r| r.sensitive) {
            return true;
        }
        let kind = target_kind(item);
        let value = resolved.as_ref().map(|r| &r.value);
        let text = value.and_then(Value::as_str);
        let key = item
            .get("target")
            .and_then(|t| t.get("key"))
            .and_then(Value::as_str);
        let secret = match kind {
            Some("body") => {
                (draft.body.kind != BodyType::Json && text.is_some_and(|t| !t.is_empty()))
                    || has_sensitive_fields(&raw)
                    || value.is_some_and(has_sensitive_fields)
            }
            Some("url") => text.is_some_and(has_sensitive_query),
            Some("header") => {
                key.is_some_and(|k| SENSITIVE_HEADERS.contains(&k.to_lowercase().as_str()))
            }
            Some("query") => key.is_some_and(is_sensitive_query),
            _ => false,
        };
        if secret {
            return true;
        }
    }
    if !matches!(draft.auth, RequestAuth::None) || has_sensitive_query(&draft.url) {
        return true;
    }
    let variables = VariableResolver::new(resolver.environment);
    let mut inputs: Vec<&str> = vec![&draft.url];
    for header in draft.headers.iter().filter(|h| h.enabled) {
        if SENSITIVE_HEADERS.contains(&header.key.to_lowercase().as_str()) {
            return true;
        }
        inputs.extend([header.key.as_str(), header.value.as_str()]);
    }
    if !step
        .overrides
        .iter()
        .any(|item| target_kind(item) == Some("body"))
    {
        let body = &draft.body;
        if matches!(body.kind, BodyType::Raw | BodyType::Graphql) && !body.text.is_empty() {
            return true;
        }
        if body.kind == BodyType::Json && sensitive_json(&body.text, &variables) {
            return true;
        }
        inputs.push(&body.text);
        if let Some(graphql) = &body.graphql {
            inputs.push(&graphql.variables);
        }
        for field in body.fields.iter().filter(|f| f.enabled) {
            let key = variables.resolve(&field.key);
            if !key.unresolved.is_empty() || is_sensitive_query(&key.text) {
                return true;
            }
            inputs.extend([field.key.as_str(), field.value.as_str()]);
        }
    }
    inputs.iter().any(|text| {
        names_in(text)
            .iter()
            .any(|name| resolver.secret_environment_keys.contains(name))
    })
}
