//! The restricted pipeline reference syntax, reference lookup and template scanning.
//! Port of `pipeline_expression_parser.dart`, `pipeline_reference_resolver.dart` and
//! `pipeline_binding_extractor.dart`. Fixtures: `migration/fixtures/pipeline_references.json`.

use serde_json::Value;
use std::collections::HashMap;

use crate::request::is_dart_space;

/// One step of a path: an object key or an array index.
/// Stored as a JSON string or integer.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(untagged)]
pub enum PathPart {
    Key(String),
    Index(i64),
}

/// A reference to an environment value or an earlier step response.
#[derive(Debug, Clone, PartialEq)]
pub enum Reference {
    Environment(String),
    Step {
        step_id: String,
        field: String,
        path: Vec<PathPart>,
    },
}

/// A `{{...}}` found in a template: byte offsets of the braces, and what it points at.
#[derive(Debug, Clone, PartialEq)]
pub struct TemplateBinding {
    pub start: usize,
    pub end: usize,
    pub reference: Reference,
}

/// Dart threw a `FormatException`; callers only need to know it did.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FormatError;

type Parsed<T> = Result<T, FormatError>;

const FORBIDDEN: [&str; 3] = ["__proto__", "prototype", "constructor"];

fn dart_trim(text: &str) -> &str {
    text.trim_matches(is_dart_space)
}

struct Scanner {
    chars: Vec<char>,
    at: usize,
}

impl Scanner {
    fn read(&mut self) -> Parsed<Vec<PathPart>> {
        let mut parts = vec![PathPart::Key(self.name()?)];
        while self.at < self.chars.len() {
            let c = self.chars[self.at];
            self.at += 1;
            match c {
                '.' => parts.push(PathPart::Key(self.name()?)),
                '[' => parts.push(self.bracket()?),
                _ => return Err(FormatError),
            }
        }
        Ok(parts)
    }

    fn name(&mut self) -> Parsed<String> {
        let start = self.at;
        while self
            .chars
            .get(self.at)
            .is_some_and(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        {
            self.at += 1;
        }
        if start == self.at {
            return Err(FormatError);
        }
        check_name(self.chars[start..self.at].iter().collect())
    }

    fn bracket(&mut self) -> Parsed<PathPart> {
        let first = *self.chars.get(self.at).ok_or(FormatError)?;
        let value = if first == '"' {
            let start = self.at;
            self.at += 1;
            let (mut escaped, mut closed) = (false, false);
            while self.at < self.chars.len() {
                let c = self.chars[self.at];
                self.at += 1;
                if escaped {
                    escaped = false;
                } else if c == '\\' {
                    escaped = true;
                } else if c == '"' {
                    closed = true;
                    break;
                }
            }
            if !closed {
                return Err(FormatError);
            }
            let literal: String = self.chars[start..self.at].iter().collect();
            let key: String = serde_json::from_str(&literal).map_err(|_| FormatError)?;
            PathPart::Key(check_name(key)?)
        } else {
            let start = self.at;
            while self.chars.get(self.at).is_some_and(char::is_ascii_digit) {
                self.at += 1;
            }
            let digits: String = self.chars[start..self.at].iter().collect();
            if digits.is_empty() {
                return Err(FormatError);
            }
            PathPart::Index(digits.parse().map_err(|_| FormatError)?)
        };
        if self.chars.get(self.at) != Some(&']') {
            return Err(FormatError);
        }
        self.at += 1;
        Ok(value)
    }
}

fn check_name(name: String) -> Parsed<String> {
    if name.is_empty() || FORBIDDEN.contains(&name.as_str()) {
        Err(FormatError)
    } else {
        Ok(name)
    }
}

/// Parses `{{env.KEY}}` or `{{steps["id"].response.field...}}` without evaluating anything.
pub fn parse_expression(expression: &str) -> Parsed<Reference> {
    let input = dart_trim(expression);
    if !input.starts_with("{{") || !input.ends_with("}}") || input.len() < 4 {
        return Err(FormatError);
    }
    let inner = dart_trim(&input[2..input.len() - 2]);
    let mut scanner = Scanner {
        chars: inner.chars().collect(),
        at: 0,
    };
    let mut parts = scanner.read()?;
    if let [PathPart::Key(env), PathPart::Key(key)] = parts.as_slice()
        && env == "env"
    {
        return Ok(Reference::Environment(key.clone()));
    }
    let [
        PathPart::Key(steps),
        PathPart::Key(step_id),
        PathPart::Key(response),
        PathPart::Key(field),
        ..,
    ] = parts.as_slice()
    else {
        return Err(FormatError);
    };
    if steps != "steps" || response != "response" {
        return Err(FormatError);
    }
    if !["status", "headers", "body", "text"].contains(&field.as_str())
        || ((field == "status" || field == "text") && parts.len() > 4)
    {
        return Err(FormatError);
    }
    let (step_id, field) = (step_id.clone(), field.clone());
    let path = parts.split_off(4);
    Ok(Reference::Step {
        step_id,
        field,
        path,
    })
}

/// `{{steps["id"].response.field<suffix>}}`.
pub fn response_expression(step_id: &str, field: &str, suffix: &str) -> String {
    format!(
        "{{{{steps[{}].response.{field}{suffix}}}}}",
        serde_json::to_string(step_id).unwrap_or_default()
    )
}

/// What the resolver reads: the environment, and each finished step's response fields.
pub type Responses = HashMap<String, serde_json::Map<String, Value>>;

/// Looks a reference up without turning its JSON value into text.
pub fn resolve_reference(
    reference: &Reference,
    environment: &HashMap<String, String>,
    responses: &Responses,
) -> Option<Value> {
    let (step_id, field, path) = match reference {
        Reference::Environment(key) => {
            return environment.get(key).map(|v| Value::String(v.clone()));
        }
        Reference::Step {
            step_id,
            field,
            path,
        } => (step_id, field, path),
    };
    let mut value = responses.get(step_id)?.get(field)?;
    for (index, part) in path.iter().enumerate() {
        match (value, part) {
            (Value::Object(map), PathPart::Key(name)) if field == "headers" && index == 0 => {
                let wanted = name.to_lowercase();
                let found = map.keys().find(|key| key.to_lowercase() == wanted)?;
                value = &map[found];
            }
            (Value::Object(map), PathPart::Key(name)) => value = map.get(name)?,
            (Value::Array(items), PathPart::Index(at)) => {
                value = usize::try_from(*at).ok().and_then(|at| items.get(at))?;
            }
            _ => return None,
        }
    }
    Some(value.clone())
}

fn part_to_expression(part: &Value) -> Parsed<String> {
    match part {
        Value::String(key) => Ok(format!(
            "[{}]",
            serde_json::to_string(key).map_err(|_| FormatError)?
        )),
        Value::Number(n) if n.is_i64() => Ok(format!("[{n}]")),
        _ => Err(FormatError),
    }
}

/// Reads `{kind: "reference", source, stepId?, path}`.
pub fn parse_reference_value(value: &serde_json::Map<String, Value>) -> Parsed<Reference> {
    let Some(Value::Array(path)) = value.get("path") else {
        return Err(FormatError);
    };
    let suffix = path
        .iter()
        .map(part_to_expression)
        .collect::<Parsed<Vec<_>>>()?
        .concat();
    let prefix = match (value.get("source"), value.get("stepId")) {
        (Some(Value::String(source)), _) if source == "env" => "env".to_owned(),
        (Some(Value::String(source)), Some(Value::String(step))) if source == "step" => {
            format!(
                "steps[{}].response",
                serde_json::to_string(step).map_err(|_| FormatError)?
            )
        }
        _ => return Err(FormatError),
    };
    parse_expression(&format!("{{{{{prefix}{suffix}}}}}"))
}

/// Every `{{...}}` in a template. A bare word with no dots or brackets is an environment key.
pub fn parse_template(text: &str) -> Parsed<Vec<TemplateBinding>> {
    let bytes = text.as_bytes();
    let mut found = Vec::new();
    let mut position = 0;
    while let Some(offset) = text[position..].find("{{") {
        let start = position + offset;
        let mut end = start + 2;
        let (mut quoted, mut escaped) = (false, false);
        while end + 1 < bytes.len() {
            let byte = bytes[end];
            if escaped {
                escaped = false;
            } else if quoted && byte == b'\\' {
                escaped = true;
            } else if byte == b'"' {
                quoted = !quoted;
            } else if !quoted && bytes[end..].starts_with(b"}}") {
                break;
            }
            end += 1;
        }
        if end + 1 >= bytes.len() {
            return Err(FormatError);
        }
        let expression = dart_trim(&text[start + 2..end]);
        let is_pipeline = ["env.", "env[", "steps.", "steps["]
            .iter()
            .any(|prefix| expression.starts_with(prefix));
        let bare = !expression.is_empty()
            && !expression
                .chars()
                .any(|c| crate::request::is_js_space(c) || c == '{' || c == '}');
        let reference = if !is_pipeline && bare {
            Reference::Environment(expression.to_owned())
        } else {
            parse_expression(&format!("{{{{{expression}}}}}"))?
        };
        found.push(TemplateBinding {
            start,
            end: end + 2,
            reference,
        });
        position = end + 2;
    }
    Ok(found)
}

/// References in override values; literal JSON is left alone.
pub fn extract_references(overrides: &[Value]) -> Parsed<Vec<Reference>> {
    let mut references = Vec::new();
    for item in overrides {
        let Some(map) = item.as_object() else {
            continue;
        };
        if map.get("operation") == Some(&Value::String("remove".into())) {
            continue;
        }
        let value = map.get("value").ok_or(FormatError)?;
        collect(value, &mut references)?;
    }
    Ok(references)
}

fn collect(value: &Value, references: &mut Vec<Reference>) -> Parsed<()> {
    match value {
        Value::Array(items) => {
            for item in items {
                collect(item, references)?;
            }
        }
        Value::Object(map) => match map.get("kind").and_then(Value::as_str) {
            Some("literal") => {}
            Some("template") => {
                let Some(Value::String(text)) = map.get("text") else {
                    return Err(FormatError);
                };
                references.extend(parse_template(text)?.into_iter().map(|b| b.reference));
            }
            Some("reference") => references.push(parse_reference_value(map)?),
            _ => {
                for item in map.values() {
                    collect(item, references)?;
                }
            }
        },
        _ => {}
    }
    Ok(())
}
