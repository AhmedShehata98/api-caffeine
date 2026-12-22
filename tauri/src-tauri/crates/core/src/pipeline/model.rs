//! A stored pipeline definition. Port of `pipeline_definition.dart`.

use serde_json::Value;

use super::expression::PathPart;
use super::values::SensitivePath;

#[derive(Debug, Clone, PartialEq)]
pub struct Step {
    pub id: String,
    pub name: String,
    pub request_id: String,
    pub enabled: bool,
    pub timeout_ms: Option<i64>,
    pub overrides: Vec<Value>,
    pub assertions: Vec<Value>,
    pub sensitive_paths: Vec<SensitivePath>,
}

/// Dart's `FormatException` message.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DefinitionError(pub &'static str);

const INVALID_STEP: DefinitionError = DefinitionError("Invalid pipeline step.");

/// Reads `{ "steps": [...] }` of format version 1.
pub fn parse_definition(
    format_version: i64,
    definition: &Value,
) -> Result<Vec<Step>, DefinitionError> {
    if format_version != 1 {
        return Err(DefinitionError("Unsupported pipeline format."));
    }
    let Some(Value::Array(steps)) = definition.get("steps") else {
        return Err(DefinitionError("Invalid pipeline steps."));
    };
    steps.iter().map(parse_step).collect()
}

fn parse_step(json: &Value) -> Result<Step, DefinitionError> {
    let map = json.as_object().ok_or(INVALID_STEP)?;
    let text = |key: &str| map.get(key).and_then(Value::as_str);
    let (Some(id), Some(name), Some(request_id)) = (text("id"), text("name"), text("requestId"))
    else {
        return Err(INVALID_STEP);
    };
    let enabled = match map.get("enabled") {
        None | Some(Value::Null) => true,
        Some(Value::Bool(b)) => *b,
        Some(_) => return Err(INVALID_STEP),
    };
    let timeout_ms = match map.get("timeoutMs") {
        None | Some(Value::Null) => None,
        Some(value) => Some(value.as_i64().ok_or(INVALID_STEP)?),
    };
    if id.is_empty()
        || name.trim_matches(crate::request::is_dart_space).is_empty()
        || request_id.is_empty()
        || text("kind") != Some("http_request")
    {
        return Err(INVALID_STEP);
    }
    Ok(Step {
        id: id.to_owned(),
        name: name.to_owned(),
        request_id: request_id.to_owned(),
        enabled,
        timeout_ms,
        overrides: maps(map.get("overrides"))?,
        assertions: maps(map.get("assertions"))?,
        sensitive_paths: paths(map.get("sensitivePaths"))?,
    })
}

fn maps(value: Option<&Value>) -> Result<Vec<Value>, DefinitionError> {
    match value {
        None | Some(Value::Null) => Ok(Vec::new()),
        Some(Value::Array(items)) if items.iter().all(Value::is_object) => Ok(items.clone()),
        Some(_) => Err(DefinitionError("Invalid step configuration.")),
    }
}

fn paths(value: Option<&Value>) -> Result<Vec<SensitivePath>, DefinitionError> {
    const LIST: DefinitionError = DefinitionError("Invalid sensitive paths.");
    const ONE: DefinitionError = DefinitionError("Invalid sensitive path.");
    let items = match value {
        None | Some(Value::Null) => return Ok(Vec::new()),
        Some(Value::Array(items)) => items,
        Some(_) => return Err(LIST),
    };
    items
        .iter()
        .map(|path| {
            let parts = path.as_array().ok_or(ONE)?;
            if !matches!(
                parts.first().and_then(Value::as_str),
                Some("body" | "headers" | "text" | "status")
            ) {
                return Err(ONE);
            }
            parts
                .iter()
                .map(|part| match part {
                    Value::String(key) => Ok(PathPart::Key(key.clone())),
                    other => match other.as_i64() {
                        Some(index) if index >= 0 => Ok(PathPart::Index(index)),
                        _ => Err(ONE),
                    },
                })
                .collect()
        })
        .collect()
}
