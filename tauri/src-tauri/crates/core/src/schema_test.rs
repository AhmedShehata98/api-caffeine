//! Checks a response against a JSON Schema (a small subset), with bounded work.
//! Port of `response_schema_validator.dart` and `response_json_location.dart`;
//! fixtures: `migration/fixtures/schema_tests.json`.
//!
//! Supported keywords: `$schema`, `$defs`, `$ref` (into `$defs` only), `type`, `properties`,
//! `required`, `items`, `additionalProperties`. Anything else makes the schema invalid.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::json_format::{Json, parse_json};

pub const MAX_SCHEMA_BYTES: usize = 64 * 1024;
pub const MAX_BODY_BYTES: usize = 1024 * 1024;
const MAX_DEPTH: usize = 64;
const MAX_STEPS: usize = 100_000;
const MAX_ISSUES: usize = 50;
const MAX_PATH_UNITS: usize = 64 * 1024;
const DRAFT: &str = "https://json-schema.org/draft/2020-12/schema";
const TYPES: [&str; 7] = [
    "null", "boolean", "object", "array", "number", "integer", "string",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "schema_test.ts")]
pub enum SchemaTestStatus {
    Passed,
    Failed,
    Skipped,
    InvalidSchema,
    InvalidResponse,
    Incomplete,
}

/// An object key or an array index.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(untagged)]
#[ts(export, export_to = "schema_test.ts")]
pub enum PathSegment {
    Index(usize),
    Key(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "schema_test.ts")]
pub struct SchemaIssue {
    pub path: Vec<PathSegment>,
    /// The nearest place in the body that exists (the parent of a missing property).
    pub anchor: Vec<PathSegment>,
    pub condition: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "schema_test.ts")]
pub struct SchemaTestResult {
    pub status: SchemaTestStatus,
    pub issues: Vec<SchemaIssue>,
    /// The issue list is cut short, or the check stopped at a limit.
    pub incomplete: bool,
}

fn result(status: SchemaTestStatus) -> SchemaTestResult {
    SchemaTestResult {
        status,
        issues: Vec::new(),
        incomplete: false,
    }
}

#[derive(Debug)]
enum Stop {
    InvalidSchema,
    Limit,
}

type Units = Vec<u16>;

#[derive(Debug, Clone)]
enum Seg {
    Key(Units),
    Index(usize),
}

impl Seg {
    /// `segment.toString().length` in Dart.
    fn units(&self) -> usize {
        match self {
            Seg::Key(k) => k.len(),
            Seg::Index(i) => i.to_string().len(),
        }
    }

    fn public(&self) -> PathSegment {
        match self {
            Seg::Key(k) => PathSegment::Key(String::from_utf16_lossy(k)),
            Seg::Index(i) => PathSegment::Index(*i),
        }
    }
}

fn is_key(units: &[u16], text: &str) -> bool {
    units.iter().copied().eq(text.encode_utf16())
}

fn member<'a>(members: &'a [(Units, Json)], key: &str) -> Option<&'a Json> {
    members.iter().find(|(k, _)| is_key(k, key)).map(|(_, v)| v)
}

/// Nesting is checked on the text first, so the recursive parser stays shallow.
fn within_depth(source: &str) -> bool {
    let (mut depth, mut quoted, mut escaped) = (0i64, false, false);
    for c in source.bytes() {
        if quoted {
            if escaped {
                escaped = false;
            } else if c == b'\\' {
                escaped = true;
            } else if c == b'"' {
                quoted = false;
            }
        } else if c == b'"' {
            quoted = true;
        } else if c == b'[' || c == b'{' {
            depth += 1;
            if depth > MAX_DEPTH as i64 {
                return false;
            }
        } else if c == b']' || c == b'}' {
            depth -= 1;
        }
    }
    true
}

/// Follows `#/$defs/...` the way the Dart code does: only `$defs`, `properties`, `items` and
/// `additionalProperties` may be walked.
fn resolve<'a>(root: &'a Json, pointer: &str) -> Result<&'a Json, Stop> {
    let rest = pointer
        .strip_prefix("#/$defs/")
        .ok_or(Stop::InvalidSchema)?;
    let mut segments = vec!["$defs".to_string()];
    for raw in rest.split('/') {
        let bytes = raw.as_bytes();
        for (i, b) in bytes.iter().enumerate() {
            if *b == b'~' && !matches!(bytes.get(i + 1), Some(b'0' | b'1')) {
                return Err(Stop::InvalidSchema);
            }
        }
        segments.push(raw.replace("~1", "/").replace("~0", "~"));
    }
    let mut node = root;
    let mut i = 0;
    while i < segments.len() {
        let key = &segments[i];
        let Json::Object(members) = node else {
            return Err(Stop::InvalidSchema);
        };
        let child = member(members, key).ok_or(Stop::InvalidSchema)?;
        if !matches!(
            key.as_str(),
            "$defs" | "properties" | "items" | "additionalProperties"
        ) {
            return Err(Stop::InvalidSchema);
        }
        node = child;
        if key == "$defs" || key == "properties" {
            i += 1;
            let name = segments.get(i).ok_or(Stop::InvalidSchema)?;
            let Json::Object(members) = node else {
                return Err(Stop::InvalidSchema);
            };
            node = member(members, name).ok_or(Stop::InvalidSchema)?;
        }
        i += 1;
    }
    match node {
        Json::Bool(_) | Json::Object(_) => Ok(node),
        _ => Err(Stop::InvalidSchema),
    }
}

struct Evaluation<'a> {
    root: &'a Json,
    issues: Vec<SchemaIssue>,
    steps: usize,
    path_units: usize,
    mismatch: bool,
    truncated: bool,
}

impl<'a> Evaluation<'a> {
    fn new(root: &'a Json) -> Self {
        Self {
            root,
            issues: Vec::new(),
            steps: 0,
            path_units: 0,
            mismatch: false,
            truncated: false,
        }
    }

    fn tick(&mut self, depth: usize) -> Result<(), Stop> {
        self.steps += 1;
        if self.steps > MAX_STEPS || depth > MAX_DEPTH {
            return Err(Stop::Limit);
        }
        Ok(())
    }

    /// Rejects a schema that uses anything outside the subset, before any value is checked.
    fn preflight(
        &mut self,
        schema: &'a Json,
        stack: &mut HashSet<usize>,
        depth: usize,
        is_root: bool,
    ) -> Result<(), Stop> {
        self.tick(depth)?;
        let members = match schema {
            Json::Bool(_) => return Ok(()),
            Json::Object(members) => members,
            _ => return Err(Stop::InvalidSchema),
        };
        let identity = std::ptr::from_ref(schema) as usize;
        if !stack.insert(identity) {
            return Err(Stop::InvalidSchema);
        }
        const ALLOWED: [&str; 8] = [
            "$schema",
            "$defs",
            "$ref",
            "type",
            "properties",
            "required",
            "items",
            "additionalProperties",
        ];
        for (key, _) in members {
            let allowed = ALLOWED.iter().any(|a| is_key(key, a));
            if !allowed || (is_key(key, "$schema") && !is_root) {
                return Err(Stop::InvalidSchema);
            }
        }
        if let Some(value) = member(members, "$schema")
            && !matches!(value, Json::Str(s) if is_key(s, DRAFT))
        {
            return Err(Stop::InvalidSchema);
        }
        if let Some(value) = member(members, "type") {
            let list: Vec<&Json> = match value {
                Json::Array(items) => items.iter().collect(),
                other => vec![other],
            };
            let mut seen: Vec<&Units> = Vec::new();
            for item in &list {
                match item {
                    Json::Str(s) if TYPES.iter().any(|t| is_key(s, t)) => {
                        if seen.contains(&s) {
                            return Err(Stop::InvalidSchema);
                        }
                        seen.push(s);
                    }
                    _ => return Err(Stop::InvalidSchema),
                }
            }
            if list.is_empty() {
                return Err(Stop::InvalidSchema);
            }
        }
        if let Some(value) = member(members, "required") {
            let Json::Array(items) = value else {
                return Err(Stop::InvalidSchema);
            };
            let mut seen: Vec<&Units> = Vec::new();
            for item in items {
                let Json::Str(s) = item else {
                    return Err(Stop::InvalidSchema);
                };
                if seen.contains(&s) {
                    return Err(Stop::InvalidSchema);
                }
                seen.push(s);
            }
        }
        for key in ["properties", "$defs"] {
            if let Some(value) = member(members, key) {
                let Json::Object(children) = value else {
                    return Err(Stop::InvalidSchema);
                };
                for (_, child) in children {
                    self.preflight(child, stack, depth + 1, false)?;
                }
            }
        }
        for key in ["items", "additionalProperties"] {
            if let Some(child) = member(members, key) {
                self.preflight(child, stack, depth + 1, false)?;
            }
        }
        if let Some(reference) = member(members, "$ref") {
            let Json::Str(pointer) = reference else {
                return Err(Stop::InvalidSchema);
            };
            let target = resolve(self.root, &String::from_utf16_lossy(pointer))?;
            self.preflight(target, stack, depth + 1, false)?;
        }
        stack.remove(&identity);
        Ok(())
    }

    fn issue(&mut self, path: &[Seg], anchor: &[Seg], condition: &str) {
        self.mismatch = true;
        let units: usize = path.iter().chain(anchor).map(Seg::units).sum();
        if self.issues.len() >= MAX_ISSUES || self.path_units + units > MAX_PATH_UNITS {
            self.truncated = true;
            return;
        }
        self.path_units += units;
        self.issues.push(SchemaIssue {
            path: path.iter().map(Seg::public).collect(),
            anchor: anchor.iter().map(Seg::public).collect(),
            condition: condition.to_string(),
        });
    }

    fn evaluate(
        &mut self,
        schema: &'a Json,
        value: &Json,
        path: &[Seg],
        depth: usize,
    ) -> Result<(), Stop> {
        self.tick(depth)?;
        let members = match schema {
            Json::Bool(true) => return Ok(()),
            Json::Bool(false) => {
                self.issue(path, path, "Value is not allowed");
                return Ok(());
            }
            Json::Object(members) => members,
            _ => return Err(Stop::InvalidSchema),
        };
        if let Some(Json::Str(pointer)) = member(members, "$ref") {
            let target = resolve(self.root, &String::from_utf16_lossy(pointer))?;
            self.evaluate(target, value, path, depth + 1)?;
        }
        if let Some(declared) = member(members, "type") {
            let names: Vec<String> = match declared {
                Json::Array(items) => items
                    .iter()
                    .filter_map(|i| match i {
                        Json::Str(s) => Some(String::from_utf16_lossy(s)),
                        _ => None,
                    })
                    .collect(),
                Json::Str(s) => vec![String::from_utf16_lossy(s)],
                _ => Vec::new(),
            };
            if !names.iter().any(|t| type_matches(t, value)) {
                self.issue(path, path, &format!("Expected {}", names.join(" or ")));
            }
        }
        if let Json::Object(entries) = value {
            if let Some(Json::Array(required)) = member(members, "required") {
                for key in required {
                    let Json::Str(key) = key else { continue };
                    self.tick(depth)?;
                    if !entries.iter().any(|(k, _)| k == key) {
                        let mut at = path.to_vec();
                        at.push(Seg::Key(key.clone()));
                        self.issue(&at, path, "Required property is missing");
                    }
                }
            }
            let properties = match member(members, "properties") {
                Some(Json::Object(p)) => p.as_slice(),
                _ => &[],
            };
            // A schema can name thousands of properties; look them up by key.
            let index: Option<HashMap<&[u16], &Json>> = (properties.len() > 16)
                .then(|| properties.iter().map(|(k, v)| (k.as_slice(), v)).collect());
            let additional = member(members, "additionalProperties");
            for (key, child) in entries {
                self.tick(depth)?;
                let declared = match &index {
                    Some(map) => map.get(key.as_slice()).copied(),
                    None => properties.iter().find(|(k, _)| k == key).map(|(_, v)| v),
                };
                let schema_for = declared.or(additional);
                if let Some(schema_for) = schema_for {
                    let mut at = path.to_vec();
                    at.push(Seg::Key(key.clone()));
                    self.evaluate(schema_for, child, &at, depth + 1)?;
                }
            }
        }
        if let Json::Array(items) = value
            && let Some(item_schema) = member(members, "items")
        {
            for (i, child) in items.iter().enumerate() {
                let mut at = path.to_vec();
                at.push(Seg::Index(i));
                self.evaluate(item_schema, child, &at, depth + 1)?;
            }
        }
        Ok(())
    }
}

fn type_matches(name: &str, value: &Json) -> bool {
    match name {
        "null" => matches!(value, Json::Null),
        "boolean" => matches!(value, Json::Bool(_)),
        "object" => matches!(value, Json::Object(_)),
        "array" => matches!(value, Json::Array(_)),
        "number" => matches!(value, Json::Int(_) | Json::Double(_)),
        "integer" => match value {
            Json::Int(_) => true,
            Json::Double(d) => d.is_finite() && *d == d.trunc(),
            _ => false,
        },
        "string" => matches!(value, Json::Str(_)),
        _ => false,
    }
}

/// Checks `body` against `schema_source`. `body` is the text as received; `body_bytes` is its size.
pub fn validate(
    schema_source: &str,
    body: &str,
    body_bytes: usize,
    valid_utf8: bool,
    method: &str,
    status_code: u16,
) -> SchemaTestResult {
    if schema_source.len() > MAX_SCHEMA_BYTES || !within_depth(schema_source) {
        return result(SchemaTestStatus::Incomplete);
    }
    let Some(schema) = parse_json(schema_source) else {
        return result(SchemaTestStatus::InvalidSchema);
    };
    let mut check = Evaluation::new(&schema);
    match check.preflight(&schema, &mut HashSet::new(), 0, true) {
        Ok(()) => {}
        Err(Stop::InvalidSchema) => return result(SchemaTestStatus::InvalidSchema),
        Err(Stop::Limit) => return result(SchemaTestStatus::Incomplete),
    }
    if body_bytes == 0 && (method == "HEAD" || matches!(status_code, 204 | 205 | 304)) {
        return result(SchemaTestStatus::Skipped);
    }
    if body_bytes == 0 {
        return SchemaTestResult {
            status: SchemaTestStatus::Failed,
            issues: vec![SchemaIssue {
                path: Vec::new(),
                anchor: Vec::new(),
                condition: "Expected JSON body".into(),
            }],
            incomplete: false,
        };
    }
    if body_bytes > MAX_BODY_BYTES || !within_depth(body) {
        return result(SchemaTestStatus::Incomplete);
    }
    if !valid_utf8 {
        return result(SchemaTestStatus::InvalidResponse);
    }
    let Some(instance) = parse_json(body) else {
        return result(SchemaTestStatus::InvalidResponse);
    };
    match check.evaluate(&schema, &instance, &[], 0) {
        Ok(()) => {}
        Err(Stop::Limit) => {
            return SchemaTestResult {
                status: if check.mismatch {
                    SchemaTestStatus::Failed
                } else {
                    SchemaTestStatus::Incomplete
                },
                issues: check.issues,
                incomplete: true,
            };
        }
        // Preflight accepted every reference, so this cannot happen.
        Err(Stop::InvalidSchema) => return result(SchemaTestStatus::InvalidSchema),
    }
    SchemaTestResult {
        status: if check.mismatch {
            SchemaTestStatus::Failed
        } else {
            SchemaTestStatus::Passed
        },
        issues: check.issues,
        incomplete: check.truncated,
    }
}

/// Where the value at `target` begins in `source`, as a UTF-16 offset (what a text editor uses).
/// Reads leniently: only the structure is followed, so a slightly broken body still works.
/// `None` when the structure is cut off or nests deeper than 64.
pub fn json_location(source: &str, target: &[PathSegment]) -> Option<usize> {
    let units: Vec<u16> = source.encode_utf16().collect();
    let mut scanner = Scanner {
        source: &units,
        target,
        index: 0,
        location: None,
    };
    scanner.value(0, true)?;
    scanner.location
}

struct Scanner<'a> {
    source: &'a [u16],
    target: &'a [PathSegment],
    index: usize,
    location: Option<usize>,
}

impl Scanner<'_> {
    fn at(&self) -> Option<u16> {
        self.source.get(self.index).copied()
    }

    fn space(&mut self) {
        while matches!(self.at(), Some(0x20 | 0x09 | 0x0d | 0x0a)) {
            self.index += 1;
        }
    }

    fn string(&mut self) -> Option<Units> {
        let start = self.index;
        self.index += 1;
        let mut escaped = false;
        while let Some(code) = self.at() {
            self.index += 1;
            if escaped {
                escaped = false;
            } else if code == 0x5c {
                escaped = true;
            } else if code == 0x22 {
                let literal = String::from_utf16(&self.source[start..self.index]).ok()?;
                return match parse_json(&literal)? {
                    Json::Str(s) => Some(s),
                    _ => None,
                };
            }
        }
        None
    }

    fn key_matches(&self, depth: usize, key: &[u16]) -> bool {
        matches!(self.target.get(depth), Some(PathSegment::Key(k)) if k.encode_utf16().eq(key.iter().copied()))
    }

    fn index_matches(&self, depth: usize, child: usize) -> bool {
        matches!(self.target.get(depth), Some(PathSegment::Index(i)) if *i == child)
    }

    fn value(&mut self, depth: usize, matches: bool) -> Option<()> {
        self.space();
        if self.index >= self.source.len() || depth > MAX_DEPTH {
            return None;
        }
        if matches && depth == self.target.len() {
            self.location = Some(self.index);
        }
        match self.at()? {
            0x7b => {
                self.index += 1;
                self.space();
                while self.at().is_some_and(|c| c != 0x7d) {
                    self.space();
                    if self.at()? != 0x22 {
                        return None;
                    }
                    let key = self.string()?;
                    self.space();
                    if self.at()? != 0x3a {
                        return None;
                    }
                    self.index += 1;
                    let inner =
                        matches && depth < self.target.len() && self.key_matches(depth, &key);
                    self.value(depth + 1, inner)?;
                    self.space();
                    if self.at() == Some(0x2c) {
                        self.index += 1;
                    } else {
                        break;
                    }
                }
                if self.at()? != 0x7d {
                    return None;
                }
                self.index += 1;
            }
            0x5b => {
                self.index += 1;
                self.space();
                let mut child = 0;
                while self.at().is_some_and(|c| c != 0x5d) {
                    let inner =
                        matches && depth < self.target.len() && self.index_matches(depth, child);
                    self.value(depth + 1, inner)?;
                    child += 1;
                    self.space();
                    if self.at() == Some(0x2c) {
                        self.index += 1;
                    } else {
                        break;
                    }
                }
                if self.at()? != 0x5d {
                    return None;
                }
                self.index += 1;
            }
            0x22 => {
                self.string()?;
            }
            _ => {
                while self
                    .at()
                    .is_some_and(|c| !matches!(c, 0x2c | 0x5d | 0x7d | 0x20 | 0x09 | 0x0d | 0x0a))
                {
                    self.index += 1;
                }
            }
        }
        Some(())
    }
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;

    fn fixture() -> Value {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../../migration/fixtures/schema_tests.json");
        serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap()
    }

    fn segments(value: &Value) -> Vec<PathSegment> {
        value
            .as_array()
            .unwrap()
            .iter()
            .map(|s| match s {
                Value::String(k) => PathSegment::Key(k.clone()),
                other => PathSegment::Index(other.as_u64().unwrap() as usize),
            })
            .collect()
    }

    fn status(name: &str) -> SchemaTestStatus {
        serde_json::from_value(Value::String(name.into())).unwrap()
    }

    #[test]
    fn validate_matches_dart() {
        let fixture = fixture();
        let mut failures = Vec::new();
        for case in fixture["validate"].as_array().unwrap() {
            let got = validate(
                case["schema"].as_str().unwrap(),
                case["body"].as_str().unwrap(),
                case["bodyBytes"].as_u64().unwrap() as usize,
                case["validUtf8"].as_bool().unwrap(),
                case["method"].as_str().unwrap(),
                case["status"].as_u64().unwrap() as u16,
            );
            let want = &case["result"];
            let want_issues: Vec<SchemaIssue> = want["issues"]
                .as_array()
                .unwrap()
                .iter()
                .map(|i| SchemaIssue {
                    path: segments(&i["path"]),
                    anchor: segments(&i["anchor"]),
                    condition: i["condition"].as_str().unwrap().into(),
                })
                .collect();
            let ok = got.status == status(want["status"].as_str().unwrap())
                && got.incomplete == want["incomplete"].as_bool().unwrap()
                && got.issues == want_issues;
            if !ok {
                let schema = case["schema"].as_str().unwrap();
                let body = case["body"].as_str().unwrap();
                failures.push(format!(
                    "schema {:?} body {:?}: got {:?} incomplete {} issues {:?}, want {}",
                    &schema[..schema.len().min(80)],
                    &body[..body.len().min(60)],
                    got.status,
                    got.incomplete,
                    got.issues.iter().take(3).collect::<Vec<_>>(),
                    want
                ));
            }
        }
        assert!(
            failures.is_empty(),
            "{} cases differ:\n{}",
            failures.len(),
            failures.join("\n")
        );
    }

    #[test]
    fn location_matches_dart() {
        let fixture = fixture();
        let mut failures = Vec::new();
        for case in fixture["location"].as_array().unwrap() {
            let source = case["source"].as_str().unwrap();
            let target = segments(&case["target"]);
            let want = case["offset"].as_u64().map(|n| n as usize);
            let got = json_location(source, &target);
            if got != want {
                failures.push(format!(
                    "{:?} at {:?}: got {got:?}, want {want:?}",
                    &source[..source.len().min(60)],
                    target
                ));
            }
        }
        assert!(failures.is_empty(), "{}", failures.join("\n"));
    }
}
