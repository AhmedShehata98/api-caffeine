//! Copies a definition under new step IDs, rewriting the references between steps.
//! Port of `PipelineDuplicator.duplicate`. Fixtures: `migration/fixtures/pipeline_7c.json`.

use serde_json::{Map, Value};
use std::collections::HashMap;

use super::expression::{FormatError, PathPart, Reference, parse_reference_value, parse_template};
use super::model::parse_definition;

type Ids<'a> = HashMap<String, &'a str>;

/// `new_ids` holds one unused ID per step, in step order.
pub fn duplicate_definition(
    format_version: i64,
    definition: &Value,
    new_ids: &[String],
) -> Result<Value, FormatError> {
    let steps = parse_definition(format_version, definition).map_err(|_| FormatError)?;
    if steps.len() != new_ids.len() {
        return Err(FormatError);
    }
    // All old-to-new pairs first: a reference may point at any step.
    let mut ids = Ids::new();
    for (step, id) in steps.iter().zip(new_ids) {
        if ids.insert(step.id.clone(), id.as_str()).is_some() {
            return Err(FormatError);
        }
    }
    let mut copy = definition.clone();
    let stored = copy
        .get_mut("steps")
        .and_then(Value::as_array_mut)
        .ok_or(FormatError)?;
    for (step, id) in stored.iter_mut().zip(new_ids) {
        let step = step.as_object_mut().ok_or(FormatError)?;
        step.insert("id".into(), Value::String(id.clone()));
        let Some(Value::Array(overrides)) = step.get_mut("overrides") else {
            continue;
        };
        for entry in overrides {
            if let Some(value) = entry.as_object_mut().and_then(|o| o.get_mut("value")) {
                *value = rewrite(value, &ids)?;
            }
        }
    }
    Ok(copy)
}

fn rewrite(value: &Value, ids: &Ids) -> Result<Value, FormatError> {
    match value {
        Value::Array(items) => items.iter().map(|item| rewrite(item, ids)).collect(),
        Value::Object(map) => rewrite_map(map, ids),
        other => Ok(other.clone()),
    }
}

fn rewrite_map(map: &Map<String, Value>, ids: &Ids) -> Result<Value, FormatError> {
    let mut copy = map.clone();
    match map.get("kind").and_then(Value::as_str) {
        Some("literal") => {}
        Some("reference") => {
            if let Reference::Step { step_id, .. } = parse_reference_value(map)?
                && let Some(id) = ids.get(&step_id)
            {
                copy.insert("stepId".into(), Value::String((*id).to_owned()));
            }
        }
        Some("template") => {
            let text = map.get("text").and_then(Value::as_str).ok_or(FormatError)?;
            copy.insert("text".into(), Value::String(rewrite_template(text, ids)?));
        }
        _ => {
            for item in copy.values_mut() {
                *item = rewrite(item, ids)?;
            }
        }
    }
    Ok(Value::Object(copy))
}

fn rewrite_template(text: &str, ids: &Ids) -> Result<String, FormatError> {
    let mut result = String::new();
    let mut previous = 0;
    for binding in parse_template(text)? {
        result.push_str(&text[previous..binding.start]);
        match &binding.reference {
            Reference::Step {
                step_id,
                field,
                path,
            } if ids.contains_key(step_id) => {
                result.push_str(&expression(ids[step_id], field, path));
            }
            _ => result.push_str(&text[binding.start..binding.end]),
        }
        previous = binding.end;
    }
    result.push_str(&text[previous..]);
    Ok(result)
}

fn quoted(text: &str) -> String {
    serde_json::to_string(text).unwrap_or_default()
}

fn expression(id: &str, field: &str, path: &[PathPart]) -> String {
    let mut parts = format!("[{}]", quoted(field));
    for part in path {
        match part {
            PathPart::Key(key) => parts.push_str(&format!("[{}]", quoted(key))),
            PathPart::Index(index) => parts.push_str(&format!("[{index}]")),
        }
    }
    format!("{{{{steps[{}].response{parts}}}}}", quoted(id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn copies_match_dart() {
        let fixtures: Value = serde_json::from_str(include_str!(
            "../../../../../../migration/fixtures/pipeline_7c.json"
        ))
        .unwrap();
        let mut wrong = Vec::new();
        for case in fixtures["duplicates"].as_array().unwrap() {
            let ids: Vec<String> = serde_json::from_value(case["ids"].clone()).unwrap();
            let got =
                duplicate_definition(case["version"].as_i64().unwrap(), &case["definition"], &ids)
                    .unwrap_or_else(|_| json!("error"));
            if got != case["result"] {
                wrong.push(format!(
                    "{}\n  want {}\n  got  {got}",
                    case["definition"], case["result"]
                ));
            }
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    }
}
