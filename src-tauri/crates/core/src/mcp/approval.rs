//! What the approval dialog may show. Ports `maskMcpServerText`.

use std::sync::LazyLock;

use regex::Regex;

use super::model::ServerDraft;
use crate::pipeline::redactor::encode_component;

static QUERY_SECRET: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i-u)([?&](?:token|access_token|refresh_token|api_key|key|secret|password|code)=)",
    )
    .expect("valid pattern")
});

/// Removes the server's own secrets, as typed or encoded, and secret-looking query values.
pub fn mask(draft: &ServerDraft, text: &str) -> String {
    let mut values: Vec<String> = Vec::new();
    for key in &draft.secret_keys {
        let value = match key.strip_prefix("env.") {
            Some(name) => draft.env.get(name),
            None => key.get(7..).and_then(|name| draft.headers.get(name)),
        };
        let Some(value) = value.filter(|v| !v.is_empty()) else {
            continue;
        };
        let escaped = serde_json::Value::from(value.as_str()).to_string();
        values.extend([
            value.clone(),
            encode_component(value),
            escaped[1..escaped.len() - 1].to_owned(),
        ]);
    }
    values.sort_by_key(|v| std::cmp::Reverse(v.encode_utf16().count()));
    let mut text = text.to_owned();
    for value in values {
        text = text.replace(&value, "[REDACTED]");
    }
    let mut out = String::new();
    let mut at = 0;
    for found in QUERY_SECRET.find_iter(&text) {
        if found.start() < at {
            continue;
        }
        let end = text[found.end()..]
            .find(|c: char| c == '&' || c == '#' || crate::request::is_dart_space(c))
            .map_or(text.len(), |i| found.end() + i);
        out.push_str(&text[at..found.end()]);
        out.push_str("[REDACTED]");
        at = end;
    }
    out.push_str(&text[at..]);
    out
}
