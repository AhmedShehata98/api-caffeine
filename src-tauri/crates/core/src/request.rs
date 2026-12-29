//! Turns a request being edited into the request that goes on the wire.
//! Port of `DraftVariableResolver`, `RequestBuilder` and `SendRequestService.prepare`
//! (`flutter/lib/modules/requests/services/`). Fixtures: `migration/fixtures/requests.json`.

use std::collections::HashMap;
use std::sync::LazyLock;

use base64::{Engine, engine::general_purpose::STANDARD};
use regex::Regex;
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use url::Url;

use crate::failure::Failure;
use crate::graphql;
use crate::variables::VariableResolver;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "UPPERCASE")]
#[ts(export, export_to = "request.ts")]
pub enum HttpMethod {
    #[default]
    Get,
    Post,
    Put,
    Patch,
    Delete,
    Head,
    Options,
}

impl HttpMethod {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Get => "GET",
            Self::Post => "POST",
            Self::Put => "PUT",
            Self::Patch => "PATCH",
            Self::Delete => "DELETE",
            Self::Head => "HEAD",
            Self::Options => "OPTIONS",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, export_to = "request.ts")]
pub struct KeyValue {
    pub key: String,
    pub value: String,
    pub enabled: bool,
}

impl Default for KeyValue {
    fn default() -> Self {
        Self {
            key: String::new(),
            value: String::new(),
            enabled: true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "request.ts")]
pub enum ApiKeyLocation {
    #[default]
    Header,
    Query,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
#[ts(export, export_to = "request.ts")]
pub enum RequestAuth {
    #[default]
    None,
    Bearer {
        #[serde(default)]
        token: String,
    },
    Basic {
        #[serde(default)]
        username: String,
        #[serde(default)]
        password: String,
    },
    ApiKey {
        #[serde(default)]
        name: String,
        #[serde(default)]
        value: String,
        #[serde(default)]
        location: ApiKeyLocation,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "request.ts")]
pub enum BodyType {
    #[default]
    None,
    Json,
    FormData,
    UrlEncoded,
    Raw,
    Graphql,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, export_to = "request.ts")]
pub struct RequestBody {
    #[serde(rename = "type")]
    #[ts(rename = "type")]
    pub kind: BodyType,
    /// The content of a JSON or raw body, or the GraphQL query.
    pub text: String,
    pub fields: Vec<KeyValue>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub graphql: Option<GraphqlBody>,
}

/// What a GraphQL request holds besides its query. `variables` and
/// `connection_payload` are text, so unfinished JSON survives a save.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, export_to = "request.ts")]
pub struct GraphqlBody {
    pub variables: String,
    pub operation_name: String,
    pub subscription_url: String,
    pub connection_payload: String,
}

/// A request in the builder. `url` is the source of truth for enabled query
/// params; disabled params only live in `params`.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, export_to = "request.ts")]
pub struct HttpRequestDraft {
    pub method: HttpMethod,
    pub url: String,
    pub params: Vec<KeyValue>,
    pub headers: Vec<KeyValue>,
    pub auth: RequestAuth,
    pub body: RequestBody,
    pub response_schema_enabled: bool,
    pub response_schema_source: String,
}

/// What goes on the wire. Headers keep the order and case they were built in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreparedRequest {
    pub method: HttpMethod,
    pub url: Url,
    pub headers: Vec<(String, String)>,
    pub body: Option<String>,
    pub multipart: Option<Vec<(String, String)>>,
}

static SCHEME: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[a-zA-Z][a-zA-Z0-9+.\-]*://").expect("scheme pattern is valid"));

/// Dart's `\s` (JavaScript rules); see `variables.rs`.
pub(crate) fn is_js_space(c: char) -> bool {
    matches!(
        c,
        '\t' | '\n' | '\x0B' | '\x0C' | '\r' | ' ' | '\u{A0}' | '\u{1680}' | '\u{2000}'
            ..='\u{200A}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202F}'
                | '\u{205F}'
                | '\u{3000}'
                | '\u{FEFF}'
    )
}

/// Trims like Dart's `String.trim` (which also strips U+FEFF and U+0085-free whitespace).
fn dart_trim(s: &str) -> &str {
    s.trim_matches(is_dart_space)
}

/// Whitespace as Dart's `String.trim` sees it.
pub fn is_dart_space(c: char) -> bool {
    is_js_space(c) || c == '\u{85}'
}

/// Adds `http://` when there is no scheme. Only `http` and `https` with a host are accepted.
pub fn parse_url(input: &str) -> Option<Url> {
    let trimmed = dart_trim(input);
    if trimmed.is_empty() {
        return None;
    }
    let with_scheme = escape_stray_percents(&if SCHEME.is_match(trimmed) {
        trimmed.to_owned()
    } else {
        format!("http://{trimmed}")
    });
    // Dart sees an empty host here; the URL standard would skip the extra slashes.
    let after_scheme = with_scheme.split_once("://").map_or("", |(_, rest)| rest);
    if after_scheme.starts_with(['/', '\\']) {
        return None;
    }
    let url = Url::parse(&with_scheme).ok()?;
    let host = url.host_str().filter(|h| !h.is_empty())?;
    // A host with a space would be percent-encoded rather than rejected.
    let decoded = percent_decode(host)?;
    if decoded.chars().any(is_js_space) {
        return None;
    }
    matches!(url.scheme(), "http" | "https").then_some(url)
}

/// Dart writes a `%` that is not part of an escape as `%25`; the URL standard keeps it.
fn escape_stray_percents(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = String::with_capacity(s.len());
    for (i, c) in s.char_indices() {
        let is_escape = c == '%'
            && bytes.get(i + 1).copied().and_then(hex).is_some()
            && bytes.get(i + 2).copied().and_then(hex).is_some();
        if c == '%' && !is_escape {
            out.push_str("%25");
        } else {
            out.push(c);
        }
    }
    out
}

fn hex(b: u8) -> Option<u8> {
    (b as char).to_digit(16).map(|d| d as u8)
}

/// Percent-decodes as UTF-8; a `%` not followed by two hex digits stays as it is.
/// `None` for bytes that are not valid UTF-8 (Dart throws a `FormatException`).
pub(crate) fn percent_decode(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(h), Some(l)) = (hex(bytes[i + 1]), hex(bytes[i + 2]))
        {
            out.push(h * 16 + l);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).ok()
}

/// Form encoding: letters, digits and `-._~` stay; a space becomes `+`; the rest is `%XX`.
pub fn encode_query_component(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                out.push(b as char)
            }
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

pub(crate) fn decode_query_component(s: &str) -> Option<String> {
    percent_decode(&s.replace('+', " "))
}

/// Adds or replaces one query parameter the way Dart's `Uri.replace(queryParameters: ...)` does:
/// the whole query is decoded and written again, other parameters keep their place.
fn with_query_param(url: &str, name: &str, value: &str) -> Option<String> {
    let (rest, fragment) = match url.find('#') {
        Some(i) => (&url[..i], &url[i..]),
        None => (url, ""),
    };
    let (base, query) = match rest.find('?') {
        Some(i) => (&rest[..i], &rest[i + 1..]),
        None => (rest, ""),
    };
    let mut params: Vec<(String, Vec<String>)> = Vec::new();
    if !query.is_empty() {
        for pair in query.split('&').filter(|p| !p.is_empty()) {
            let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
            let (k, v) = (decode_query_component(k)?, decode_query_component(v)?);
            match params.iter_mut().find(|(n, _)| *n == k) {
                Some((_, values)) => values.push(v),
                None => params.push((k, vec![v])),
            }
        }
    }
    match params.iter_mut().find(|(n, _)| n == name) {
        Some((_, values)) => *values = vec![value.to_owned()],
        None => params.push((name.to_owned(), vec![value.to_owned()])),
    }
    let query: Vec<String> = params
        .iter()
        .flat_map(|(k, values)| {
            values.iter().map(move |v| {
                if v.is_empty() {
                    encode_query_component(k)
                } else {
                    format!(
                        "{}={}",
                        encode_query_component(k),
                        encode_query_component(v)
                    )
                }
            })
        })
        .collect();
    Some(format!("{base}?{}{fragment}", query.join("&")))
}

fn active(items: &[KeyValue]) -> impl Iterator<Item = &KeyValue> {
    items
        .iter()
        .filter(|i| i.enabled && !dart_trim(&i.key).is_empty())
}

/// Replaces an existing header of the same name, whatever its case, and puts the new one last.
fn set_header(headers: &mut Vec<(String, String)>, name: &str, value: &str) {
    headers.retain(|(k, _)| !k.eq_ignore_ascii_case(name));
    headers.push((name.to_owned(), value.to_owned()));
}

fn set_default_header(headers: &mut Vec<(String, String)>, name: &str, value: &str) {
    if !headers.iter().any(|(k, _)| k.eq_ignore_ascii_case(name)) {
        headers.push((name.to_owned(), value.to_owned()));
    }
}

/// A Dart map literal: a repeated key keeps its first place and takes the last value.
fn map_insert(list: &mut Vec<(String, String)>, key: &str, value: &str) {
    match list.iter_mut().find(|(k, _)| k == key) {
        Some(slot) => slot.1 = value.to_owned(),
        None => list.push((key.to_owned(), value.to_owned())),
    }
}

fn text_or_none(text: &str) -> Option<String> {
    (!dart_trim(text).is_empty()).then(|| text.to_owned())
}

/// `RequestBuilder.build`.
pub fn build(draft: &HttpRequestDraft) -> Result<PreparedRequest, Failure> {
    let Some(url) = parse_url(&draft.url) else {
        return Err(Failure::Validation(
            if dart_trim(&draft.url).is_empty() {
                "Enter a URL."
            } else {
                "Enter a valid URL."
            }
            .into(),
        ));
    };

    let mut headers: Vec<(String, String)> = Vec::new();
    for h in active(&draft.headers) {
        map_insert(&mut headers, &h.key, &h.value);
    }
    let mut url_text = url.to_string();
    match &draft.auth {
        RequestAuth::None => {}
        RequestAuth::Bearer { token } => {
            set_header(&mut headers, "Authorization", &format!("Bearer {token}"))
        }
        RequestAuth::Basic { username, password } => {
            let encoded = STANDARD.encode(format!("{username}:{password}"));
            set_header(&mut headers, "Authorization", &format!("Basic {encoded}"));
        }
        RequestAuth::ApiKey {
            name,
            value,
            location,
        } => {
            if !name.is_empty() {
                match location {
                    ApiKeyLocation::Header => set_header(&mut headers, name, value),
                    ApiKeyLocation::Query => {
                        // The query is read as UTF-8; Dart throws on anything else.
                        url_text = with_query_param(&url_text, name, value)
                            .ok_or_else(|| Failure::Unexpected("Something went wrong.".into()))?;
                    }
                }
            }
        }
    }
    let url =
        Url::parse(&url_text).map_err(|_| Failure::Validation("Enter a valid URL.".into()))?;

    let body = &draft.body;
    let mut body_text = None;
    let mut multipart = None;
    match body.kind {
        BodyType::None => {}
        BodyType::Graphql => {
            let graphql = body.graphql.clone().unwrap_or_default();
            body_text = Some(graphql::request_body(
                &body.text,
                &graphql.variables,
                &graphql.operation_name,
            )?);
            set_default_header(&mut headers, "Content-Type", "application/json");
            set_default_header(&mut headers, "Accept", graphql::ACCEPT);
        }
        BodyType::Json => {
            body_text = text_or_none(&body.text);
            if body_text.is_some() {
                set_default_header(&mut headers, "Content-Type", "application/json");
            }
        }
        BodyType::Raw => {
            body_text = text_or_none(&body.text);
            if body_text.is_some() {
                set_default_header(&mut headers, "Content-Type", "text/plain");
            }
        }
        BodyType::UrlEncoded => {
            let pairs: Vec<String> = active(&body.fields)
                .map(|f| {
                    format!(
                        "{}={}",
                        encode_query_component(&f.key),
                        encode_query_component(&f.value)
                    )
                })
                .collect();
            body_text = Some(pairs.join("&"));
            set_default_header(
                &mut headers,
                "Content-Type",
                "application/x-www-form-urlencoded",
            );
        }
        BodyType::FormData => {
            // The multipart Content-Type carries a boundary, so the sender sets it.
            headers.retain(|(k, _)| !k.eq_ignore_ascii_case("content-type"));
            let mut fields = Vec::new();
            for f in active(&body.fields) {
                map_insert(&mut fields, &f.key, &f.value);
            }
            multipart = Some(fields);
        }
    }
    // Servers must accept POST for GraphQL; GET is optional.
    let method = if body.kind == BodyType::Graphql {
        HttpMethod::Post
    } else {
        draft.method
    };
    Ok(PreparedRequest {
        method,
        url,
        headers,
        body: body_text,
        multipart,
    })
}

fn resolve_pairs(resolver: &VariableResolver, items: &[KeyValue]) -> Vec<KeyValue> {
    items
        .iter()
        .map(|i| KeyValue {
            key: resolver.apply(&i.key),
            value: resolver.apply(&i.value),
            enabled: i.enabled,
        })
        .collect()
}

/// Fills `{{variables}}` everywhere but in `params` (the URL already carries the enabled ones).
/// Returns the names left unresolved in the URL.
pub fn resolve_draft(
    draft: &HttpRequestDraft,
    values: &HashMap<String, String>,
) -> (HttpRequestDraft, Vec<String>) {
    resolve_draft_with_url(draft, values, None)
}

/// Like [`resolve_draft`], with an address that is already final (a pipeline URL override).
pub fn resolve_draft_with_url(
    draft: &HttpRequestDraft,
    values: &HashMap<String, String>,
    resolved_url: Option<&str>,
) -> (HttpRequestDraft, Vec<String>) {
    let resolver = VariableResolver::new(values);
    let url = match resolved_url {
        Some(text) => crate::variables::Resolved {
            text: text.to_owned(),
            unresolved: Vec::new(),
        },
        None => resolver.resolve(&draft.url),
    };
    let auth = match &draft.auth {
        RequestAuth::None => RequestAuth::None,
        RequestAuth::Bearer { token } => RequestAuth::Bearer {
            token: resolver.apply(token),
        },
        RequestAuth::Basic { username, password } => RequestAuth::Basic {
            username: resolver.apply(username),
            password: resolver.apply(password),
        },
        RequestAuth::ApiKey {
            name,
            value,
            location,
        } => RequestAuth::ApiKey {
            name: resolver.apply(name),
            value: resolver.apply(value),
            location: *location,
        },
    };
    let resolved = HttpRequestDraft {
        url: url.text,
        headers: resolve_pairs(&resolver, &draft.headers),
        auth,
        body: RequestBody {
            kind: draft.body.kind,
            text: resolver.apply(&draft.body.text),
            fields: resolve_pairs(&resolver, &draft.body.fields),
            graphql: draft.body.graphql.as_ref().map(|g| GraphqlBody {
                variables: resolver.apply_json(&g.variables),
                operation_name: resolver.apply(&g.operation_name),
                subscription_url: resolver.apply(&g.subscription_url),
                connection_payload: resolver.apply_json(&g.connection_payload),
            }),
        },
        ..draft.clone()
    };
    (resolved, url.unresolved)
}

/// `SendRequestService.prepare`.
pub fn prepare(
    draft: &HttpRequestDraft,
    values: &HashMap<String, String>,
) -> Result<PreparedRequest, Failure> {
    prepare_with_url(draft, values, None)
}

/// `SendRequestService.prepare` with a `resolvedUrl`.
pub fn prepare_with_url(
    draft: &HttpRequestDraft,
    values: &HashMap<String, String>,
    resolved_url: Option<&str>,
) -> Result<PreparedRequest, Failure> {
    let (resolved, unresolved) = resolve_draft_with_url(draft, values, resolved_url);
    if !unresolved.is_empty() {
        let names: Vec<String> = unresolved.iter().map(|n| format!("{{{{{n}}}}}")).collect();
        return Err(Failure::Validation(format!(
            "Undefined variable in the URL: {}.",
            names.join(", ")
        )));
    }
    build(&resolved)
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;

    fn fixture() -> Value {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../migration/fixtures/requests.json");
        serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap()
    }

    /// The same address after both sides normalise it (Dart keeps `http://h`, `url` writes `http://h/`).
    fn same_address(ours: &Url, dart: &str) -> bool {
        Url::parse(dart).is_ok_and(|d| d == *ours)
    }

    /// Dart accepts these and Tauri does not, or the reverse. See `migration/BUGS.md` B7.
    const KNOWN_URL_DIFFERENCES: &[&str] = &["http://h:99999/", "http://日本.jp/"];

    #[test]
    fn parse_url_matches_dart() {
        for case in fixture()["parseUrl"].as_array().unwrap() {
            let input = case["input"].as_str().unwrap();
            if KNOWN_URL_DIFFERENCES.contains(&input) {
                continue;
            }
            let ours = parse_url(input);
            match case["url"].as_str() {
                None => assert!(ours.is_none(), "{input:?} should be rejected, got {ours:?}"),
                Some(dart) => {
                    let ours = ours.unwrap_or_else(|| panic!("{input:?} should be accepted"));
                    assert!(same_address(&ours, dart), "{input:?}: {ours} vs {dart}");
                    assert_eq!(
                        Some(ours.host_str().unwrap().trim_matches(['[', ']'])),
                        case["host"].as_str().map(|h| h.trim_matches(['[', ']'])),
                        "{input:?}"
                    );
                }
            }
        }
    }

    fn string_pairs(v: &Value) -> Option<Vec<(String, String)>> {
        v.as_array().map(|a| {
            a.iter()
                .map(|p| {
                    (
                        p[0].as_str().unwrap().to_owned(),
                        p[1].as_str().unwrap().to_owned(),
                    )
                })
                .collect()
        })
    }

    #[test]
    fn prepare_matches_dart() {
        let fixture = fixture();
        let values: HashMap<String, String> = fixture["env"]
            .as_object()
            .unwrap()
            .iter()
            .map(|(k, v)| (k.clone(), v.as_str().unwrap().to_owned()))
            .collect();
        let cases = fixture["builder"].as_array().unwrap();
        assert!(cases.len() > 30);
        for case in cases {
            let draft: HttpRequestDraft = serde_json::from_value(case["draft"].clone()).unwrap();
            let label = case["draft"].to_string();
            let ours = prepare(&draft, &values);
            if case["threw"].is_string() {
                // Dart threw: an invalid UTF-8 escape in the query. We report an unexpected failure.
                assert_eq!(
                    ours.unwrap_err(),
                    Failure::Unexpected("Something went wrong.".into()),
                    "{label}"
                );
                continue;
            }
            if case["ok"] == false {
                let failure = ours.unwrap_err();
                assert_eq!(Some(failure.message()), case["failure"].as_str(), "{label}");
                continue;
            }
            let ours = ours.unwrap_or_else(|f| panic!("{label}: {f}"));
            let dart = &case["prepared"];
            assert_eq!(
                ours.method.as_str(),
                dart["method"].as_str().unwrap(),
                "{label}"
            );
            assert!(
                same_address(&ours.url, dart["url"].as_str().unwrap()),
                "{label}: {} vs {}",
                ours.url,
                dart["url"]
            );
            assert_eq!(
                Some(ours.headers.clone()),
                string_pairs(&dart["headers"]),
                "{label}"
            );
            assert_eq!(ours.body.as_deref(), dart["body"].as_str(), "{label}");
            assert_eq!(ours.multipart, string_pairs(&dart["multipart"]), "{label}");
        }
    }
}

/// Every text that is sent: the URL, the enabled rows, the body and the auth values.
pub(crate) fn sent_texts(draft: &HttpRequestDraft) -> Vec<&str> {
    let mut texts = vec![draft.url.as_str()];
    for row in draft
        .params
        .iter()
        .chain(&draft.headers)
        .chain(&draft.body.fields)
        .filter(|r| r.enabled)
    {
        texts.push(&row.key);
        texts.push(&row.value);
    }
    texts.push(&draft.body.text);
    if let Some(graphql) = &draft.body.graphql {
        texts.extend([graphql.variables.as_str(), graphql.operation_name.as_str()]);
    }
    match &draft.auth {
        RequestAuth::None => {}
        RequestAuth::Bearer { token } => texts.push(token),
        RequestAuth::Basic { username, password } => {
            texts.extend([username.as_str(), password.as_str()])
        }
        RequestAuth::ApiKey { name, value, .. } => texts.extend([name.as_str(), value.as_str()]),
    }
    texts
}

/// `missingSecretFailure`: the request uses a secret that has no value on this device.
pub fn missing_secret_failure(
    draft: &HttpRequestDraft,
    missing: &std::collections::HashSet<String>,
) -> Option<Failure> {
    if missing.is_empty() {
        return None;
    }
    for text in sent_texts(draft) {
        for name in crate::variables::names_in(text) {
            if missing.contains(&name) {
                return Some(Failure::Validation(format!(
                    "Request requires a secret that is not set on this device (\"{name}\"). Set it in Environments."
                )));
            }
        }
    }
    None
}

#[cfg(test)]
mod graphql_tests {
    use std::collections::HashSet;

    use super::*;

    fn draft(query: &str, variables: &str) -> HttpRequestDraft {
        HttpRequestDraft {
            method: HttpMethod::Get,
            url: "{{host}}/graphql".into(),
            body: RequestBody {
                kind: BodyType::Graphql,
                text: query.into(),
                graphql: Some(GraphqlBody {
                    variables: variables.into(),
                    ..GraphqlBody::default()
                }),
                ..RequestBody::default()
            },
            ..HttpRequestDraft::default()
        }
    }

    fn values() -> HashMap<String, String> {
        [
            ("host", "http://h"),
            ("name", "a \"quoted\" \\ name"),
            ("count", "3"),
        ]
        .map(|(k, v)| (k.to_owned(), v.to_owned()))
        .into()
    }

    fn header<'a>(request: &'a PreparedRequest, name: &str) -> Vec<&'a str> {
        request
            .headers
            .iter()
            .filter(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
            .collect()
    }

    #[test]
    fn a_graphql_request_is_a_json_post() {
        let draft = draft(
            "{ a(name: \"{{name}}\") }",
            r#"{"name": "{{name}}", "count": {{count}}}"#,
        );
        let request = prepare(&draft, &values()).unwrap();
        assert_eq!(request.method, HttpMethod::Post);
        assert_eq!(header(&request, "content-type"), ["application/json"]);
        assert_eq!(header(&request, "accept"), [graphql::ACCEPT]);
        let body: serde_json::Value = serde_json::from_str(&request.body.unwrap()).unwrap();
        assert_eq!(body["variables"]["name"], "a \"quoted\" \\ name");
        assert_eq!(body["variables"]["count"], 3);
        assert_eq!(body["query"], "{ a(name: \"a \"quoted\" \\ name\") }");
    }

    #[test]
    fn the_users_own_headers_win() {
        let mut draft = draft("{ a }", "");
        draft.headers = vec![KeyValue {
            key: "accept".into(),
            value: "application/json".into(),
            enabled: true,
        }];
        let request = prepare(&draft, &values()).unwrap();
        assert_eq!(header(&request, "accept"), ["application/json"]);
    }

    #[test]
    fn a_missing_secret_in_the_variables_stops_the_send() {
        let draft = draft("{ a }", r#"{"t": "{{token}}"}"#);
        let missing = HashSet::from(["token".to_owned()]);
        assert!(missing_secret_failure(&draft, &missing).is_some());
    }

    #[test]
    fn the_stored_form_has_no_graphql_part_for_other_bodies() {
        let body = serde_json::to_value(RequestBody::default()).unwrap();
        assert!(body.get("graphql").is_none());
    }
}

#[cfg(test)]
mod missing_secret_tests {
    use std::collections::HashSet;

    use serde_json::Value;

    use super::*;

    #[test]
    fn missing_secret_matches_dart() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../migration/fixtures/requests.json");
        let fixture: Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        let missing: HashSet<String> = HashSet::from(["sec".to_owned()]);
        for case in fixture["missingSecret"].as_array().unwrap() {
            let draft: HttpRequestDraft = serde_json::from_value(case["draft"].clone()).unwrap();
            let ours = missing_secret_failure(&draft, &missing);
            assert_eq!(
                ours.as_ref().map(Failure::message),
                case["failure"].as_str(),
                "{}",
                case["draft"]
            );
            assert!(missing_secret_failure(&draft, &HashSet::new()).is_none());
        }
    }
}
