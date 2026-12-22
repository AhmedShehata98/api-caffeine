//! Bounded RFC 6570 expansion for text, string lists and string-keyed objects.
//! Ports `mcp_uri_template.dart`. Lengths are counted the way Dart does: a limit on
//! `String.length` counts UTF-16 units, and a prefix modifier counts code points.
//! Fixtures: `migration/fixtures/mcp_8f.json` (`templates`, `inputs`, `expansions`).

use std::collections::HashSet;
use std::sync::LazyLock;

use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value as Json;
use ts_rs::TS;

const OPERATORS: &str = "+#./;?&";
const RESERVED: &str = ":/?#[]@!$&'()*+,;=";
const MAX_SOURCE: usize = 16384;
const MAX_INPUT: usize = 4096;
const MAX_ITEMS: usize = 128;
const MAX_OUTPUT: usize = 65536;

static NAME: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?:[a-zA-Z0-9_]|%[0-9a-fA-F]{2})(?:\.?(?:[a-zA-Z0-9_]|%[0-9a-fA-F]{2}))*$")
        .expect("valid pattern")
});
static PREFIX: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[1-9][0-9]{0,3}$").expect("valid pattern"));

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpTemplateInputKind")]
pub enum InputKind {
    Text,
    List,
    Object,
}

/// Unsubmitted input for one template variable.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpTemplateInput")]
pub struct TemplateInput {
    pub name: String,
    pub text: String,
    pub kind: InputKind,
}

/// A checked input value.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Value {
    Text(String),
    List(Vec<String>),
    Object(Vec<(String, String)>),
}

#[derive(Debug)]
struct Variable {
    name: String,
    prefix: Option<usize>,
    explode: bool,
}

#[derive(Debug)]
enum Part {
    Literal(String),
    Expression {
        operator: Option<char>,
        variables: Vec<Variable>,
    },
}

#[derive(Debug)]
pub struct UriTemplate {
    pub source: String,
    parts: Vec<Part>,
    pub variables: Vec<String>,
}

fn units(text: &str) -> usize {
    text.encode_utf16().count()
}

fn is_hex_pair(a: Option<&u8>, b: Option<&u8>) -> bool {
    matches!((a, b), (Some(a), Some(b)) if a.is_ascii_hexdigit() && b.is_ascii_hexdigit())
}

fn invalid_template() -> String {
    "This URI template is invalid or exceeds the 128-expression/64-variable limit. Enter a resolved URI instead."
        .to_owned()
}

fn bad_literal(literal: &str) -> bool {
    literal.contains('}')
        || literal
            .chars()
            .any(|c| c <= ' ' || ('\u{7f}'..='\u{9f}').contains(&c) || "\"<>\\^`|".contains(c))
}

/// Percent escapes in a literal must be complete.
fn escapes_ok(literal: &str) -> bool {
    let bytes = literal.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            if !is_hex_pair(bytes.get(i + 1), bytes.get(i + 2)) {
                return false;
            }
            i += 2;
        }
        i += 1;
    }
    true
}

fn parse_variable(spec: &str) -> Option<Variable> {
    let mut spec = spec;
    let mut prefix = None;
    let mut explode = false;
    if let Some(stripped) = spec.strip_suffix('*') {
        explode = true;
        spec = stripped;
    } else if spec.contains(':') {
        let pair: Vec<&str> = spec.split(':').collect();
        if pair.len() != 2 || !PREFIX.is_match(pair[1]) {
            return None;
        }
        prefix = Some(pair[1].parse().ok()?);
        spec = pair[0];
    }
    NAME.is_match(spec).then(|| Variable {
        name: spec.to_owned(),
        prefix,
        explode,
    })
}

pub fn parse(source: &str) -> Result<UriTemplate, String> {
    if units(source) > MAX_SOURCE || source.len() > MAX_SOURCE {
        return Err(
            "This URI template exceeds the 16 KiB limit. Enter a resolved URI instead.".to_owned(),
        );
    }
    let mut parts = Vec::new();
    let mut names: Vec<String> = Vec::new();
    let mut seen = HashSet::new();
    let mut expressions = 0;
    let mut index = 0;
    while index < source.len() {
        let rest = &source[index..];
        if rest.starts_with('}') {
            return Err(invalid_template());
        }
        if !rest.starts_with('{') {
            let literal = &rest[..rest.find('{').unwrap_or(rest.len())];
            if bad_literal(literal) || !escapes_ok(literal) {
                return Err(invalid_template());
            }
            parts.push(Part::Literal(literal.to_owned()));
            index += literal.len();
            continue;
        }
        let Some(end) = source[index + 1..].find('}').map(|at| at + index + 1) else {
            return Err(invalid_template());
        };
        expressions += 1;
        if expressions > 128 {
            return Err(invalid_template());
        }
        let mut expression = &source[index + 1..end];
        if expression.is_empty() {
            return Err(invalid_template());
        }
        let operator = expression.chars().next().filter(|c| OPERATORS.contains(*c));
        if operator.is_some() {
            expression = &expression[1..];
        }
        let mut variables = Vec::new();
        for spec in expression.split(',') {
            let variable = parse_variable(spec).ok_or_else(invalid_template)?;
            if seen.insert(variable.name.clone()) {
                names.push(variable.name.clone());
            }
            if names.len() > 64 {
                return Err(invalid_template());
            }
            variables.push(variable);
        }
        parts.push(Part::Expression {
            operator,
            variables,
        });
        index = end + 1;
    }
    Ok(UriTemplate {
        source: source.to_owned(),
        parts,
        variables: names,
    })
}

fn too_big() -> String {
    "Template values must be at most 4 KiB each.".to_owned()
}

fn value_problem(value: &Json) -> Option<String> {
    let strings: Vec<&str> = match value {
        Json::String(text) => vec![text],
        Json::Array(items) => {
            if items.len() > MAX_ITEMS {
                return Some("Template lists must contain at most 128 items.".to_owned());
            }
            if items.iter().any(|item| !item.is_string()) {
                return Some("Template lists must contain only strings.".to_owned());
            }
            items.iter().filter_map(Json::as_str).collect()
        }
        Json::Object(entries) => {
            if entries.len() > MAX_ITEMS {
                return Some("Template objects must contain at most 128 entries.".to_owned());
            }
            if entries.values().any(|item| !item.is_string()) {
                return Some(
                    "Template objects must contain string keys and string values.".to_owned(),
                );
            }
            entries
                .iter()
                .flat_map(|(key, item)| [key.as_str(), item.as_str().unwrap_or("")])
                .collect()
        }
        _ => {
            return Some("Use text, a list of strings or an object with string values; nested and non-string values are unsupported.".to_owned());
        }
    };
    let mut bytes = 0;
    for text in strings {
        if units(text) > MAX_INPUT {
            return Some(too_big());
        }
        bytes += text.len();
        if bytes > MAX_INPUT {
            return Some(too_big());
        }
    }
    None
}

fn shape_message(kind: InputKind) -> String {
    match kind {
        InputKind::List => "Enter a JSON list of strings.".to_owned(),
        _ => "Enter a JSON object with string values.".to_owned(),
    }
}

/// Checks one input the way the form shows it.
pub fn parse_input(text: &str, kind: InputKind) -> Result<Value, String> {
    if units(text) > MAX_INPUT || text.len() > MAX_INPUT {
        return Err("Template inputs must be at most 4 KiB each.".to_owned());
    }
    if kind == InputKind::Text {
        return Ok(Value::Text(text.to_owned()));
    }
    let value: Json = serde_json::from_str(text).map_err(|_| shape_message(kind))?;
    let problem = value_problem(&value);
    if problem.is_none() {
        match (&value, kind) {
            (Json::Array(items), InputKind::List) => {
                return Ok(Value::List(
                    items
                        .iter()
                        .filter_map(Json::as_str)
                        .map(str::to_owned)
                        .collect(),
                ));
            }
            (Json::Object(entries), InputKind::Object) => {
                return Ok(Value::Object(
                    entries
                        .iter()
                        .map(|(key, item)| (key.clone(), item.as_str().unwrap_or("").to_owned()))
                        .collect(),
                ));
            }
            _ => {}
        }
    }
    Err(problem.unwrap_or_else(|| shape_message(kind)))
}

fn encode(value: &str, reserved: bool, literal: bool) -> String {
    let chars: Vec<char> = value.chars().collect();
    let mut result = String::new();
    let mut index = 0;
    while index < chars.len() {
        let c = chars[index];
        let keep_reserved = (reserved || literal) && RESERVED.contains(c);
        if c == '%'
            && (reserved || literal)
            && index + 2 < chars.len()
            && chars[index + 1].is_ascii_hexdigit()
            && chars[index + 2].is_ascii_hexdigit()
        {
            result.extend(&chars[index..index + 3]);
            index += 3;
            continue;
        }
        if c.is_ascii_alphanumeric() || "-._~".contains(c) || keep_reserved {
            result.push(c);
        } else {
            let mut buf = [0u8; 4];
            for byte in c.encode_utf8(&mut buf).bytes() {
                result.push_str(&format!("%{byte:02X}"));
            }
        }
        index += 1;
    }
    result
}

fn segments(variable: &Variable, value: &Value, operator: Option<char>) -> Vec<String> {
    let named = matches!(operator, Some(';' | '?' | '&'));
    let query = matches!(operator, Some('?' | '&'));
    let reserved = matches!(operator, Some('+' | '#'));
    let enc = |text: &str| encode(text, reserved, false);
    let pair = |key: &str, text: &str| {
        if text.is_empty() && !query {
            key.to_owned()
        } else {
            format!("{key}={text}")
        }
    };
    let composite = |text: String| {
        if named {
            format!("{}={text}", variable.name)
        } else {
            text
        }
    };
    match value {
        Value::Text(text) => {
            let limited: String = match variable.prefix {
                None => text.clone(),
                Some(count) => text.chars().take(count).collect(),
            };
            let encoded = enc(&limited);
            vec![if named {
                pair(&variable.name, &encoded)
            } else {
                encoded
            }]
        }
        Value::List(items) if items.is_empty() => Vec::new(),
        Value::List(items) if variable.explode => items
            .iter()
            .map(|item| {
                let encoded = enc(item);
                if named {
                    pair(&variable.name, &encoded)
                } else {
                    encoded
                }
            })
            .collect(),
        Value::List(items) => vec![composite(
            items
                .iter()
                .map(|item| enc(item))
                .collect::<Vec<_>>()
                .join(","),
        )],
        Value::Object(entries) if entries.is_empty() => Vec::new(),
        Value::Object(entries) if variable.explode => entries
            .iter()
            .map(|(key, item)| pair(&enc(key), &enc(item)))
            .collect(),
        Value::Object(entries) => vec![composite(
            entries
                .iter()
                .flat_map(|(key, item)| [enc(key), enc(item)])
                .collect::<Vec<_>>()
                .join(","),
        )],
    }
}

fn too_long() -> String {
    "The expanded resource URI exceeds the 64 KiB limit.".to_owned()
}

impl UriTemplate {
    /// The values are in the order the form holds them.
    pub fn expand(&self, values: &[(String, Value)]) -> Result<String, String> {
        if values.iter().any(|(key, _)| !self.variables.contains(key)) {
            return Err("Provide values only for this template\u{2019}s variables.".to_owned());
        }
        let mut output = String::new();
        for part in &self.parts {
            match part {
                Part::Literal(text) => output.push_str(&encode(text, false, true)),
                Part::Expression {
                    operator,
                    variables,
                } => {
                    let mut collected: Vec<String> = Vec::new();
                    let mut length = 0;
                    for variable in variables {
                        let Some((_, value)) = values.iter().find(|(key, _)| *key == variable.name)
                        else {
                            continue;
                        };
                        let empty_collection = match value {
                            Value::List(items) => items.is_empty(),
                            Value::Object(entries) => entries.is_empty(),
                            Value::Text(_) => false,
                        };
                        if !matches!(value, Value::Text(_))
                            && variable.prefix.is_some()
                            && !empty_collection
                        {
                            return Err(format!(
                                "{}: Prefix modifiers apply only to text values.",
                                variable.name
                            ));
                        }
                        for segment in segments(variable, value, *operator) {
                            length += segment.len() + 1;
                            if output.len() + length > MAX_OUTPUT {
                                return Err(too_long());
                            }
                            collected.push(segment);
                        }
                    }
                    if !collected.is_empty() {
                        let prefix = match operator {
                            Some('+') | None => String::new(),
                            Some(op) => op.to_string(),
                        };
                        let separator = match operator {
                            Some('?' | '&') => '&',
                            Some(op @ ('.' | '/' | ';')) => *op,
                            _ => ',',
                        };
                        output.push_str(&prefix);
                        output.push_str(&collected.join(&separator.to_string()));
                    }
                }
            }
            if output.len() > MAX_OUTPUT {
                return Err(too_long());
            }
        }
        Ok(output)
    }

    pub fn expand_inputs(&self, inputs: &[TemplateInput]) -> Result<String, String> {
        let mut values = Vec::with_capacity(inputs.len());
        for input in inputs {
            let parsed = parse_input(&input.text, input.kind)
                .map_err(|message| format!("{}: {message}", input.name))?;
            values.push((input.name.clone(), parsed));
        }
        self.expand(&values)
    }
}

/// What the template form shows for the current source and inputs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpTemplateState")]
pub struct TemplateState {
    pub variables: Vec<String>,
    /// Set when the source is not a usable template.
    pub parse_error: Option<String>,
    pub uri: Option<String>,
    pub expand_error: Option<String>,
    /// One entry per input, in order.
    pub input_errors: Vec<Option<String>>,
}

pub fn state(source: &str, inputs: &[TemplateInput]) -> TemplateState {
    let template = match parse(source) {
        Ok(template) => template,
        Err(message) => {
            return TemplateState {
                variables: Vec::new(),
                parse_error: Some(message),
                uri: None,
                expand_error: None,
                input_errors: vec![None; inputs.len()],
            };
        }
    };
    let (uri, expand_error) = match template.expand_inputs(inputs) {
        Ok(uri) => (Some(uri), None),
        Err(message) => (None, Some(message)),
    };
    TemplateState {
        input_errors: inputs
            .iter()
            .map(|input| parse_input(&input.text, input.kind).err())
            .collect(),
        variables: template.variables,
        parse_error: None,
        uri,
        expand_error,
    }
}
