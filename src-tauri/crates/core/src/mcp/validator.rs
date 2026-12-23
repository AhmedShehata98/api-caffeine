//! Port of `validateMcpServerDraft`.

use std::collections::{BTreeMap, BTreeSet};

use super::model::{ServerDraft, Transport, is_credential_header};
use crate::dart_uri;
use crate::failure::Failure;
use crate::request::is_dart_space;

const MAX_NAME_UNITS: usize = 255;

fn invalid(message: &str) -> Failure {
    Failure::Validation(message.to_owned())
}

fn trim(text: &str) -> &str {
    text.trim_matches(is_dart_space)
}

fn optional(value: Option<&str>) -> Option<String> {
    value.map(trim).filter(|v| !v.is_empty()).map(str::to_owned)
}

fn valid_url(url: &str) -> bool {
    dart_uri::parse(url).is_some_and(|uri| {
        matches!(uri.scheme.as_str(), "http" | "https")
            && !uri.host.is_empty()
            && !uri.has_user_info
    })
}

fn header_char(c: char) -> bool {
    c.is_ascii_digit() || c.is_ascii_lowercase() || "!#$%&'*+.^_`|~-".contains(c)
}

/// `confirmed_plaintext_headers` are credential headers the user chose to sync as typed.
pub fn validate(
    draft: &ServerDraft,
    confirmed_plaintext_headers: &[String],
) -> Result<ServerDraft, Failure> {
    let name = trim(&draft.name);
    if name.is_empty() {
        return Err(invalid("Server name is required."));
    }
    if name.encode_utf16().count() > MAX_NAME_UNITS {
        return Err(invalid("Server name must be 255 characters or fewer."));
    }
    let command = optional(draft.command.as_deref());
    let url = optional(draft.url.as_deref());
    if command.is_some() == url.is_some() {
        return Err(invalid("Provide either a command or a server URL."));
    }
    if url.as_deref().is_some_and(|url| !valid_url(url)) {
        return Err(invalid(
            "Use an HTTP(S) server URL without embedded credentials.",
        ));
    }
    if draft.settings.timeout_seconds.is_some_and(|s| s <= 0) {
        return Err(invalid("Timeout must be greater than zero."));
    }
    let mut headers = BTreeMap::new();
    for (key, value) in &draft.headers {
        let key = trim(key).to_lowercase();
        if key.is_empty() || !key.chars().all(header_char) {
            return Err(invalid("Every header needs a valid name."));
        }
        if headers.contains_key(&key) {
            return Err(invalid("Header names must be unique (case-insensitive)."));
        }
        if value.contains(['\r', '\n']) {
            return Err(invalid("Header values must stay on one line."));
        }
        headers.insert(key, value.clone());
    }
    if draft.env.keys().any(|key| {
        key.is_empty()
            || key
                .chars()
                .any(|c| is_dart_space(c) || c == '=' || c == '\0')
    }) {
        return Err(invalid(
            "Environment keys must not be blank or contain whitespace or equals signs.",
        ));
    }
    let mut secret_keys = BTreeSet::new();
    for key in &draft.secret_keys {
        let env = key
            .strip_prefix("env.")
            .filter(|name| draft.env.contains_key(*name));
        let header = key
            .strip_prefix("header.")
            .map(|name| trim(name).to_lowercase())
            .filter(|name| headers.contains_key(name));
        if env.is_some() {
            secret_keys.insert(key.clone());
        } else if let Some(name) = header {
            secret_keys.insert(format!("header.{name}"));
        } else {
            return Err(invalid(
                "Secret keys must refer to an existing environment variable or header.",
            ));
        }
    }
    let confirmed: BTreeSet<String> = confirmed_plaintext_headers
        .iter()
        .map(|key| trim(key).to_lowercase())
        .collect();
    for key in headers.keys() {
        if is_credential_header(key) && !confirmed.contains(key) {
            secret_keys.insert(format!("header.{key}"));
        }
    }
    let mut secret_keys: Vec<String> = secret_keys.into_iter().collect();
    // Dart sorts by UTF-16 code unit.
    secret_keys.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));

    Ok(ServerDraft {
        name: name.to_owned(),
        transport: match (&command, draft.transport) {
            (Some(_), _) => Transport::Stdio,
            (None, Transport::Sse) => Transport::Sse,
            (None, _) => Transport::Http,
        },
        command,
        url,
        args: draft.args.clone(),
        cwd: optional(draft.cwd.as_deref()),
        env: draft.env.clone(),
        headers,
        secret_keys,
        settings: draft.settings.clone(),
    })
}
