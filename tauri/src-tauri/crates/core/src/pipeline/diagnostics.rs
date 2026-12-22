//! Bounded, session-only description of the request a step sent.
//! Port of `pipeline_request_diagnostics.dart` (`savedDestination` belongs to the editor).

use serde::Serialize;
use std::sync::LazyLock;

use regex::Regex;
use ts_rs::TS;
use url::Url;

use super::redactor::{Rules, contains_secret, diagnostic_accepts, redact};
use super::sensitivity::query_parameters;
use crate::request::{PreparedRequest, is_dart_space};

static VISIBLE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[\x21-\x7e]+\z").expect("visible pattern is valid"));

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub enum BodyFormat {
    Json,
    Form,
    Multipart,
    Text,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub struct Diagnostics {
    pub method: String,
    pub destination: String,
    pub header_count: usize,
    pub has_body: bool,
    pub header_names: Vec<String>,
    pub query_names: Vec<String>,
    pub body_preview: Option<String>,
    pub body_format: Option<BodyFormat>,
    pub invalid_json: bool,
    pub repeated_query_total: Option<usize>,
    pub body_hidden: bool,
    pub body_over_preview_limit: bool,
}

fn utf16_len(text: &str) -> usize {
    text.encode_utf16().count()
}

/// `text` is already lower case; the secret's variants are lowered to match.
fn holds_secret(text: &str, secrets: &[String]) -> bool {
    secrets
        .iter()
        .any(|secret| !secret.is_empty() && contains_secret(text, &secret.to_lowercase()))
}

fn body_format(request: &PreparedRequest) -> Option<BodyFormat> {
    if request.multipart.is_some() {
        return Some(BodyFormat::Multipart);
    }
    request.body.as_ref()?;
    let content_type = request
        .headers
        .iter()
        .find(|(name, _)| name.to_lowercase() == "content-type")
        .map(|(_, value)| {
            value
                .split(';')
                .next()
                .unwrap_or("")
                .trim_matches(is_dart_space)
                .to_lowercase()
        });
    Some(match content_type.as_deref() {
        Some("application/json") => BodyFormat::Json,
        Some("application/x-www-form-urlencoded") => BodyFormat::Form,
        Some("multipart/form-data") => BodyFormat::Multipart,
        Some("text/plain") => BodyFormat::Text,
        Some(other) if other.ends_with("+json") => BodyFormat::Json,
        _ => BodyFormat::Other,
    })
}

fn nests_at_most_eight(body: &str) -> bool {
    let (mut depth, mut quoted, mut escaped) = (0i64, false, false);
    for byte in body.bytes() {
        if escaped {
            escaped = false;
        } else if quoted && byte == b'\\' {
            escaped = true;
        } else if byte == b'"' {
            quoted = !quoted;
        } else if quoted {
        } else if byte == b'[' || byte == b'{' {
            depth += 1;
            if depth > 8 {
                return false;
            }
        } else if byte == b']' || byte == b'}' {
            depth -= 1;
        }
    }
    true
}

/// Preview text, whether it was too big to show, and whether the JSON is broken.
fn body_preview(
    body: Option<&str>,
    format: Option<BodyFormat>,
    secrets: &[String],
) -> (Option<String>, bool, bool) {
    let Some(body) = body.filter(|_| format == Some(BodyFormat::Json)) else {
        return (None, false, false);
    };
    let limited = (None, true, false);
    if utf16_len(body) > 8192 || !nests_at_most_eight(body) {
        return limited;
    }
    let Some(decoded) = super::assertions::decode_body(body) else {
        return (None, false, true);
    };
    if !diagnostic_accepts(&decoded) {
        return limited;
    }
    let rules = Rules {
        sensitive: false,
        sensitive_paths: &[],
        secret_values: secrets,
    };
    let preview = redact(body, true, &[], &rules, 4096);
    if preview.truncated {
        limited
    } else {
        (Some(preview.text), false, false)
    }
}

/// At most 32 names, hiding any that are odd, long or hold a secret.
fn names(all: &[&str], sensitive: bool, secrets: &[String]) -> Vec<String> {
    if all.is_empty() {
        return Vec::new();
    }
    if sensitive {
        return vec!["[names hidden]".into()];
    }
    let mut result: Vec<String> = all
        .iter()
        .take(32)
        .map(|name| {
            let hidden = utf16_len(name) > 80
                || !VISIBLE.is_match(name)
                || holds_secret(&name.to_lowercase(), secrets);
            if hidden {
                "[name hidden]".into()
            } else {
                (*name).to_owned()
            }
        })
        .collect();
    if all.len() > 32 {
        result.push("[more omitted]".into());
    }
    result
}

fn query_details(url: &Url, sensitive: bool, secrets: &[String]) -> (Vec<String>, Option<usize>) {
    let Some(query) = url.query() else {
        return (Vec::new(), None);
    };
    let hidden = (vec!["[names hidden]".to_owned()], None);
    if sensitive || query.len() > 8192 {
        return hidden;
    }
    let Some(all) = query_parameters(query) else {
        return hidden;
    };
    let count: usize = all.iter().map(|(_, n)| n).sum();
    let keys: Vec<&str> = all.iter().map(|(name, _)| name.as_str()).collect();
    (
        names(&keys, false, secrets),
        (count > all.len()).then_some(count),
    )
}

/// Scheme, host and port only; the path and query are reduced to markers.
pub fn protected_destination(url: &Url, sensitive: bool, secrets: &[String]) -> String {
    let hidden = "[destination hidden]".to_owned();
    let host = url
        .host_str()
        .unwrap_or("")
        .trim_start_matches('[')
        .trim_end_matches(']');
    if sensitive
        || !matches!(url.scheme(), "http" | "https")
        || host.is_empty()
        || host.len() > 253
        || holds_secret(&host.to_lowercase(), secrets)
    {
        return hidden;
    }
    let host = if host.contains(':') {
        format!("[{host}]")
    } else {
        host.to_owned()
    };
    let port = url.port().map_or(String::new(), |p| format!(":{p}"));
    let path = if matches!(url.path(), "" | "/") {
        ""
    } else {
        "/[path hidden]"
    };
    let query = if url.query().is_some() {
        "?[query hidden]"
    } else {
        ""
    };
    format!("{}://{host}{port}{path}{query}", url.scheme())
}

pub fn describe(request: &PreparedRequest, sensitive: bool, secrets: &[String]) -> Diagnostics {
    let format = if sensitive {
        None
    } else {
        body_format(request)
    };
    let (preview, over_limit, invalid_json) =
        body_preview(request.body.as_deref(), format, secrets);
    let (query_names, repeated_query_total) = query_details(&request.url, sensitive, secrets);
    let header_names: Vec<&str> = request.headers.iter().map(|(n, _)| n.as_str()).collect();
    let has_body = request.body.is_some() || request.multipart.is_some();
    Diagnostics {
        method: request.method.as_str().to_owned(),
        destination: protected_destination(&request.url, sensitive, secrets),
        header_count: request.headers.len(),
        has_body,
        header_names: names(&header_names, sensitive, secrets),
        query_names,
        body_preview: preview,
        body_format: format,
        invalid_json,
        repeated_query_total,
        body_hidden: sensitive && has_body,
        body_over_preview_limit: over_limit,
    }
}
