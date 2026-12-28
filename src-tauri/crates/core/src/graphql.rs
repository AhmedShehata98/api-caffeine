//! GraphQL over HTTP: builds the request body and reads the reply.
//! <https://http-spec.graphql.org/draft/>

use std::fmt;

use serde::de::{IgnoredAny, MapAccess, SeqAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::failure::Failure;
use crate::request::is_dart_space;

pub const ACCEPT: &str = "application/graphql-response+json, application/json;q=0.9";

/// How many errors are handed to the UI; `error_count` still counts all of them.
const MAX_ERRORS: usize = 100;

/// The JSON body of a request. `variables` is the text as typed: it is checked but
/// not parsed and written again, so large numbers stay exact.
pub fn request_body(query: &str, variables: &str, operation_name: &str) -> Result<String, Failure> {
    if query.trim_matches(is_dart_space).is_empty() {
        return Err(Failure::Validation("Enter a query.".into()));
    }
    let variables = variables.trim_matches(is_dart_space);
    if !variables.is_empty()
        && !(variables.starts_with('{') && serde_json::from_str::<IgnoredAny>(variables).is_ok())
    {
        return Err(Failure::Validation(
            "Variables must be a JSON object.".into(),
        ));
    }
    let mut body = format!("{{\"query\":{}", Value::from(query));
    if !variables.is_empty() {
        body.push_str(",\"variables\":");
        body.push_str(variables);
    }
    if !operation_name.is_empty() {
        body.push_str(&format!(
            ",\"operationName\":{}",
            Value::from(operation_name)
        ));
    }
    body.push('}');
    Ok(body)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "graphql.ts")]
pub enum GraphqlOutcome {
    /// No errors.
    Success,
    /// Errors, and some data.
    Partial,
    /// Errors and no data.
    Failed,
    /// The body is not a GraphQL response.
    NotGraphql,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "graphql.ts")]
pub struct GraphqlLocation {
    pub line: u32,
    pub column: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(untagged)]
#[ts(export, export_to = "graphql.ts")]
pub enum GraphqlPathSegment {
    Field(String),
    Index(u32),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "graphql.ts")]
pub struct GraphqlError {
    pub message: String,
    /// `extensions.code`, when the server gives one.
    pub code: Option<String>,
    pub locations: Vec<GraphqlLocation>,
    pub path: Vec<GraphqlPathSegment>,
    /// `extensions`, formatted.
    pub details: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "graphql.ts")]
pub struct GraphqlReply {
    pub outcome: GraphqlOutcome,
    /// The reply has a `data` entry, so the server ran the operation.
    pub executed: bool,
    pub error_count: u32,
    /// The first hundred.
    pub errors: Vec<GraphqlError>,
}

/// What `data` is, without reading it: it can be large and deeply nested.
#[derive(Default)]
enum Data {
    #[default]
    Absent,
    Null,
    Object,
    Other,
}

impl<'de> Deserialize<'de> for Data {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Shape;

        impl<'de> Visitor<'de> for Shape {
            type Value = Data;

            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("any JSON value")
            }

            fn visit_unit<E>(self) -> Result<Data, E> {
                Ok(Data::Null)
            }

            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Data, A::Error> {
                while map.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
                Ok(Data::Object)
            }

            fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Data, A::Error> {
                while seq.next_element::<IgnoredAny>()?.is_some() {}
                Ok(Data::Other)
            }

            fn visit_bool<E>(self, _: bool) -> Result<Data, E> {
                Ok(Data::Other)
            }

            fn visit_i64<E>(self, _: i64) -> Result<Data, E> {
                Ok(Data::Other)
            }

            fn visit_u64<E>(self, _: u64) -> Result<Data, E> {
                Ok(Data::Other)
            }

            fn visit_f64<E>(self, _: f64) -> Result<Data, E> {
                Ok(Data::Other)
            }

            fn visit_str<E>(self, _: &str) -> Result<Data, E> {
                Ok(Data::Other)
            }
        }

        deserializer.deserialize_any(Shape)
    }
}

#[derive(Deserialize)]
struct Envelope {
    #[serde(default)]
    data: Data,
    #[serde(default)]
    errors: Option<Vec<Value>>,
}

fn not_graphql() -> GraphqlReply {
    GraphqlReply {
        outcome: GraphqlOutcome::NotGraphql,
        executed: false,
        error_count: 0,
        errors: Vec::new(),
    }
}

fn number(value: Option<&Value>) -> Option<u32> {
    value?.as_u64().and_then(|n| u32::try_from(n).ok())
}

fn read_error(error: &Value) -> Option<GraphqlError> {
    let message = error.get("message")?.as_str()?.to_owned();
    let list = |key: &str| {
        error
            .get(key)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
    };
    let extensions = error.get("extensions").filter(|e| e.is_object());
    Some(GraphqlError {
        message,
        code: extensions
            .and_then(|e| e.get("code"))
            .and_then(Value::as_str)
            .map(str::to_owned),
        locations: list("locations")
            .filter_map(|l| {
                Some(GraphqlLocation {
                    line: number(l.get("line"))?,
                    column: number(l.get("column"))?,
                })
            })
            .collect(),
        path: list("path")
            .filter_map(|s| match s {
                Value::String(name) => Some(GraphqlPathSegment::Field(name.clone())),
                other => number(Some(other)).map(GraphqlPathSegment::Index),
            })
            .collect(),
        details: extensions.and_then(|e| serde_json::to_string_pretty(e).ok()),
    })
}

/// Reads a reply. The status is not looked at: HTTP 200 can carry errors, and an
/// error status can carry a GraphQL response.
pub fn read_reply(body: &str) -> GraphqlReply {
    let body = body.trim_start_matches('\u{FEFF}').trim_start();
    // serde would also read a JSON array into the struct.
    if !body.starts_with('{') {
        return not_graphql();
    }
    let Ok(envelope) = serde_json::from_str::<Envelope>(body) else {
        return not_graphql();
    };
    let raw = envelope.errors.unwrap_or_default();
    if matches!(envelope.data, Data::Other)
        || (matches!(envelope.data, Data::Absent) && raw.is_empty())
    {
        return not_graphql();
    }
    let mut errors = Vec::new();
    for (i, error) in raw.iter().enumerate() {
        let Some(error) = read_error(error) else {
            return not_graphql();
        };
        if i < MAX_ERRORS {
            errors.push(error);
        }
    }
    GraphqlReply {
        outcome: match (&envelope.data, raw.is_empty()) {
            (_, true) => GraphqlOutcome::Success,
            (Data::Object, false) => GraphqlOutcome::Partial,
            _ => GraphqlOutcome::Failed,
        },
        executed: !matches!(envelope.data, Data::Absent),
        error_count: u32::try_from(raw.len()).unwrap_or(u32::MAX),
        errors,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_body_keeps_variables_as_typed() {
        let body = request_body(
            "query Q($id: ID!) { a(id: $id) { \"b\" } }",
            " {\"id\": 12345678901234567890123, \"big\": 1e400} ",
            "Q",
        )
        .unwrap();
        assert_eq!(
            body,
            r#"{"query":"query Q($id: ID!) { a(id: $id) { \"b\" } }","variables":{"id": 12345678901234567890123, "big": 1e400},"operationName":"Q"}"#
        );
    }

    #[test]
    fn empty_variables_and_operation_are_left_out() {
        assert_eq!(
            request_body("{ a }", "  \n", "").unwrap(),
            r#"{"query":"{ a }"}"#
        );
    }

    #[test]
    fn what_cannot_be_sent() {
        let message = |query, variables| {
            request_body(query, variables, "")
                .unwrap_err()
                .message()
                .to_owned()
        };
        assert_eq!(message("  ", ""), "Enter a query.");
        for variables in ["[1]", "1", "null", "{", "{\"a\": 1,}", "{} x", "{{a}}"] {
            assert_eq!(
                message("{ a }", variables),
                "Variables must be a JSON object.",
                "{variables}"
            );
        }
    }

    #[test]
    fn outcomes() {
        use GraphqlOutcome::*;
        for (body, outcome, executed) in [
            (r#"{"data":{"a":1}}"#, Success, true),
            (r#"{"data":null}"#, Success, true),
            (r#"{"data":{},"errors":[]}"#, Success, true),
            ("\u{FEFF} {\"data\":{}}", Success, true),
            (
                r#"{"data":{"a":null},"errors":[{"message":"m"}]}"#,
                Partial,
                true,
            ),
            (r#"{"data":null,"errors":[{"message":"m"}]}"#, Failed, true),
            (r#"{"errors":[{"message":"m"}]}"#, Failed, false),
            (r#"{"data":[1]}"#, NotGraphql, false),
            (r#"{"data":"x"}"#, NotGraphql, false),
            (r#"{"errors":[]}"#, NotGraphql, false),
            (r#"{"errors":"no"}"#, NotGraphql, false),
            (r#"{"errors":[{"code":4}]}"#, NotGraphql, false),
            (r#"{"message":"Not Found"}"#, NotGraphql, false),
            (r#"[{"data":{}}]"#, NotGraphql, false),
            ("<!DOCTYPE html>", NotGraphql, false),
            ("", NotGraphql, false),
        ] {
            let reply = read_reply(body);
            assert_eq!(
                (reply.outcome, reply.executed),
                (outcome, executed),
                "{body}"
            );
        }
    }

    #[test]
    fn deeply_nested_data_is_still_a_response() {
        let body = format!(
            "{{\"data\":{}{}}}",
            "{\"a\":".repeat(500),
            "1".to_owned() + &"}".repeat(500)
        );
        assert_eq!(read_reply(&body).outcome, GraphqlOutcome::Success);
    }

    #[test]
    fn errors_are_read() {
        let reply = read_reply(
            r#"{"errors":[{"message":"No such field","locations":[{"line":3,"column":5}],
                "path":["pet","photos",2],"extensions":{"code":"BAD"}}]}"#,
        );
        assert_eq!(
            reply.errors,
            [GraphqlError {
                message: "No such field".into(),
                code: Some("BAD".into()),
                locations: vec![GraphqlLocation { line: 3, column: 5 }],
                path: vec![
                    GraphqlPathSegment::Field("pet".into()),
                    GraphqlPathSegment::Field("photos".into()),
                    GraphqlPathSegment::Index(2),
                ],
                details: Some("{\n  \"code\": \"BAD\"\n}".into()),
            }]
        );
    }

    #[test]
    fn only_the_first_hundred_errors_are_kept() {
        let errors = vec![r#"{"message":"m"}"#; 150].join(",");
        let reply = read_reply(&format!("{{\"errors\":[{errors}]}}"));
        assert_eq!((reply.error_count, reply.errors.len()), (150, 100));
    }
}
