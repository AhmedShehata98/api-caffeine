//! Resolves override values in one run's private context, and tracks which results are
//! sensitive. Port of `pipeline_value_resolver.dart` and `pipeline_sensitive_paths.dart`.
//! Fixtures: `migration/fixtures/pipeline_values.json`.

use serde_json::Value;
use std::collections::{HashMap, HashSet};

use super::expression::{
    PathPart, Reference, Responses, parse_expression, parse_reference_value, parse_template,
    resolve_reference,
};
use crate::json_format::dart_double;

/// A resolved value, and whether it came from something that must not be shown.
#[derive(Debug, Clone, PartialEq)]
pub struct Resolved {
    pub value: Value,
    pub sensitive: bool,
}

/// What the user sees when a binding cannot be resolved.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BindingError(pub &'static str);

const INVALID: BindingError = BindingError("Invalid binding expression.");
const UNAVAILABLE: BindingError = BindingError("Binding value is unavailable.");
const NOT_TEXT: BindingError = BindingError("Cannot insert an object or array into text.");

/// A response path begins with its field, for example `["body", "token"]`.
pub type SensitivePath = Vec<PathPart>;

const SECRET_HEADERS: [&str; 5] = [
    "authorization",
    "proxy-authorization",
    "cookie",
    "set-cookie",
    "x-api-key",
];

pub struct ValueResolver<'a> {
    pub environment: &'a HashMap<String, String>,
    pub responses: &'a Responses,
    pub secret_environment_keys: &'a HashSet<String>,
    pub sensitive_response_paths: &'a HashMap<String, Vec<SensitivePath>>,
}

/// Dart's `toString` for a JSON scalar.
pub(crate) fn scalar_text(value: &Value) -> String {
    match value {
        Value::Null => "null".into(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => match n.as_i64() {
            Some(i) => i.to_string(),
            None => dart_double(n.as_f64().unwrap_or(f64::NAN)),
        },
        Value::String(s) => s.clone(),
        Value::Array(_) | Value::Object(_) => String::new(),
    }
}

impl ValueResolver<'_> {
    pub fn resolve(&self, value: &Value) -> Result<Value, BindingError> {
        self.resolve_tracked(value).map(|r| r.value)
    }

    pub fn resolve_tracked(&self, value: &Value) -> Result<Resolved, BindingError> {
        match value {
            Value::Array(items) => {
                let resolved = items
                    .iter()
                    .map(|item| self.resolve_tracked(item))
                    .collect::<Result<Vec<_>, _>>()?;
                Ok(Resolved {
                    sensitive: resolved.iter().any(|r| r.sensitive),
                    value: Value::Array(resolved.into_iter().map(|r| r.value).collect()),
                })
            }
            Value::Object(map) => self.resolve_object(map),
            other => Ok(Resolved {
                value: other.clone(),
                sensitive: false,
            }),
        }
    }

    fn resolve_object(
        &self,
        map: &serde_json::Map<String, Value>,
    ) -> Result<Resolved, BindingError> {
        match map.get("kind").and_then(Value::as_str) {
            Some("literal") => Ok(Resolved {
                value: map.get("value").ok_or(INVALID)?.clone(),
                sensitive: false,
            }),
            Some("reference") => {
                let reference = parse_reference_value(map).map_err(|_| INVALID)?;
                self.reference(&reference)
            }
            Some("template") => {
                let Some(Value::String(template)) = map.get("text") else {
                    return Err(INVALID);
                };
                let mut out = String::new();
                let mut sensitive = false;
                let mut previous = 0;
                for binding in parse_template(template).map_err(|_| INVALID)? {
                    out.push_str(&template[previous..binding.start]);
                    let resolved = self.reference(&binding.reference)?;
                    sensitive |= resolved.sensitive;
                    if matches!(resolved.value, Value::Array(_) | Value::Object(_)) {
                        return Err(NOT_TEXT);
                    }
                    out.push_str(&scalar_text(&resolved.value));
                    previous = binding.end;
                }
                out.push_str(&template[previous..]);
                Ok(Resolved {
                    value: Value::String(out),
                    sensitive,
                })
            }
            _ => {
                let mut items = serde_json::Map::new();
                let mut sensitive = false;
                for (key, item) in map {
                    let resolved = self.resolve_tracked(item)?;
                    sensitive |= resolved.sensitive;
                    items.insert(key.clone(), resolved.value);
                }
                Ok(Resolved {
                    value: Value::Object(items),
                    sensitive,
                })
            }
        }
    }

    fn reference(&self, reference: &Reference) -> Result<Resolved, BindingError> {
        let value =
            resolve_reference(reference, self.environment, self.responses).ok_or(UNAVAILABLE)?;
        Ok(Resolved {
            value,
            sensitive: self.is_sensitive(reference),
        })
    }

    fn is_sensitive(&self, reference: &Reference) -> bool {
        let (step_id, field, ref_path) = match reference {
            Reference::Environment(key) => return self.secret_environment_keys.contains(key),
            Reference::Step {
                step_id,
                field,
                path,
            } => (step_id, field, path),
        };
        let marked_paths = self.sensitive_response_paths.get(step_id);
        // A server may repeat a secret in another field or header: once any part is known
        // to hold one, all response data is treated as sensitive.
        if field != "status"
            && (marked_paths.is_some_and(|paths| !paths.is_empty())
                || self.has_secret_headers(step_id))
        {
            return true;
        }
        if field == "headers" && ref_path.is_empty() {
            return true;
        }
        if field == "headers"
            && let Some(PathPart::Key(name)) = ref_path.first()
            && SECRET_HEADERS.contains(&name.to_lowercase().as_str())
        {
            return true;
        }
        let mut path = vec![PathPart::Key(field.clone())];
        path.extend(ref_path.iter().cloned());
        for marked in marked_paths.into_iter().flatten() {
            let first = marked.first();
            let first_is = |name: &str| matches!(first, Some(PathPart::Key(k)) if k == name);
            if (field == "text" && first_is("body")) || (field == "body" && first_is("text")) {
                return true;
            }
            let common = marked.len().min(path.len());
            let matches = (0..common).all(|index| {
                let (left, right) = (&marked[index], &path[index]);
                let header_name = index == 1 && first_is("headers") && field == "headers";
                match (header_name, left, right) {
                    (true, PathPart::Key(l), PathPart::Key(r))
                        if l.to_lowercase() == r.to_lowercase() =>
                    {
                        true
                    }
                    _ => left == right,
                }
            });
            if matches {
                return true;
            }
        }
        false
    }

    fn has_secret_headers(&self, step_id: &str) -> bool {
        let Some(Value::Object(headers)) =
            self.responses.get(step_id).and_then(|r| r.get("headers"))
        else {
            return false;
        };
        headers
            .keys()
            .any(|name| SECRET_HEADERS.contains(&name.to_lowercase().as_str()))
    }
}

/// Parses one response path per line, as typed in the "sensitive paths" dialog.
pub fn parse_sensitive_paths(text: &str) -> Result<Vec<SensitivePath>, &'static str> {
    const INVALID_LINE: &str = "Enter one valid response path per line.";
    let mut paths: Vec<SensitivePath> = Vec::new();
    for line in dart_lines(text) {
        let input = line.trim_matches(crate::request::is_dart_space);
        if input.is_empty() {
            continue;
        }
        let reference = parse_expression(&format!("{{{{steps._.response.{input}}}}}"))
            .map_err(|_| INVALID_LINE)?;
        let Reference::Step {
            field, path: rest, ..
        } = reference
        else {
            return Err(INVALID_LINE);
        };
        let mut path = vec![PathPart::Key(field)];
        path.extend(rest);
        if matches!(&path[0], PathPart::Key(k) if k == "headers")
            && (path.len() > 3
                || (path.len() > 1 && !matches!(path[1], PathPart::Key(_)))
                || (path.len() == 3 && !matches!(path[2], PathPart::Index(_))))
        {
            return Err(INVALID_LINE);
        }
        if paths.contains(&path) {
            return Err("Remove duplicate paths.");
        }
        paths.push(path);
    }
    Ok(paths)
}

/// The text form of a path: `body["a"][0]`.
pub fn format_sensitive_paths(paths: &[SensitivePath]) -> String {
    paths
        .iter()
        .map(|path| {
            path.iter()
                .enumerate()
                .map(|(index, part)| match part {
                    PathPart::Key(key) if index == 0 => key.clone(),
                    PathPart::Key(key) => {
                        format!("[{}]", serde_json::to_string(key).unwrap_or_default())
                    }
                    PathPart::Index(at) => format!("[{at}]"),
                })
                .collect::<String>()
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Dart's `LineSplitter`: splits on `\n`, `\r` and `\r\n`; no trailing empty line.
fn dart_lines(text: &str) -> Vec<&str> {
    let mut lines = Vec::new();
    let bytes = text.as_bytes();
    let mut start = 0;
    let mut at = 0;
    while at < bytes.len() {
        match bytes[at] {
            b'\n' => {
                lines.push(&text[start..at]);
                start = at + 1;
            }
            b'\r' => {
                lines.push(&text[start..at]);
                if bytes.get(at + 1) == Some(&b'\n') {
                    at += 1;
                }
                start = at + 1;
            }
            _ => {}
        }
        at += 1;
    }
    if start < bytes.len() {
        lines.push(&text[start..]);
    }
    lines
}
