//! One session-owned boundary for diagnostic copies, before buffers or logs.
//! Operation results never pass through it. Ports `McpDiagnosticSanitizer`.

use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::LazyLock;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use regex::{Captures, NoExpand, Regex, RegexBuilder};
use serde_json::{Map, Value};

use super::model::is_credential_header;
use crate::pipeline::redactor::encode_component;
use crate::request::{encode_query_component, is_dart_space};

const MARKER: &str = "[REDACTED]";
const QUERY_KEYS: [&str; 8] = [
    "token",
    "access_token",
    "refresh_token",
    "api_key",
    "key",
    "secret",
    "password",
    "code",
];
/// Dart's `\s`.
const SPACE: &str = r"\t\n\x0B\x0C\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}";

fn pattern(source: &str) -> Regex {
    Regex::new(source).expect("valid pattern")
}

static QUERY: LazyLock<Regex> = LazyLock::new(|| {
    pattern(&format!(
        r#"([?&])([^=&{SPACE}"'<>#]+)=([^&#{SPACE}"'<>]*)"#
    ))
});
static HEADER_LINE: LazyLock<Regex> = LazyLock::new(|| {
    pattern(&format!(
        r"((?:(?-u:\b)(?i-u:authorization|proxy-authorization|cookie|set-cookie|x-api-key)|-(?i-u:token|key|secret))[{SPACE}]*:[{SPACE}]*)[^\r\n]*"
    ))
});
static JSON_HEADER: LazyLock<Regex> = LazyLock::new(|| {
    pattern(&format!(
        r#"((?:"(?i-u:authorization|proxy-authorization|cookie|set-cookie|x-api-key)|-(?i-u:token|key|secret))"[{SPACE}]*:[{SPACE}]*)"#
    ))
});
static AUTH_SCHEME: LazyLock<Regex> = LazyLock::new(|| {
    pattern(&format!(
        r"^[{SPACE}]*(?i-u:Bearer|Basic)[{SPACE}]+([^{SPACE}]+)[{SPACE}]*$"
    ))
});

fn credential(key: &str) -> bool {
    is_credential_header(key) || key.to_lowercase() == "set-cookie"
}

/// `Uri.decodeQueryComponent`; `None` where Dart throws.
fn decode_query(text: &str) -> Option<String> {
    let mut bytes = Vec::with_capacity(text.len());
    let mut rest = text.bytes();
    while let Some(byte) = rest.next() {
        bytes.push(match byte {
            b'+' => b' ',
            b'%' => {
                let high = (rest.next()? as char).to_digit(16)?;
                let low = (rest.next()? as char).to_digit(16)?;
                (high * 16 + low) as u8
            }
            other => other,
        });
    }
    String::from_utf8(bytes).ok()
}

/// A literal pattern in which the hex digits of `%XX` match in either case.
fn secret_pattern(value: &str) -> String {
    let mut out = String::new();
    let mut at = 0;
    let bytes = value.as_bytes();
    let mut i = 0;
    while i + 2 < bytes.len() {
        if bytes[i] == b'%' && bytes[i + 1].is_ascii_hexdigit() && bytes[i + 2].is_ascii_hexdigit()
        {
            out.push_str(&regex::escape(&value[at..i]));
            out.push('%');
            for &digit in &bytes[i + 1..i + 3] {
                if digit.is_ascii_digit() {
                    out.push(digit as char);
                } else {
                    out.push('[');
                    out.push(digit.to_ascii_lowercase() as char);
                    out.push(digit.to_ascii_uppercase() as char);
                    out.push(']');
                }
            }
            i += 3;
            at = i;
        } else {
            i += 1;
        }
    }
    out.push_str(&regex::escape(&value[at..]));
    out
}

/// The value inside a `=?base64?...?=` header.
fn sentinel(value: &str) -> Option<String> {
    let inner = value.strip_prefix("=?base64?")?.strip_suffix("?=")?;
    String::from_utf8(STANDARD.decode(inner).ok()?).ok()
}

pub type Headers = BTreeMap<String, Vec<String>>;

#[derive(Default)]
pub struct Sanitizer {
    values: BTreeSet<String>,
    secrets: Option<Regex>,
    /// Set when the pattern could not be built: then nothing is shown.
    broken: bool,
}

impl Sanitizer {
    pub fn new(secret_values: &[String]) -> Sanitizer {
        let mut sanitizer = Sanitizer::default();
        sanitizer.add_secrets(secret_values);
        sanitizer
    }

    pub fn add_secrets(&mut self, values: &[String]) {
        let mut added = false;
        for value in values.iter().filter(|v| !v.is_empty()) {
            let lines = value.split(['\r', '\n']).filter(|p| !p.is_empty());
            for value in std::iter::once(value.as_str()).chain(lines) {
                let escaped = Value::from(value).to_string();
                for variant in [
                    value.to_owned(),
                    encode_component(value),
                    encode_query_component(value),
                    format!("=?base64?{}?=", STANDARD.encode(value)),
                    escaped[1..escaped.len() - 1].to_owned(),
                ] {
                    added |= self.values.insert(variant);
                }
            }
        }
        if !added {
            return;
        }
        let mut sorted: Vec<&String> = self.values.iter().collect();
        sorted.sort_by_key(|v| std::cmp::Reverse(v.encode_utf16().count()));
        let source: Vec<String> = sorted.into_iter().map(|v| secret_pattern(v)).collect();
        self.secrets = RegexBuilder::new(&source.join("|"))
            .size_limit(256 * 1024 * 1024)
            .build()
            .ok();
        self.broken = self.secrets.is_none();
    }

    fn remember_headers(&mut self, headers: &Headers) {
        let mut values = Vec::new();
        for (key, list) in headers.iter().filter(|(key, _)| credential(key)) {
            let name = key.to_lowercase();
            for value in list {
                values.push(value.clone());
                if let Some(token) = AUTH_SCHEME.captures(value) {
                    values.push(token[1].to_owned());
                }
                if name == "cookie" || name == "set-cookie" {
                    let take = if name == "set-cookie" { 1 } else { usize::MAX };
                    for part in value.split(';').take(take) {
                        if let Some((_, secret)) = part.split_once('=') {
                            values.push(secret.trim_matches(is_dart_space).to_owned());
                        }
                    }
                }
            }
        }
        self.add_secrets(&values);
    }

    /// Replaces the known secret values and nothing else, for content that is shown as
    /// it came.
    pub fn known(&self, text: &str) -> String {
        if self.broken {
            return MARKER.to_owned();
        }
        match &self.secrets {
            None => text.to_owned(),
            Some(secrets) => secrets.replace_all(text, NoExpand(MARKER)).into_owned(),
        }
    }

    pub fn text(&self, value: &str) -> String {
        if self.broken {
            return MARKER.to_owned();
        }
        let clean = QUERY.replace_all(value, |m: &Captures| {
            match decode_query(&m[2]).map(|key| key.to_lowercase()) {
                Some(key) if QUERY_KEYS.contains(&key.as_str()) => {
                    format!("{}{}={MARKER}", &m[1], &m[2])
                }
                _ => m[0].to_owned(),
            }
        });
        let clean = redact_json_headers(&clean);
        let clean = HEADER_LINE.replace_all(&clean, |m: &Captures| format!("{}{MARKER}", &m[1]));
        match &self.secrets {
            None => clean.into_owned(),
            Some(secrets) => clean
                .split(MARKER)
                .map(|part| secrets.replace_all(part, NoExpand(MARKER)))
                .collect::<Vec<_>>()
                .join(MARKER),
        }
    }

    fn remember_json_headers(&mut self, value: &Value) {
        match value {
            Value::Object(map) => {
                for (key, value) in map {
                    if credential(key) {
                        let list = match value {
                            Value::Array(list) => list.iter().collect(),
                            other => vec![other],
                        };
                        let strings = list
                            .into_iter()
                            .filter_map(Value::as_str)
                            .map(str::to_owned)
                            .collect();
                        self.remember_headers(&Headers::from([(key.clone(), strings)]));
                    } else {
                        self.remember_json_headers(value);
                    }
                }
            }
            Value::Array(list) => list.iter().for_each(|v| self.remember_json_headers(v)),
            _ => {}
        }
    }

    fn clean_json(&self, value: &Value) -> Value {
        match value {
            Value::Object(map) => Value::Object(
                map.iter()
                    .map(|(key, value)| {
                        let value = if credential(key) {
                            Value::from(MARKER)
                        } else {
                            self.clean_json(value)
                        };
                        (self.text(key), value)
                    })
                    .collect::<Map<_, _>>(),
            ),
            Value::Array(list) => list.iter().map(|v| self.clean_json(v)).collect(),
            Value::String(text) => Value::from(self.text(text)),
            other => other.clone(),
        }
    }

    /// A clean copy. Credential values seen here are remembered for later text.
    pub fn json(&mut self, value: &Value) -> Value {
        self.remember_json_headers(value);
        self.clean_json(value)
    }

    /// The wire text with secrets removed, and whether anything changed.
    pub fn frame(&mut self, wire: &str) -> (String, bool) {
        let sanitized: Cow<str> = match serde_json::from_str::<Value>(wire) {
            Ok(original) => {
                let clean = self.json(&original);
                if clean == original {
                    Cow::Borrowed(wire)
                } else {
                    Cow::Owned(clean.to_string())
                }
            }
            Err(_) => Cow::Owned(self.text(wire)),
        };
        let redacted = sanitized != wire;
        (sanitized.into_owned(), redacted)
    }

    pub fn headers(&mut self, values: &Headers) -> Headers {
        self.remember_headers(values);
        // Learn credentials from decoded values before cleaning any header, so
        // an earlier echo cannot reveal what a later sentinel declares.
        for (key, list) in values {
            for decoded in list.iter().filter_map(|v| sentinel(v)) {
                self.remember_headers(&Headers::from([(key.clone(), vec![decoded.clone()])]));
                if let Ok(json) = serde_json::from_str::<Value>(&decoded) {
                    self.remember_json_headers(&json);
                }
            }
        }
        let mut out = Headers::new();
        for (key, list) in values {
            let list = if credential(key) {
                vec![MARKER.to_owned()]
            } else {
                list.iter()
                    .map(|value| match sentinel(value) {
                        Some(decoded) => {
                            let (clean, _) = self.frame(&decoded);
                            format!("=?base64?{}?=", STANDARD.encode(clean))
                        }
                        None => self.text(value),
                    })
                    .collect()
            };
            out.insert(self.text(key), list);
        }
        out
    }
}

/// Replaces the value after a quoted credential name, also in broken JSON.
fn redact_json_headers(value: &str) -> Cow<'_, str> {
    let bytes = value.as_bytes();
    let mut out = String::new();
    let mut at = 0;
    for found in JSON_HEADER.find_iter(value) {
        if found.start() < at {
            continue;
        }
        let mut end = found.end();
        if bytes.get(end) == Some(&b'"') {
            end += 1;
            while end < bytes.len() {
                let byte = bytes[end];
                end += 1;
                if byte == b'\\' && end < bytes.len() {
                    end += 1;
                } else if byte == b'"' {
                    break;
                }
            }
        } else {
            while end < bytes.len() && !matches!(bytes[end], b'\n' | b'\r') {
                end += 1;
            }
        }
        // An escape may have stepped into the middle of a character.
        while !value.is_char_boundary(end) {
            end += 1;
        }
        out.push_str(&value[at..found.end()]);
        out.push_str("\"[REDACTED]\"");
        at = end;
    }
    if at == 0 {
        return Cow::Borrowed(value);
    }
    out.push_str(&value[at..]);
    Cow::Owned(out)
}
