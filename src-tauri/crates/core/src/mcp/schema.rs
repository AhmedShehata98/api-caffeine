//! A bounded JSON Schema subset for tool argument forms and output checks.
//! Ports `SchemaFormBuilder`, `SchemaFormValues` and `McpOutputDiagnostics`.
//! No external reference is fetched. Anything outside the subset falls back to
//! raw JSON with the reason named.
//!
//! A picked variant travels as `{"$variant": index, "value": ...}`, only at a
//! variant position. This stands in for Dart's `SchemaVariantValue`.

use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{Map, Value, json};
use ts_rs::TS;

use super::error::{Code, Kind, McpError};

const MAX_DEPTH: usize = 32;
const MAX_NODES: usize = 10_000;
const BUDGET: Duration = Duration::from_millis(100);
const MAX_INPUT_UNITS: usize = 256 * 1024;
const DIALECT: &str = "https://json-schema.org/draft/2020-12/schema";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpFieldType")]
pub enum FieldType {
    Object,
    Array,
    String,
    Integer,
    Number,
    Boolean,
    Null,
    Variant,
}

impl FieldType {
    /// The Dart enum name, which appears in field error messages.
    fn dart_name(self) -> &'static str {
        match self {
            FieldType::Object => "object",
            FieldType::Array => "array",
            FieldType::String => "string",
            FieldType::Integer => "integer",
            FieldType::Number => "number",
            FieldType::Boolean => "boolean",
            FieldType::Null => "nullValue",
            FieldType::Variant => "variant",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpFormProperty")]
pub struct FormProperty {
    pub name: String,
    pub spec: FormSpec,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpFormSpec")]
pub struct FormSpec {
    #[serde(rename = "type")]
    #[ts(rename = "type")]
    pub field_type: FieldType,
    pub title: Option<String>,
    pub description: Option<String>,
    /// In schema order.
    pub properties: Vec<FormProperty>,
    pub required: Vec<String>,
    pub items: Option<Box<FormSpec>>,
    #[ts(type = "unknown[] | null")]
    pub enum_values: Option<Vec<Value>>,
    pub has_default: bool,
    #[ts(type = "unknown")]
    pub default_value: Value,
    pub additional_properties: bool,
    pub variants: Vec<FormSpec>,
    pub exclusive: bool,
    /// The form value a new field of this kind starts with.
    #[ts(type = "unknown")]
    pub initial: Value,
}

impl FormSpec {
    fn new(field_type: FieldType) -> FormSpec {
        FormSpec {
            field_type,
            title: None,
            description: None,
            properties: Vec::new(),
            required: Vec::new(),
            items: None,
            enum_values: None,
            has_default: false,
            default_value: Value::Null,
            additional_properties: true,
            variants: Vec::new(),
            exclusive: false,
            initial: Value::Null,
        }
    }

    fn fill_initial(&mut self) {
        for property in &mut self.properties {
            property.spec.fill_initial();
        }
        if let Some(items) = &mut self.items {
            items.fill_initial();
        }
        for variant in &mut self.variants {
            variant.fill_initial();
        }
        self.initial = initial(self);
    }

    fn property(&self, name: &str) -> Option<&FormSpec> {
        self.properties
            .iter()
            .find(|p| p.name == name)
            .map(|p| &p.spec)
    }

    fn requires(&self, name: &str) -> bool {
        self.required.iter().any(|r| r == name)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export, export_to = "mcp.ts", rename = "McpSchemaPlan")]
pub enum SchemaPlan {
    Form { spec: Box<FormSpec> },
    Raw { reason: String },
}

/// Why a plan or a check fell back. Never contains schema or argument values.
#[derive(Debug)]
pub struct Fallback(String);

impl Fallback {
    fn new(reason: &str) -> Fallback {
        Fallback(reason.to_owned())
    }
}

type Built<T> = Result<T, Fallback>;

struct Budget {
    start: Instant,
    nodes: usize,
}

impl Budget {
    fn new() -> Budget {
        Budget {
            start: Instant::now(),
            nodes: 0,
        }
    }

    fn check(&mut self, depth: usize) -> Built<()> {
        if depth > MAX_DEPTH {
            return Err(Fallback::new("Schema depth exceeds 32"));
        }
        self.nodes += 1;
        if self.nodes > MAX_NODES || self.start.elapsed() >= BUDGET {
            return Err(Fallback::new("Schema processing exceeded its budget"));
        }
        Ok(())
    }
}

const SUPPORTED: [&str; 20] = [
    "type",
    "properties",
    "required",
    "enum",
    "default",
    "items",
    "$ref",
    "$defs",
    "oneOf",
    "anyOf",
    "additionalProperties",
    "title",
    "description",
    "$schema",
    "$id",
    "$comment",
    "examples",
    "deprecated",
    "readOnly",
    "writeOnly",
];
const REF_SIBLINGS: [&str; 7] = [
    "$ref",
    "$defs",
    "title",
    "description",
    "$schema",
    "$id",
    "$comment",
];
const VARIANT_KEYS: [&str; 9] = [
    "oneOf",
    "anyOf",
    "type",
    "title",
    "description",
    "$defs",
    "$schema",
    "$id",
    "$comment",
];

fn text(value: &Map<String, Value>, key: &str) -> Built<Option<String>> {
    match value.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => Ok(Some(s.clone())),
        Some(_) => Err(Fallback::new("Malformed schema metadata")),
    }
}

fn percent_decode(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] == b'%' {
            let pair = text.get(at + 1..at + 3)?;
            out.push(u8::from_str_radix(pair, 16).ok()?);
            at += 3;
        } else {
            out.push(bytes[at]);
            at += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn json_copy(value: &Value, depth: usize, budget: &mut Budget) -> Built<Value> {
    budget.check(depth)?;
    Ok(match value {
        Value::Array(items) => Value::Array(
            items
                .iter()
                .map(|item| json_copy(item, depth + 1, budget))
                .collect::<Built<_>>()?,
        ),
        Value::Object(map) => Value::Object(
            map.iter()
                .map(|(k, v)| Ok((k.clone(), json_copy(v, depth + 1, budget)?)))
                .collect::<Built<_>>()?,
        ),
        other => other.clone(),
    })
}

fn resolve<'a>(
    root: &'a Value,
    reference: &str,
    depth: usize,
    budget: &mut Budget,
) -> Built<&'a Value> {
    let pointer =
        percent_decode(&reference[1..]).ok_or(Fallback::new("Invalid local reference"))?;
    if !pointer.is_empty() && !pointer.starts_with('/') {
        return Err(Fallback::new("Local anchors require raw JSON"));
    }
    let mut target = root;
    if !pointer.is_empty() {
        for part in pointer[1..].split('/') {
            budget.check(depth)?;
            let key = part.replace("~1", "/").replace("~0", "~");
            target = target
                .as_object()
                .and_then(|map| map.get(&key))
                .ok_or(Fallback::new("Local reference not found"))?;
        }
    }
    Ok(target)
}

fn build_node(
    value: &Value,
    root: &Value,
    depth: usize,
    refs: &[String],
    budget: &mut Budget,
    root_node: bool,
) -> Built<FormSpec> {
    budget.check(depth)?;
    let Some(value) = value.as_object() else {
        return Err(Fallback::new(
            "Boolean or malformed schemas require raw JSON",
        ));
    };
    if depth > 0 && value.contains_key("$id") {
        return Err(Fallback::new("Nested schema identifiers require raw JSON"));
    }
    if value.contains_key("$schema") && value["$schema"].as_str() != Some(DIALECT) {
        return Err(Fallback::new("Unsupported schema dialect"));
    }
    for key in value.keys() {
        budget.check(depth)?;
        if !SUPPORTED.contains(&key.as_str()) {
            return Err(Fallback(format!("Unsupported schema keyword: {key}")));
        }
    }
    if let Some(reference) = value.get("$ref") {
        let Some(reference) = reference.as_str().filter(|r| r.starts_with('#')) else {
            return Err(Fallback::new("External $ref not supported"));
        };
        if value
            .keys()
            .any(|key| !REF_SIBLINGS.contains(&key.as_str()))
        {
            return Err(Fallback::new("Reference siblings require raw JSON"));
        }
        if refs.iter().any(|seen| seen == reference) {
            return Err(Fallback::new("Recursive reference requires raw JSON"));
        }
        let target = resolve(root, reference, depth, budget)?;
        let mut next = refs.to_vec();
        next.push(reference.to_owned());
        return build_node(target, root, depth + 1, &next, budget, root_node);
    }
    let alternatives = match value.get("oneOf") {
        Some(v) if !v.is_null() => Some(v),
        _ => value.get("anyOf").filter(|v| !v.is_null()),
    };
    if (value.contains_key("oneOf") || value.contains_key("anyOf")) && alternatives.is_none() {
        return Err(Fallback::new("Malformed variants"));
    }
    if let Some(alternatives) = alternatives {
        let list = alternatives.as_array().filter(|l| !l.is_empty());
        let Some(list) = list.filter(|_| {
            value.keys().all(|key| VARIANT_KEYS.contains(&key.as_str()))
                && !(value.contains_key("oneOf") && value.contains_key("anyOf"))
        }) else {
            return Err(Fallback::new(
                "Combined variant constraints require raw JSON",
            ));
        };
        let variants = list
            .iter()
            .map(|item| build_node(item, root, depth + 1, refs, budget, false))
            .collect::<Built<Vec<_>>>()?;
        if value.contains_key("type")
            && (value["type"].as_str() != Some("object")
                || variants.iter().any(|v| v.field_type != FieldType::Object))
        {
            return Err(Fallback::new("Combined variant types require raw JSON"));
        }
        return Ok(FormSpec {
            title: text(value, "title")?,
            description: text(value, "description")?,
            exclusive: value.contains_key("oneOf"),
            variants,
            ..FormSpec::new(FieldType::Variant)
        });
    }
    if value.contains_key("type") && value["type"].is_null() {
        return Err(Fallback::new("Malformed schema type"));
    }
    let raw_type = match value.get("type") {
        Some(t) => Some(t.clone()),
        None if value.contains_key("properties") || root_node => Some(json!("object")),
        None => None,
    };
    let field_type = match raw_type.as_ref().and_then(Value::as_str) {
        Some("object") => FieldType::Object,
        Some("array") => FieldType::Array,
        Some("string") => FieldType::String,
        Some("integer") => FieldType::Integer,
        Some("number") => FieldType::Number,
        Some("boolean") => FieldType::Boolean,
        Some("null") => FieldType::Null,
        _ => return Err(Fallback::new("Unsupported or missing schema type")),
    };
    let mut properties = Vec::new();
    if let Some(fields) = value.get("properties").filter(|v| !v.is_null()) {
        let Some(fields) = fields
            .as_object()
            .filter(|_| field_type == FieldType::Object)
        else {
            return Err(Fallback::new("Invalid object properties"));
        };
        for (name, field) in fields {
            properties.push(FormProperty {
                name: name.clone(),
                spec: build_node(field, root, depth + 1, refs, budget, false)?,
            });
        }
    }
    let mut required: Vec<String> = Vec::new();
    if let Some(fields) = value.get("required").filter(|v| !v.is_null()) {
        let names: Option<Vec<&str>> = fields
            .as_array()
            .filter(|_| field_type == FieldType::Object)
            .and_then(|l| l.iter().map(Value::as_str).collect());
        let Some(names) = names else {
            return Err(Fallback::new("Invalid required fields"));
        };
        for name in names {
            if !required.iter().any(|r| r == name) {
                required.push(name.to_owned());
            }
        }
        if !required
            .iter()
            .all(|r| properties.iter().any(|p| &p.name == r))
        {
            return Err(Fallback::new(
                "Required fields without properties require raw JSON",
            ));
        }
    }
    if value.contains_key("additionalProperties") && value["additionalProperties"].is_null() {
        return Err(Fallback::new("Malformed additional properties"));
    }
    let additional = match value.get("additionalProperties") {
        None => true,
        Some(Value::Bool(b)) => *b,
        Some(_) => {
            return Err(Fallback::new(
                "Additional property schemas require raw JSON",
            ));
        }
    };
    let enums = value.get("enum").filter(|v| !v.is_null());
    if (value.contains_key("enum") && enums.is_none())
        || (value.contains_key("required") && value["required"].is_null())
        || (value.contains_key("properties") && value["properties"].is_null())
    {
        return Err(Fallback::new("Malformed schema constraints"));
    }
    if enums.is_some_and(|e| e.as_array().is_none_or(Vec::is_empty)) {
        return Err(Fallback::new("Invalid enum"));
    }
    let title = text(value, "title")?;
    let description = text(value, "description")?;
    let items = if field_type == FieldType::Array {
        let item = value.get("items").unwrap_or(&Value::Null);
        Some(Box::new(build_node(
            item,
            root,
            depth + 1,
            refs,
            budget,
            false,
        )?))
    } else {
        None
    };
    let enum_values = match enums.and_then(Value::as_array) {
        None => None,
        Some(list) => Some(
            list.iter()
                .map(|item| json_copy(item, depth + 1, budget))
                .collect::<Built<Vec<_>>>()?,
        ),
    };
    let default_value = json_copy(
        value.get("default").unwrap_or(&Value::Null),
        depth + 1,
        budget,
    )?;
    Ok(FormSpec {
        title,
        description,
        properties,
        required,
        items,
        enum_values,
        has_default: value.contains_key("default"),
        default_value,
        additional_properties: additional,
        ..FormSpec::new(field_type)
    })
}

/// Builds the form for a schema, or says why only raw JSON can edit it.
pub fn build(schema: &Value) -> Result<FormSpec, String> {
    let mut spec = build_node(schema, schema, 0, &[], &mut Budget::new(), true).map_err(|f| f.0)?;
    spec.fill_initial();
    Ok(spec)
}

/// The plan the webview renders, with the initial form value.
pub fn plan(schema: &Value) -> SchemaPlan {
    match build(schema) {
        Ok(spec) => SchemaPlan::Form {
            spec: Box::new(spec),
        },
        Err(reason) => SchemaPlan::Raw { reason },
    }
}

/// Field messages, in the order they were first reported.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Errors(Vec<(String, String)>);

impl Errors {
    fn set(&mut self, path: String, message: &str) {
        match self.0.iter_mut().find(|(p, _)| *p == path) {
            Some(entry) => entry.1 = message.to_owned(),
            None => self.0.push((path, message.to_owned())),
        }
    }

    fn get(&self, path: &str) -> Option<&str> {
        self.0.iter().find(|(p, _)| p == path).map(|(_, m)| &**m)
    }

    fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    pub fn into_map(self) -> Map<String, Value> {
        self.0
            .into_iter()
            .map(|(path, message)| (path, Value::String(message)))
            .collect()
    }
}

/// Why arguments were not accepted.
#[derive(Debug)]
pub enum ArgumentsError {
    /// Field messages by path. Never contain the values.
    Fields(Errors),
    Message(&'static str),
    /// The schema or input needs raw JSON mode.
    Unportable(String),
}

impl ArgumentsError {
    pub fn into_mcp(self) -> McpError {
        match self {
            ArgumentsError::Fields(_) => McpError::invalid("Fix the invalid tool arguments."),
            ArgumentsError::Message(message) => McpError::invalid(message),
            ArgumentsError::Unportable(reason) => {
                McpError::new(Kind::Validation, Some(Code::SchemaUnportable), reason)
            }
        }
    }
}

fn selected(value: &Value) -> Option<(i64, &Value)> {
    let map = value.as_object()?;
    if map.len() != 2 {
        return None;
    }
    Some((map.get("$variant")?.as_i64()?, map.get("value")?))
}

fn numbers_equal(left: &serde_json::Number, right: &serde_json::Number) -> bool {
    match (left.as_i64(), right.as_i64()) {
        (Some(a), Some(b)) => a == b,
        _ => match (left.as_u64(), right.as_u64()) {
            (Some(a), Some(b)) => a == b,
            _ => left.as_f64() == right.as_f64(),
        },
    }
}

fn equal(left: &Value, right: &Value, depth: usize, budget: &mut Budget) -> Built<bool> {
    budget.check(depth)?;
    Ok(match (left, right) {
        (Value::Array(a), Value::Array(b)) => {
            if a.len() != b.len() {
                return Ok(false);
            }
            let mut all = true;
            for (x, y) in a.iter().zip(b) {
                all &= equal(x, y, depth + 1, budget)?;
            }
            all
        }
        (Value::Object(a), Value::Object(b)) => {
            if a.len() != b.len() {
                return Ok(false);
            }
            let mut all = true;
            for (key, x) in a {
                match b.get(key) {
                    Some(y) => all &= equal(x, y, depth + 1, budget)?,
                    None => all = false,
                }
            }
            all
        }
        (Value::Number(a), Value::Number(b)) => numbers_equal(a, b),
        (a, b) => a == b,
    })
}

fn check_enum(
    spec: &FormSpec,
    value: &Value,
    path: &str,
    depth: usize,
    budget: &mut Budget,
    errors: &mut Errors,
) -> Built<()> {
    if let Some(allowed) = &spec.enum_values {
        let mut found = false;
        for item in allowed {
            if equal(item, value, depth, budget)? {
                found = true;
                break;
            }
        }
        if !found {
            errors.set(path.to_owned(), "Choose an enum value");
        }
    }
    Ok(())
}

fn type_matches(field_type: FieldType, value: &Value) -> bool {
    match field_type {
        FieldType::Object => value.is_object(),
        FieldType::Array => value.is_array(),
        FieldType::String => value.is_string(),
        FieldType::Integer => value.as_number().is_some_and(|n| {
            n.is_i64()
                || n.is_u64()
                || n.as_f64()
                    .is_some_and(|f| f.is_finite() && f.fract() == 0.0)
        }),
        FieldType::Number => value.is_number(),
        FieldType::Boolean => value.is_boolean(),
        FieldType::Null => value.is_null(),
        FieldType::Variant => false,
    }
}

fn validate(
    spec: &FormSpec,
    value: &Value,
    path: &str,
    depth: usize,
    budget: &mut Budget,
    errors: &mut Errors,
    coerce: bool,
) -> Built<Value> {
    budget.check(depth)?;
    if spec.field_type == FieldType::Variant {
        if let Some((index, inner)) = selected(value) {
            let Some(branch) = usize::try_from(index)
                .ok()
                .and_then(|i| spec.variants.get(i))
            else {
                errors.set(path.to_owned(), "Choose a matching variant");
                return Ok(Value::Null);
            };
            let normalized = validate(branch, inner, path, depth + 1, budget, errors, coerce)?;
            if !errors.is_empty() {
                return Ok(Value::Null);
            }
            return validate(spec, &normalized, path, depth + 1, budget, errors, false);
        }
        let mut matches = Vec::new();
        for branch in &spec.variants {
            let mut branch_errors = Errors::default();
            let result = validate(
                branch,
                value,
                path,
                depth + 1,
                budget,
                &mut branch_errors,
                coerce,
            )?;
            if branch_errors.is_empty() {
                matches.push(result);
            }
        }
        if matches.is_empty() || (spec.exclusive && matches.len() != 1) {
            errors.set(path.to_owned(), "Choose a matching variant");
            return Ok(Value::Null);
        }
        return Ok(matches.swap_remove(0));
    }
    let mut value = value.clone();
    if coerce
        && spec.field_type != FieldType::String
        && let Some(parsed) = value
            .as_str()
            .and_then(|s| serde_json::from_str::<Value>(s).ok())
    {
        value = parsed;
    }
    if !type_matches(spec.field_type, &value) {
        errors.set(
            path.to_owned(),
            &format!("Expected {}", spec.field_type.dart_name()),
        );
        return Ok(Value::Null);
    }
    match value {
        Value::Object(map) => {
            let mut normalized = Map::new();
            for key in &spec.required {
                let blank = coerce && map.get(key).and_then(Value::as_str) == Some("");
                if !map.contains_key(key) || blank {
                    errors.set(format!("{path}.{key}"), "Required");
                }
            }
            for (key, entry) in &map {
                let field_path = format!("{path}.{key}");
                if errors.get(&field_path) == Some("Required") {
                    continue;
                }
                match spec.property(key) {
                    None if !spec.additional_properties => {
                        errors.set(field_path, "Unknown property");
                    }
                    None => {
                        normalized.insert(key.clone(), json_copy(entry, depth + 1, budget)?);
                    }
                    Some(field) => {
                        let checked =
                            validate(field, entry, &field_path, depth + 1, budget, errors, coerce)?;
                        normalized.insert(key.clone(), checked);
                    }
                }
            }
            let normalized = Value::Object(normalized);
            check_enum(spec, &normalized, path, depth, budget, errors)?;
            Ok(normalized)
        }
        Value::Array(list) => {
            let Some(items) = &spec.items else {
                return Err(Fallback::new("Malformed schema metadata"));
            };
            let mut normalized = Vec::with_capacity(list.len());
            for (index, item) in list.iter().enumerate() {
                normalized.push(validate(
                    items,
                    item,
                    &format!("{path}[{index}]"),
                    depth + 1,
                    budget,
                    errors,
                    coerce,
                )?);
            }
            let normalized = Value::Array(normalized);
            check_enum(spec, &normalized, path, depth, budget, errors)?;
            Ok(normalized)
        }
        other => {
            check_enum(spec, &other, path, depth, budget, errors)?;
            Ok(other)
        }
    }
}

/// Which variant already accepts `value`, with no coercion.
pub fn matching_variant(spec: &FormSpec, value: &Value) -> Option<usize> {
    let mut budget = Budget::new();
    for (index, branch) in spec.variants.iter().enumerate() {
        let mut errors = Errors::default();
        match validate(branch, value, "$", 0, &mut budget, &mut errors, false) {
            Ok(_) if errors.is_empty() => return Some(index),
            Ok(_) => {}
            Err(_) => return None,
        }
    }
    None
}

/// Checks `input` (a value, or JSON text) and returns the normalized arguments.
/// `coerce` reads form text such as `"0"` or `"false"` as JSON where the type needs it.
pub fn arguments(
    spec: &FormSpec,
    input: &Value,
    coerce: bool,
) -> Result<Map<String, Value>, ArgumentsError> {
    let mut budget = Budget::new();
    let mut errors = Errors::default();
    let parsed;
    let mut value = input;
    if let Value::String(text) = input {
        if text.encode_utf16().count() > MAX_INPUT_UNITS {
            return Err(ArgumentsError::Unportable(
                "Large arguments require raw JSON mode".into(),
            ));
        }
        match serde_json::from_str::<Value>(text) {
            Ok(decoded) => {
                parsed = decoded;
                value = &parsed;
            }
            Err(_) => {
                errors.set("$".into(), "Invalid JSON");
                return Err(ArgumentsError::Fields(errors));
            }
        }
    }
    let normalized = validate(spec, value, "$", 0, &mut budget, &mut errors, coerce)
        .map_err(|f| ArgumentsError::Unportable(f.0))?;
    if !errors.is_empty() {
        return Err(ArgumentsError::Fields(errors));
    }
    match normalized {
        Value::Object(map) => Ok(map),
        _ => Err(ArgumentsError::Message(
            "Tool arguments must be a JSON object.",
        )),
    }
}

/// The answer to "are these arguments valid", for the webview.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(
    tag = "outcome",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export, export_to = "mcp.ts", rename = "McpArgumentsReply")]
pub enum ArgumentsReply {
    Valid {
        #[ts(type = "Record<string, unknown>")]
        arguments: Map<String, Value>,
    },
    Invalid {
        message: String,
        /// Field messages by path. Empty when the whole input is wrong.
        #[ts(type = "Record<string, string>")]
        fields: Map<String, Value>,
    },
}

/// Checks `input` for a tool's input schema. A schema outside the subset is an
/// error: only raw JSON can edit it.
pub fn check_arguments(
    schema: &Value,
    input: &Value,
    coerce: bool,
) -> Result<ArgumentsReply, McpError> {
    let spec = build(schema)
        .map_err(|reason| McpError::new(Kind::Validation, Some(Code::SchemaUnportable), reason))?;
    match arguments(&spec, input, coerce) {
        Ok(arguments) => Ok(ArgumentsReply::Valid { arguments }),
        Err(ArgumentsError::Fields(errors)) => Ok(ArgumentsReply::Invalid {
            message: "Fix the invalid tool arguments.".into(),
            fields: errors.into_map(),
        }),
        Err(ArgumentsError::Message(message)) => Ok(ArgumentsReply::Invalid {
            message: message.into(),
            fields: Map::new(),
        }),
        Err(unportable @ ArgumentsError::Unportable(_)) => Err(unportable.into_mcp()),
    }
}

/// The form value for saved arguments.
pub fn restore_for(schema: &Value, value: &Value) -> Result<Value, McpError> {
    let spec = build(schema)
        .map_err(|reason| McpError::new(Kind::Validation, Some(Code::SchemaUnportable), reason))?;
    Ok(restore(&spec, value))
}

/// The starting form value for a field.
pub fn initial(spec: &FormSpec) -> Value {
    if spec.has_default {
        return restore(spec, &spec.default_value);
    }
    match spec.field_type {
        FieldType::Object => Value::Object(
            spec.properties
                .iter()
                .filter(|p| spec.requires(&p.name) || p.spec.has_default)
                .map(|p| (p.name.clone(), initial(&p.spec)))
                .collect(),
        ),
        FieldType::Array => json!([]),
        FieldType::Boolean => json!(false),
        FieldType::Null => Value::Null,
        FieldType::Variant => json!({"$variant": 0, "value": initial(&spec.variants[0])}),
        _ => json!(""),
    }
}

/// Fits saved arguments into a form value, marking the matching variant.
pub fn restore(spec: &FormSpec, value: &Value) -> Value {
    match (spec.field_type, value) {
        (FieldType::Variant, _) => {
            let index = matching_variant(spec, value).unwrap_or(0);
            json!({"$variant": index, "value": restore(&spec.variants[index], value)})
        }
        (FieldType::Object, Value::Object(map)) => Value::Object(
            map.iter()
                .map(|(key, entry)| {
                    let restored = match spec.property(key) {
                        Some(field) => restore(field, entry),
                        None => entry.clone(),
                    };
                    (key.clone(), restored)
                })
                .collect(),
        ),
        (FieldType::Array, Value::Array(list)) => match &spec.items {
            Some(items) => Value::Array(list.iter().map(|item| restore(items, item)).collect()),
            None => value.clone(),
        },
        _ => value.clone(),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpOutputStatus")]
pub enum OutputStatus {
    NoSchema,
    Valid,
    Missing,
    Invalid,
    Unchecked,
    Intermediate,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpOutputDiagnostics")]
pub struct OutputDiagnostics {
    pub status: OutputStatus,
    pub message: String,
    /// Field messages by path, in the order they were reported.
    pub fields: Vec<OutputField>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpOutputField")]
pub struct OutputField {
    pub path: String,
    pub message: String,
}

fn diagnostics(status: OutputStatus, message: impl Into<String>) -> OutputDiagnostics {
    OutputDiagnostics {
        status,
        message: message.into(),
        fields: Vec::new(),
    }
}

/// Checks a tool's `structuredContent` against its output schema. Advisory only:
/// the call result is never changed.
pub fn diagnose_output(
    schema: Option<&Value>,
    structured: &Value,
    present: bool,
    complete: bool,
) -> OutputDiagnostics {
    let Some(schema) = schema else {
        return diagnostics(OutputStatus::NoSchema, "No output schema declared.");
    };
    if !complete {
        return diagnostics(
            OutputStatus::Intermediate,
            "Output schema not checked for an intermediate result.",
        );
    }
    if !present {
        return diagnostics(
            OutputStatus::Missing,
            "Output schema diagnostic: structuredContent is missing.",
        );
    }
    if !structured.is_object() {
        return diagnostics(
            OutputStatus::Invalid,
            "Output schema diagnostic: structuredContent must be a JSON object.",
        );
    }
    let spec = match build(schema) {
        Ok(spec) => spec,
        Err(reason) => {
            return diagnostics(
                OutputStatus::Unchecked,
                format!("Output schema not checked: {reason}."),
            );
        }
    };
    match arguments(&spec, structured, false) {
        Ok(_) => diagnostics(
            OutputStatus::Valid,
            "Output schema: valid within the supported subset.",
        ),
        Err(ArgumentsError::Fields(errors)) => OutputDiagnostics {
            fields: errors
                .0
                .into_iter()
                .map(|(path, message)| OutputField { path, message })
                .collect(),
            ..diagnostics(
                OutputStatus::Invalid,
                "Output schema diagnostic: structuredContent does not match.",
            )
        },
        Err(other) => diagnostics(
            OutputStatus::Unchecked,
            format!("Output schema not checked: {}", other.into_mcp().message),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec(schema: &Value) -> FormSpec {
        build(schema).expect("form")
    }

    #[test]
    fn local_definitions_resolve_escaped_pointer_tokens() {
        let built = spec(&json!({
            "$defs": {"a/b~c": {"type": "integer"}},
            "type": "object",
            "properties": {"value": {"$ref": "#/$defs/a~1b~0c"}},
        }));
        assert_eq!(
            built.property("value").unwrap().field_type,
            FieldType::Integer
        );
    }

    #[test]
    fn external_recursive_missing_and_anchor_references_fall_back() {
        for reference in [
            "https://invalid.test/schema",
            "#",
            "#/$defs/missing",
            "#anchor",
        ] {
            assert!(build(&json!({"$ref": reference})).is_err(), "{reference}");
        }
    }

    #[test]
    fn unsupported_keywords_are_named() {
        for key in ["minimum", "pattern", "allOf", "unevaluatedProperties"] {
            let reason = build(&json!({"type": "object", key: 1})).unwrap_err();
            assert!(reason.contains(key), "{reason}");
        }
        assert!(build(&json!({"type": ["object", "null"]})).is_err());
    }

    #[test]
    fn deep_and_wide_schemas_hit_the_bounds() {
        let mut deep = json!({"type": "string"});
        for _ in 0..200 {
            deep = json!({"type": "object", "properties": {"child": deep}});
        }
        assert!(build(&deep).unwrap_err().contains("32"));
        let wide: Map<String, Value> = (0..11_000)
            .map(|i| (format!("f{i}"), json!({"type": "string"})))
            .collect();
        assert!(build(&json!({"type": "object", "properties": wide})).is_err());
    }

    #[test]
    fn variant_values_travel_in_a_wrapper() {
        let built = spec(&json!({
            "type": "object",
            "oneOf": [
                {"type": "object", "required": ["a"], "properties": {"a": {"type": "integer"}}},
                {"type": "object", "required": ["b"], "properties": {"b": {"type": "string"}}},
            ],
        }));
        let picked = json!({"$variant": 0, "value": {"a": "2"}});
        assert_eq!(
            arguments(&built, &picked, true).unwrap(),
            json!({"a": 2}).as_object().unwrap().clone()
        );
        assert!(arguments(&built, &json!({"a": 2, "b": "both"}), false).is_err());
        assert!(arguments(&built, &json!({"$variant": 10, "value": {}}), false).is_err());
        assert_eq!(
            restore(&built, &json!({"b": "x"})),
            json!({"$variant": 1, "value": {"b": "x"}})
        );
    }

    #[test]
    fn large_and_invalid_text_fail_explicitly() {
        let built = spec(&json!({"type": "object"}));
        assert!(matches!(
            arguments(&built, &json!("{"), false),
            Err(ArgumentsError::Fields(_))
        ));
        assert!(matches!(
            arguments(&built, &json!("x".repeat(256 * 1024 + 1)), false),
            Err(ArgumentsError::Unportable(_))
        ));
    }

    #[test]
    fn output_diagnostics_separate_missing_from_null() {
        let schema = json!({
            "type": "object", "required": ["n"], "additionalProperties": false,
            "properties": {"n": {"type": "integer"}},
        });
        let run =
            |value: Value, present| diagnose_output(Some(&schema), &value, present, true).status;
        assert_eq!(run(json!({"n": 3}), true), OutputStatus::Valid);
        assert_eq!(run(json!({"n": "3"}), true), OutputStatus::Invalid);
        assert_eq!(run(Value::Null, false), OutputStatus::Missing);
        assert_eq!(run(Value::Null, true), OutputStatus::Invalid);
        assert_eq!(run(json!("{\"n\":3}"), true), OutputStatus::Invalid);
    }
}
