//! Builds the request a pipeline step sends: the saved draft plus the step's overrides.
//! Port of `pipeline_request_preparer.dart`, `pipeline_request_overrides.dart` and
//! `pipeline_inherited_url.dart`. Fixtures: `migration/fixtures/pipeline_7b_prepare.json`.

use serde_json::Value;
use std::collections::HashMap;
use std::sync::LazyLock;

use regex::Regex;
use url::Url;

use super::values::ValueResolver;
use crate::failure::Failure;
use crate::json_format::dart_double;
use crate::request::{
    BodyType, HttpRequestDraft, PreparedRequest, RequestBody, encode_query_component,
    is_dart_space, prepare_with_url,
};
use crate::variables::VariableResolver;

static HEADER_NAME: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^[!#$%&'*+.^_`|~0-9A-Za-z-]+\z").expect("header pattern is valid")
});

const INVALID_OVERRIDE: &str = "Invalid request override.";

fn invalid() -> Failure {
    Failure::Validation(INVALID_OVERRIDE.into())
}

fn target_kind(item: &Value) -> Option<&str> {
    item.get("target")?.get("kind")?.as_str()
}

fn is_url_override(item: &Value) -> bool {
    item.get("target").is_some_and(Value::is_object) && target_kind(item) == Some("url")
}

/// Dart's `jsonEncode`: compact, doubles printed the Dart way.
pub fn dart_json_encode(value: &Value) -> String {
    fn write(out: &mut String, value: &Value) {
        match value {
            Value::Number(n) => match n.as_i64() {
                Some(i) => out.push_str(&i.to_string()),
                None => out.push_str(&dart_double(n.as_f64().unwrap_or(f64::NAN))),
            },
            Value::Array(items) => {
                out.push('[');
                for (index, item) in items.iter().enumerate() {
                    if index > 0 {
                        out.push(',');
                    }
                    write(out, item);
                }
                out.push(']');
            }
            Value::Object(map) => {
                out.push('{');
                for (index, (key, item)) in map.iter().enumerate() {
                    if index > 0 {
                        out.push(',');
                    }
                    out.push_str(&serde_json::to_string(key).unwrap_or_default());
                    out.push(':');
                    write(out, item);
                }
                out.push('}');
            }
            other => out.push_str(&serde_json::to_string(other).unwrap_or_default()),
        }
    }
    let mut out = String::new();
    write(&mut out, value);
    out
}

/// What `Uri.decodeQueryComponent` does with a name.
enum Decoded {
    Text(String),
    /// Bytes that are not UTF-8: Dart throws a `FormatException`.
    BadUtf8,
    /// A `%` not followed by two hex digits: Dart throws an `ArgumentError`, which nothing
    /// in the pipeline code catches (BUGS.md B18).
    BadEscape,
}

fn decode_name(raw: &str) -> Decoded {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        match bytes[at] {
            b'+' => out.push(b' '),
            b'%' => {
                let digit = |i: usize| bytes.get(i).and_then(|b| (*b as char).to_digit(16));
                match (digit(at + 1), digit(at + 2)) {
                    (Some(h), Some(l)) => {
                        out.push((h * 16 + l) as u8);
                        at += 2;
                    }
                    _ => return Decoded::BadEscape,
                }
            }
            b => out.push(b),
        }
        at += 1;
    }
    String::from_utf8(out).map_or(Decoded::BadUtf8, Decoded::Text)
}

/// First `delimiter` at or after `start` that is outside a `{{ }}` binding.
fn delimiter(text: &str, delimiter: u8, start: usize) -> Option<usize> {
    let bytes = text.as_bytes();
    let mut in_binding = false;
    let mut index = start;
    while index < bytes.len() {
        if !in_binding && bytes[index..].starts_with(b"{{") {
            in_binding = true;
            index += 1;
        } else if in_binding && bytes[index..].starts_with(b"}}") {
            in_binding = false;
            index += 1;
        } else if !in_binding && bytes[index] == delimiter {
            return Some(index);
        }
        index += 1;
    }
    None
}

/// Removes query values that a step override will replace.
pub fn filter_inherited_url(
    url: &str,
    overrides: &[Value],
    resolver: &VariableResolver,
) -> Result<String, Failure> {
    let mut keys: Vec<&str> = Vec::new();
    for item in overrides {
        let operation = item.get("operation").and_then(Value::as_str);
        if target_kind(item) == Some("query")
            && matches!(operation, Some("set" | "remove"))
            && let Some(key) = item["target"].get("key").and_then(Value::as_str)
        {
            keys.push(key);
        }
    }
    if keys.is_empty() {
        return Ok(url.to_owned());
    }
    let expanded = resolver.apply(url);
    let query = delimiter(&expanded, b'?', 0);
    let first_fragment = delimiter(&expanded, b'#', 0);
    let Some(query) = query else {
        return Ok(expanded);
    };
    if first_fragment.is_some_and(|f| f < query) {
        return Ok(expanded);
    }
    let fragment = delimiter(&expanded, b'#', query + 1);
    let query_end = fragment.unwrap_or(expanded.len());
    let mut kept: Vec<&str> = Vec::new();
    let mut start = query + 1;
    while start <= query_end {
        let next = delimiter(&expanded, b'&', start);
        let end = match next {
            Some(next) if next <= query_end => next,
            _ => query_end,
        };
        let pair = &expanded[start..end];
        let raw_name = match delimiter(pair, b'=', 0) {
            Some(equals) => &pair[..equals],
            None => pair,
        };
        let name = match decode_name(raw_name) {
            Decoded::Text(text) => text,
            Decoded::BadUtf8 => raw_name.to_owned(),
            Decoded::BadEscape => return Err(invalid()),
        };
        if !keys.contains(&name.as_str()) && !pair.is_empty() {
            kept.push(pair);
        }
        if end == query_end {
            break;
        }
        start = end + 1;
    }
    let tail = fragment.map_or("", |f| &expanded[f..]);
    let joined = if kept.is_empty() {
        String::new()
    } else {
        format!("?{}", kept.join("&"))
    };
    Ok(format!("{}{joined}{tail}", &expanded[..query]))
}

fn query_values(value: &Value) -> Result<Vec<String>, Failure> {
    match value {
        Value::String(text) => Ok(vec![text.clone()]),
        Value::Array(items) => items
            .iter()
            .map(|item| item.as_str().map(str::to_owned).ok_or_else(invalid))
            .collect(),
        _ => Err(invalid()),
    }
}

fn set_query(url: &mut Url, key: &str, values: &[String]) -> Result<(), Failure> {
    let entries: Vec<String> = match url.query() {
        Some(query) if !query.is_empty() => query.split('&').map(str::to_owned).collect(),
        _ => Vec::new(),
    };
    let replacements: Vec<String> = values
        .iter()
        .map(|value| {
            format!(
                "{}={}",
                encode_query_component(key),
                encode_query_component(value)
            )
        })
        .collect();
    let mut result: Vec<String> = Vec::new();
    let mut inserted = false;
    for entry in entries {
        let raw = entry.split('=').next().unwrap_or("");
        let Decoded::Text(name) = decode_name(raw) else {
            return Err(invalid());
        };
        if name == key {
            if !inserted {
                result.extend(replacements.iter().cloned());
            }
            inserted = true;
        } else {
            result.push(entry);
        }
    }
    if !inserted {
        result.extend(replacements);
    }
    if result.is_empty() {
        // Dart cuts the text at the first `?` anywhere, even one inside the fragment
        // (BUGS.md B19), so `https://h/#a?b` loses `?b`. Ported as it is.
        let text = url.to_string();
        if let Some(question) = text.find('?') {
            let tail = text[question..]
                .find('#')
                .map_or("", |hash| &text[question + hash..]);
            *url = Url::parse(&format!("{}{tail}", &text[..question])).map_err(|_| invalid())?;
        }
    } else {
        url.set_query(Some(&result.join("&")));
    }
    Ok(())
}

/// Applies non-URL overrides (and any URL one) to a prepared request.
pub fn apply_overrides(
    request: PreparedRequest,
    body_type: BodyType,
    overrides: &[Value],
    resolver: &ValueResolver,
) -> Result<PreparedRequest, Failure> {
    let mut url = request.url;
    let mut body = request.body;
    let mut multipart = request.multipart;
    let mut headers = request.headers;
    let (mut body_changed, mut content_type_overridden) = (false, false);
    let ordered = overrides
        .iter()
        .filter(|item| is_url_override(item))
        .chain(overrides.iter().filter(|item| !is_url_override(item)));
    for item in ordered {
        let target = item
            .get("target")
            .filter(|t| t.is_object())
            .ok_or_else(invalid)?;
        let operation = item.get("operation").and_then(Value::as_str);
        let (set, operation) = match operation {
            Some(op @ ("set" | "remove")) => (op == "set", op),
            _ => return Err(invalid()),
        };
        let value = if set {
            let raw = item.get("value").ok_or_else(invalid)?;
            Some(
                resolver
                    .resolve(raw)
                    .map_err(|e| Failure::Validation(e.0.into()))?,
            )
        } else {
            None
        };
        let key = target.get("key");
        match target.get("kind").and_then(Value::as_str) {
            Some("url") => {
                let Some(Value::String(text)) = &value else {
                    return Err(invalid());
                };
                if operation != "set" {
                    return Err(invalid());
                }
                let parsed = Url::parse(text.trim_matches(is_dart_space)).map_err(|_| invalid())?;
                if !matches!(parsed.scheme(), "http" | "https")
                    || parsed.host_str().is_none_or(str::is_empty)
                {
                    return Err(invalid());
                }
                url = parsed;
            }
            Some("header") => {
                let Some(Value::String(name)) = key else {
                    return Err(invalid());
                };
                if !HEADER_NAME.is_match(name) {
                    return Err(invalid());
                }
                let lower = name.to_lowercase();
                headers.retain(|(existing, _)| existing.to_lowercase() != lower);
                if lower == "content-type" {
                    content_type_overridden = true;
                }
                if set {
                    match &value {
                        Some(Value::String(text)) if !text.contains(['\r', '\n']) => {
                            headers.push((name.clone(), text.clone()));
                        }
                        _ => return Err(invalid()),
                    }
                }
            }
            Some("query") => {
                let Some(Value::String(name)) = key else {
                    return Err(invalid());
                };
                if name.is_empty() {
                    return Err(invalid());
                }
                let values = match &value {
                    Some(v) => query_values(v)?,
                    None => Vec::new(),
                };
                set_query(&mut url, name, &values)?;
            }
            Some("body") => {
                body_changed = true;
                match (&value, body_type) {
                    (None, _) => {
                        body = None;
                        multipart = None;
                    }
                    (Some(v), BodyType::Json) => {
                        body = Some(dart_json_encode(v));
                        multipart = None;
                    }
                    (Some(Value::String(text)), BodyType::Raw | BodyType::None) => {
                        body = Some(text.clone());
                        multipart = None;
                    }
                    _ => return Err(invalid()),
                }
            }
            _ => return Err(invalid()),
        }
    }
    if body_changed
        && body.is_some()
        && !content_type_overridden
        && !headers
            .iter()
            .any(|(name, _)| name.to_lowercase() == "content-type")
    {
        let kind = if body_type == BodyType::Json {
            "application/json"
        } else {
            "text/plain"
        };
        headers.push(("Content-Type".into(), kind.into()));
    }
    Ok(PreparedRequest {
        method: request.method,
        url,
        headers,
        body,
        multipart,
    })
}

/// Builds the effective request for one step.
pub fn prepare_step_request(
    draft: &HttpRequestDraft,
    overrides: &[Value],
    resolver: &ValueResolver,
) -> Result<PreparedRequest, Failure> {
    let mut resolved_url: Option<String> = None;
    for item in overrides.iter().filter(|item| is_url_override(item)) {
        if item.get("operation").and_then(Value::as_str) != Some("set")
            || item.get("value").is_none()
        {
            return Err(Failure::Validation("Invalid URL override.".into()));
        }
        let value = resolver
            .resolve(&item["value"])
            .map_err(|e| Failure::Validation(e.0.into()))?;
        let Value::String(text) = value else {
            return Err(Failure::Validation("Invalid URL override.".into()));
        };
        resolved_url = Some(text);
    }
    let variables = VariableResolver::new(resolver.environment);
    let filtered = filter_inherited_url(&draft.url, overrides, &variables)?;
    let overrides_body = overrides
        .iter()
        .any(|item| target_kind(item) == Some("body") && item["target"].is_object());
    let adjusted = HttpRequestDraft {
        url: filtered,
        body: if overrides_body {
            RequestBody::default()
        } else {
            draft.body.clone()
        },
        ..draft.clone()
    };
    let prepared = prepare_with_url(&adjusted, resolver.environment, resolved_url.as_deref())?;
    let rest: Vec<Value> = overrides
        .iter()
        .filter(|item| !is_url_override(item))
        .cloned()
        .collect();
    apply_overrides(prepared, draft.body.kind, &rest, resolver)
}

/// Used by the runner and preflight: the environment as plain text values.
pub type Environment = HashMap<String, String>;
