//! Edited copies of a definition, and what each step inherits from its saved request.
//! Port of `PipelineStepEditor` (step operations) and `PipelineInheritedSettings`.
//! Fixtures: `migration/fixtures/pipeline_7c_editor.json`.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use ts_rs::TS;
use url::Url;

use super::assertions::is_valid;
use super::authoring::{ResponseField, schema_fields};
use super::diagnostics::protected_destination;
use super::expression::{Reference, extract_references};
use super::model::{Step, parse_definition};
use super::overrides::{AssertionInput, EditableBody, editable_body};
use super::values::{format_sensitive_paths, parse_sensitive_paths};
use crate::request::{ApiKeyLocation, BodyType, HttpRequestDraft, RequestAuth};

const NOT_EDITED: &str = "Pipeline definition could not be edited.";
const NOT_DUPLICATED: &str = "Step could not be duplicated.";
const NOT_INSPECTED: &str = "Could not inspect step dependencies.";

/// One change. New IDs and checked names come from the webview.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export, export_to = "pipeline.ts")]
pub enum StepEdit {
    Add {
        step_id: String,
        name: String,
        request_id: String,
    },
    Remove {
        step_id: String,
    },
    ReplaceRequest {
        step_id: String,
        request_id: String,
    },
    Duplicate {
        step_id: String,
        new_id: String,
        name: String,
    },
    SetEnabled {
        step_id: String,
        enabled: bool,
    },
    SetTimeout {
        step_id: String,
        #[ts(type = "number | null")]
        timeout_ms: Option<i64>,
    },
    Rename {
        step_id: String,
        name: String,
    },
    Move {
        step_id: String,
        #[ts(type = "number")]
        index: usize,
    },
    /// Replaces any override of the same target.
    SetOverride {
        step_id: String,
        #[ts(type = "unknown")]
        item: Value,
    },
    ResetOverride {
        step_id: String,
        target: String,
        /// Header or query name.
        name: Option<String>,
    },
    SaveAssertion {
        step_id: String,
        #[ts(type = "unknown")]
        assertion: Value,
    },
    RemoveAssertion {
        step_id: String,
        assertion_id: String,
    },
    SetSensitivePaths {
        step_id: String,
        text: String,
    },
}

fn unique_steps(format_version: i64, definition: &Value) -> Option<Vec<Step>> {
    let steps = parse_definition(format_version, definition).ok()?;
    let mut seen = HashSet::new();
    steps
        .iter()
        .all(|step| seen.insert(step.id.as_str()))
        .then_some(steps)
}

pub fn edit_definition(
    format_version: i64,
    definition: &Value,
    edit: &StepEdit,
) -> Result<Value, &'static str> {
    if let StepEdit::SetTimeout {
        timeout_ms: Some(ms),
        ..
    } = edit
        && !(1000..=300_000).contains(ms)
    {
        return Err("Timeout must be between 1 and 300 seconds.");
    }
    match edit {
        StepEdit::SetSensitivePaths { text, .. } => {
            parse_sensitive_paths(text)?;
        }
        StepEdit::SaveAssertion { assertion, .. } => check_assertion(assertion)?,
        StepEdit::SetOverride { item, .. } if target_of(item).is_none() => {
            return Err("Invalid override target.");
        }
        _ => {}
    }
    let failed = match edit {
        StepEdit::Duplicate { .. } => NOT_DUPLICATED,
        _ => NOT_EDITED,
    };
    apply(format_version, definition, edit).ok_or(failed)
}

fn apply(format_version: i64, definition: &Value, edit: &StepEdit) -> Option<Value> {
    let parsed = unique_steps(format_version, definition)?;
    let index = |id: &str| parsed.iter().position(|step| step.id == id);
    let mut copy = definition.clone();
    let steps = copy.get_mut("steps")?.as_array_mut()?;
    match edit {
        StepEdit::Add {
            step_id,
            name,
            request_id,
        } => steps.push(json!({
            "id": step_id, "name": name, "requestId": request_id, "kind": "http_request",
            "enabled": true, "overrides": [], "assertions": [],
        })),
        StepEdit::Remove { step_id } => {
            steps.remove(index(step_id)?);
        }
        StepEdit::ReplaceRequest {
            step_id,
            request_id,
        } => set(steps, index(step_id)?, "requestId", json!(request_id))?,
        StepEdit::Duplicate {
            step_id,
            new_id,
            name,
        } => {
            let at = index(step_id)?;
            let mut twin = steps.get(at)?.clone();
            let map = twin.as_object_mut()?;
            map.insert("id".into(), json!(new_id));
            map.insert("name".into(), json!(name));
            steps.insert(at + 1, twin);
        }
        StepEdit::SetEnabled { step_id, enabled } => {
            set(steps, index(step_id)?, "enabled", json!(enabled))?;
        }
        StepEdit::SetTimeout {
            step_id,
            timeout_ms,
        } => {
            let at = index(step_id)?;
            match timeout_ms {
                Some(ms) => set(steps, at, "timeoutMs", json!(ms))?,
                None => {
                    steps
                        .get_mut(at)?
                        .as_object_mut()?
                        .shift_remove("timeoutMs");
                }
            }
        }
        StepEdit::Rename { step_id, name } => set(steps, index(step_id)?, "name", json!(name))?,
        StepEdit::Move { step_id, index: to } => {
            if *to >= steps.len() {
                return None;
            }
            let step = steps.remove(index(step_id)?);
            steps.insert(*to, step);
        }
        StepEdit::SetOverride { step_id, item } => {
            let (kind, name) = target_of(item)?;
            let list = list_of(steps, index(step_id)?, "overrides")?;
            list.retain(|other| !same_target(other, kind, name));
            list.push(item.clone());
        }
        StepEdit::ResetOverride {
            step_id,
            target,
            name,
        } => {
            list_of(steps, index(step_id)?, "overrides")?
                .retain(|other| !same_target(other, target, name.as_deref().unwrap_or("")));
        }
        StepEdit::SaveAssertion { step_id, assertion } => {
            let list = list_of(steps, index(step_id)?, "assertions")?;
            let id = &assertion["id"];
            if list.iter().filter(|a| &a["id"] == id).count() > 1 {
                return None;
            }
            match list.iter().position(|a| &a["id"] == id) {
                Some(at) => list[at] = assertion.clone(),
                None => list.push(assertion.clone()),
            }
        }
        StepEdit::RemoveAssertion {
            step_id,
            assertion_id,
        } => {
            let list = list_of(steps, index(step_id)?, "assertions")?;
            let matches = |a: &Value| a["id"].as_str() == Some(assertion_id);
            if list.iter().filter(|a| matches(a)).count() != 1 {
                return None;
            }
            list.retain(|a| !matches(a));
        }
        StepEdit::SetSensitivePaths { step_id, text } => {
            let at = index(step_id)?;
            let paths = parse_sensitive_paths(text).ok()?;
            if paths.is_empty() {
                steps
                    .get_mut(at)?
                    .as_object_mut()?
                    .shift_remove("sensitivePaths");
            } else {
                set(
                    steps,
                    at,
                    "sensitivePaths",
                    serde_json::to_value(paths).ok()?,
                )?;
            }
        }
    }
    Some(copy)
}

fn set(steps: &mut [Value], at: usize, key: &str, value: Value) -> Option<()> {
    steps
        .get_mut(at)?
        .as_object_mut()?
        .insert(key.into(), value);
    Some(())
}

fn check_assertion(assertion: &Value) -> Result<(), &'static str> {
    let mut enabled = assertion.clone();
    if let Some(map) = enabled.as_object_mut() {
        map.insert("enabled".into(), json!(true));
    }
    if !is_valid(&enabled) {
        return Err("Invalid assertion.");
    }
    match assertion.get("enabled") {
        None | Some(Value::Null | Value::Bool(_)) => Ok(()),
        Some(_) => Err("Invalid assertion state."),
    }
}

/// The override's kind and, for headers and query parameters, its name.
fn target_of(item: &Value) -> Option<(&str, &str)> {
    let kind = item["target"]["kind"].as_str()?;
    match kind {
        "url" | "body" => Some((kind, "")),
        "header" | "query" => Some((kind, item["target"]["key"].as_str()?)),
        _ => None,
    }
}

fn same_target(item: &Value, kind: &str, name: &str) -> bool {
    target_of(item).is_some_and(|(other, key)| {
        other == kind
            && match kind {
                "header" => key.to_lowercase() == name.to_lowercase(),
                "query" => key == name,
                _ => true,
            }
    })
}

/// The step's list under `key`, made when absent.
fn list_of<'a>(steps: &'a mut [Value], at: usize, key: &str) -> Option<&'a mut Vec<Value>> {
    let slot = steps
        .get_mut(at)?
        .as_object_mut()?
        .entry(key)
        .or_insert_with(|| json!([]));
    if slot.is_null() {
        *slot = json!([]);
    }
    slot.as_array_mut()
}

/// IDs of the steps whose overrides read a response of `step_id`.
pub fn dependents(
    format_version: i64,
    definition: &Value,
    step_id: &str,
) -> Result<Vec<String>, &'static str> {
    let steps = parse_definition(format_version, definition).map_err(|_| NOT_INSPECTED)?;
    let mut found = Vec::new();
    for step in steps {
        let references = extract_references(&step.overrides).map_err(|_| NOT_INSPECTED)?;
        if references.iter().any(
            |reference| matches!(reference, Reference::Step { step_id: id, .. } if id == step_id),
        ) {
            found.push(step.id);
        }
    }
    Ok(found)
}

/// A saved URL with everything but scheme, host and port hidden.
pub fn saved_destination(source: &str) -> String {
    match Url::parse(source) {
        Ok(url) if !source.contains("{{") && !source.contains("}}") => {
            protected_destination(&url, false, &[])
        }
        _ => "[destination hidden]".to_owned(),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub struct StepDetails {
    pub url_overridden: bool,
    /// Absent when the saved request is not available.
    pub auth_summary: Option<String>,
    pub content_type_source: Option<String>,
    /// Header and query overrides, then the URL one.
    pub overrides: Vec<OverrideView>,
    pub body: BodyView,
    pub assertions: Vec<AssertionView>,
    /// One path per line, as the dialog shows them.
    pub sensitive_paths: String,
    /// Fields of the saved request's response schema.
    pub schema_fields: Vec<ResponseField>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub struct OverrideView {
    pub target: String,
    pub name: String,
    pub removed: bool,
    pub value: String,
    pub editable: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub struct BodyView {
    /// `inherited`, `removed` or `overridden`.
    pub state: String,
    /// The saved request's body type. Absent when the request is not available.
    pub body_type: Option<BodyType>,
    pub editable: bool,
    /// The dialog text of the current override.
    pub current: Option<EditableBody>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub struct AssertionView {
    pub id: Option<String>,
    pub label: String,
    /// Absent when this app cannot edit the stored form.
    pub input: Option<AssertionInput>,
}

impl PartialEq for AssertionView {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id && self.label == other.label
    }
}
impl Eq for AssertionView {}

/// Details per step ID. Never holds saved or resolved values.
pub fn describe_steps(
    format_version: i64,
    definition: &Value,
    drafts: &HashMap<String, HttpRequestDraft>,
) -> Result<HashMap<String, StepDetails>, &'static str> {
    let steps = parse_definition(format_version, definition).map_err(|_| NOT_EDITED)?;
    Ok(steps
        .iter()
        .map(|step| {
            let draft = drafts.get(&step.request_id);
            let details = StepDetails {
                url_overridden: step.overrides.iter().any(|item| kind_of(item) == "url"),
                auth_summary: draft.map(|d| auth_summary(step, d)),
                content_type_source: draft.map(|d| content_type_source(step, d).to_owned()),
                overrides: override_views(step),
                body: body_view(step, draft.map(|d| d.body.kind)),
                assertions: step.assertions.iter().map(assertion_view).collect(),
                sensitive_paths: format_sensitive_paths(&step.sensitive_paths),
                schema_fields: draft
                    .map(|d| schema_fields(&d.response_schema_source))
                    .unwrap_or_default(),
            };
            (step.id.clone(), details)
        })
        .collect())
}

fn override_views(step: &Step) -> Vec<OverrideView> {
    let view = |item: &Value| {
        let (target, name) = target_of(item)?;
        if target == "body" {
            return None;
        }
        let removed = item["operation"] == "remove";
        let text = item["value"]["text"].as_str();
        let template = item["operation"] == "set" && item["value"]["kind"] == "template";
        Some(OverrideView {
            target: target.to_owned(),
            name: name.to_owned(),
            removed,
            value: text.unwrap_or_default().to_owned(),
            editable: (removed && target != "url") || (template && text.is_some()),
        })
    };
    let keyed = step.overrides.iter().filter(|i| kind_of(i) != "url");
    let url = step.overrides.iter().rev().find(|i| kind_of(i) == "url");
    keyed.chain(url).filter_map(view).collect()
}

fn body_view(step: &Step, body_type: Option<BodyType>) -> BodyView {
    let current = step.overrides.iter().rev().find(|i| kind_of(i) == "body");
    let state = match operation(current) {
        _ if current.is_none() => "inherited",
        Some("remove") => "removed",
        _ => "overridden",
    };
    let editable = body_type.is_some_and(|kind| {
        kind != BodyType::Graphql
            && current.is_none_or(|item| {
                item["operation"] == "remove"
                    || (item["bodyFormat"] == "json" && kind == BodyType::Json)
                    || (item["bodyFormat"] == "raw"
                        && matches!(kind, BodyType::Raw | BodyType::None))
            })
    });
    BodyView {
        state: state.to_owned(),
        body_type,
        editable,
        current: current
            .zip(body_type)
            .and_then(|(item, kind)| editable_body(item, kind)),
    }
}

fn assertion_view(assertion: &Value) -> AssertionView {
    let mut enabled = assertion.clone();
    if let Some(map) = enabled.as_object_mut() {
        map.insert("enabled".into(), json!(true));
    }
    let valid = is_valid(&enabled);
    let source = assertion["source"].as_str().unwrap_or("");
    let operator = assertion["operator"].as_str().unwrap_or("");
    let name = match (source, operator) {
        _ if !valid => "Unsupported assertion",
        ("status", "in_range") => "Status in range",
        ("status", _) => "Status equals",
        (_, "exists") => "JSON exists",
        _ => "JSON equals",
    };
    let off = assertion["enabled"] == json!(false);
    let id = assertion["id"].as_str();
    let number = |value: &Value, or: &str| match value {
        Value::Null => or.to_owned(),
        other => other.to_string(),
    };
    let expected = &assertion["expected"];
    AssertionView {
        id: id.map(str::to_owned),
        label: format!("{name}{}", if off { " (disabled)" } else { "" }),
        input: id.filter(|_| valid).map(|id| AssertionInput {
            id: id.to_owned(),
            source: source.to_owned(),
            operator: operator.to_owned(),
            enabled: !off,
            path: assertion["path"].as_str().unwrap_or("$").to_owned(),
            expected: if source == "body" {
                if assertion.get("expected").is_some() {
                    expected.to_string()
                } else {
                    "null".to_owned()
                }
            } else if expected.is_object() {
                number(&expected["min"], "200")
            } else {
                number(expected, "200")
            },
            maximum: number(&expected["max"], "299"),
        }),
    }
}

fn kind_of(item: &Value) -> &str {
    item["target"]["kind"].as_str().unwrap_or("")
}

/// The last override of this header (any case) or query key.
fn find_override<'a>(step: &'a Step, kind: &str, key: &str) -> Option<&'a Value> {
    step.overrides.iter().rev().find(|item| {
        !key.is_empty()
            && kind_of(item) == kind
            && item["target"]["key"].as_str().is_some_and(|target| {
                if kind == "header" {
                    target.to_lowercase() == key.to_lowercase()
                } else {
                    target == key
                }
            })
    })
}

fn operation(item: Option<&Value>) -> Option<&str> {
    item.and_then(|item| item["operation"].as_str())
}

fn auth_summary(step: &Step, draft: &HttpRequestDraft) -> String {
    let (label, kind, key) = match &draft.auth {
        RequestAuth::None => ("None", "", ""),
        RequestAuth::Bearer { .. } => ("Bearer", "header", "Authorization"),
        RequestAuth::Basic { .. } => ("Basic", "header", "Authorization"),
        RequestAuth::ApiKey { name, location, .. } => (
            "API key",
            match location {
                ApiKeyLocation::Header => "header",
                ApiKeyLocation::Query => "query",
            },
            name.trim_matches(crate::request::is_dart_space),
        ),
    };
    if key.contains("{{") {
        return format!("Auth: {label} · dynamic key");
    }
    let status = match operation(find_override(step, kind, key)) {
        Some("remove") => "suppressed by pipeline",
        Some("set") => "replaced by pipeline",
        _ => "inherited",
    };
    format!("Auth: {label} · {status}")
}

fn content_type_source(step: &Step, draft: &HttpRequestDraft) -> &'static str {
    match operation(find_override(step, "header", "content-type")) {
        Some("remove") => return "suppressed by pipeline",
        Some("set") => return "overridden by pipeline",
        _ => {}
    }
    let body = step.overrides.iter().rev().find(|i| kind_of(i) == "body");
    if body.is_none() && draft.body.kind == BodyType::FormData {
        return "multipart boundary set by transport";
    }
    if let RequestAuth::ApiKey {
        name,
        location: ApiKeyLocation::Header,
        ..
    } = &draft.auth
    {
        if name.contains("{{") {
            return "depends on environment";
        }
        if name.to_lowercase() == "content-type" {
            return "set by saved authentication";
        }
    }
    let mut headers = draft.headers.iter().filter(|header| header.enabled);
    if headers
        .clone()
        .any(|header| header.key.to_lowercase() == "content-type")
    {
        return "inherited header";
    }
    if headers.any(|header| header.key.contains("{{")) {
        return "depends on environment";
    }
    if let Some(body) = body {
        return if operation(Some(body)) == Some("remove") {
            "no body default"
        } else if draft.body.kind == BodyType::Json {
            "automatic JSON"
        } else {
            "automatic plain text"
        };
    }
    let blank = draft
        .body
        .text
        .trim_matches(crate::request::is_dart_space)
        .is_empty();
    match draft.body.kind {
        BodyType::None => "no body default",
        BodyType::Graphql => "automatic JSON",
        BodyType::UrlEncoded => "automatic URL-encoded form",
        BodyType::Raw | BodyType::Json if blank => "no body default",
        BodyType::Json => "automatic JSON",
        BodyType::Raw => "automatic plain text",
        BodyType::FormData => "multipart boundary set by transport",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixtures() -> Value {
        serde_json::from_str(include_str!(
            "../../../../../migration/fixtures/pipeline_7c_editor.json"
        ))
        .unwrap()
    }

    fn check(wrong: &mut Vec<String>, case: &Value, got: Value) {
        if got != case["result"] {
            wrong.push(format!("{case}\n  got {got}"));
        }
    }

    #[test]
    fn editor_matches_dart() {
        let fixtures = fixtures();
        let mut wrong = Vec::new();
        for case in fixtures["edits"].as_array().unwrap() {
            let edit: StepEdit = serde_json::from_value(case["edit"].clone()).unwrap();
            let got = edit_definition(
                case["version"].as_i64().unwrap(),
                &case["definition"],
                &edit,
            )
            .unwrap_or_else(|message| json!(message));
            check(&mut wrong, case, got);
        }
        for case in fixtures["dependents"].as_array().unwrap() {
            let got = dependents(1, &case["definition"], case["stepId"].as_str().unwrap())
                .map_or_else(|message| json!(message), |ids| json!(ids));
            check(&mut wrong, case, got);
        }
        for case in fixtures["settings"].as_array().unwrap() {
            let draft: HttpRequestDraft = serde_json::from_value(case["draft"].clone()).unwrap();
            let definition = json!({ "steps": [case["step"]] });
            let drafts = HashMap::from([("r".to_owned(), draft)]);
            let details = describe_steps(1, &definition, &drafts).unwrap();
            let step = &details["s"];
            check(
                &mut wrong,
                case,
                json!([step.auth_summary, step.content_type_source]),
            );
        }
        for case in fixtures["destinations"].as_array().unwrap() {
            let got = json!(saved_destination(case["url"].as_str().unwrap()));
            check(&mut wrong, case, got);
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    }
}
