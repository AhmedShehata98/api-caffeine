//! Tool list and call decoding, and the paged list loop.
//! Ports `McpToolService`, the shared `_PrimitiveClient` and the models in
//! `mcp_protocol_models.dart`. An invalid server result never reaches the UI raw.

use std::collections::HashSet;
use std::future::Future;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Number, Value};
use ts_rs::TS;

use super::error::{Code, Kind, McpError};
use super::registry::Registry;
use super::schema::{self, ArgumentsError, OutputDiagnostics, diagnose_output};
use crate::json_format::pretty_print_json;

const PAGE_LIMIT: usize = 1000;
const ITEM_LIMIT: usize = 10_000;

pub(super) fn malformed() -> McpError {
    McpError::invalid("The MCP server returned an invalid result.")
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, export_to = "mcp.ts", rename = "McpToolAnnotations")]
pub struct ToolAnnotations {
    pub title: Option<String>,
    pub read_only_hint: Option<bool>,
    pub destructive_hint: Option<bool>,
    pub idempotent_hint: Option<bool>,
    pub open_world_hint: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpTool")]
pub struct Tool {
    pub name: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[ts(type = "Record<string, unknown>")]
    pub input_schema: Map<String, Value>,
    #[serde(default)]
    #[ts(type = "Record<string, unknown> | null")]
    pub output_schema: Option<Map<String, Value>>,
    #[serde(default)]
    pub annotations: Option<ToolAnnotations>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpResourceContents")]
pub struct ResourceContents {
    pub uri: String,
    #[serde(default)]
    pub mime_type: Option<String>,
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub blob: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(
    tag = "type",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
#[ts(export, export_to = "mcp.ts", rename = "McpContentBlock")]
pub enum ContentBlock {
    Text {
        text: String,
    },
    Image {
        data: String,
        mime_type: String,
    },
    Audio {
        data: String,
        mime_type: String,
    },
    Resource {
        resource: ResourceContents,
    },
    ResourceLink {
        uri: String,
        name: String,
        #[serde(default)]
        title: Option<String>,
        #[serde(default)]
        description: Option<String>,
        #[serde(default)]
        mime_type: Option<String>,
        /// A whole number once decoded. `json_serializable` reads an `int`
        /// field through `num.toInt()`, so a fraction is cut off.
        #[serde(default)]
        #[ts(type = "number | null")]
        size: Option<Number>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpResultType")]
pub enum ResultType {
    Complete,
    InputRequired,
    Task,
}

/// A link's size is a whole number once decoded: `json_serializable` reads an `int`
/// field through `num.toInt()`, so a fraction is cut off.
pub(super) fn truncate_size(block: &mut ContentBlock) {
    if let ContentBlock::ResourceLink {
        size: Some(size), ..
    } = block
    {
        *size = Number::from(size.as_f64().unwrap_or_default().trunc() as i64);
    }
}

/// An operation result. Never cached or saved by the app.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpToolCall")]
pub struct ToolCall {
    pub result_type: ResultType,
    pub content: Vec<ContentBlock>,
    pub is_error: bool,
    pub has_structured_content: bool,
    /// Set when the server needs interaction support this app does not have yet.
    pub notice: Option<String>,
    /// The whole result object as indented JSON, for the JSON view.
    pub raw_text: String,
    /// `structuredContent` as indented JSON, when the result has it.
    pub structured_text: Option<String>,
    /// How `structuredContent` fits the tool's output schema. Advisory only.
    /// Unset when the tool declares no output schema.
    pub output_check: Option<OutputDiagnostics>,
}

fn present<'a>(value: &'a Map<String, Value>, key: &str) -> Option<&'a Value> {
    value.get(key).filter(|v| !v.is_null())
}

/// Indented the way the Dart app shows it.
fn pretty(value: &Value) -> String {
    let compact = value.to_string();
    pretty_print_json(&compact)
        .unwrap_or_else(|| serde_json::to_string_pretty(value).unwrap_or(compact))
}

/// Reads a `tools/call` result. A tool error is a successful protocol result.
pub fn decode_call(
    raw: Map<String, Value>,
    output_schema: Option<&Value>,
) -> Result<ToolCall, McpError> {
    let result_type = match present(&raw, "resultType").map(Value::as_str) {
        None | Some(Some("complete")) => ResultType::Complete,
        Some(Some("input_required")) => ResultType::InputRequired,
        Some(Some("task")) => ResultType::Task,
        Some(_) => return Err(malformed()),
    };
    let mut content = Vec::new();
    let mut is_error = false;
    // Intermediate results stop here: the full payload stays in the raw text only.
    if result_type == ResultType::Complete {
        if let Some(list) = present(&raw, "content") {
            let list = list.as_array().ok_or_else(malformed)?;
            for item in list {
                if !item.is_object() {
                    return Err(malformed());
                }
                let mut block: ContentBlock =
                    serde_json::from_value(item.clone()).map_err(|_| malformed())?;
                truncate_size(&mut block);
                content.push(block);
            }
        }
        if let Some(flag) = present(&raw, "isError") {
            is_error = flag.as_bool().ok_or_else(malformed)?;
        }
    }
    let notice = (result_type != ResultType::Complete)
        .then(|| "This server needs interaction support (coming in a later version)".to_owned());
    let structured = raw.get("structuredContent");
    let has_structured_content = structured.is_some();
    let output_check = output_schema.map(|schema| {
        diagnose_output(
            Some(schema),
            structured.unwrap_or(&Value::Null),
            has_structured_content,
            result_type == ResultType::Complete,
        )
    });
    Ok(ToolCall {
        result_type,
        content,
        is_error,
        has_structured_content,
        notice,
        structured_text: structured.map(pretty),
        output_check,
        raw_text: pretty(&Value::Object(raw)),
    })
}

/// One page of a list result: the items under `key` and the next cursor.
pub fn decode_page<T: DeserializeOwned>(
    value: &Map<String, Value>,
    key: &str,
) -> Result<(Vec<T>, Option<String>), McpError> {
    let next = match present(value, "nextCursor") {
        None => None,
        Some(Value::String(cursor)) => Some(cursor.clone()),
        Some(_) => return Err(malformed()),
    };
    let items = value
        .get(key)
        .and_then(Value::as_array)
        .ok_or_else(malformed)?;
    let items = items
        .iter()
        .map(|item| {
            if !item.is_object() {
                return Err(malformed());
            }
            serde_json::from_value(item.clone()).map_err(|_| malformed())
        })
        .collect::<Result<Vec<T>, _>>()?;
    Ok((items, next))
}

fn too_long() -> McpError {
    McpError::invalid("The MCP list exceeded its pagination limit or repeated a cursor.")
}

/// Every page of a list, stopping at a repeated cursor or a size limit.
/// `fetch` sends one request with the given params.
pub async fn paged<T, F, Fut>(key: &str, mut fetch: F) -> Result<Vec<T>, McpError>
where
    T: DeserializeOwned,
    F: FnMut(Map<String, Value>) -> Fut,
    Fut: Future<Output = Result<Map<String, Value>, McpError>>,
{
    let mut items: Vec<T> = Vec::new();
    let mut seen = HashSet::new();
    let mut cursor: Option<String> = None;
    for _ in 0..PAGE_LIMIT {
        let mut params = Map::new();
        if let Some(cursor) = &cursor {
            params.insert("cursor".into(), Value::String(cursor.clone()));
        }
        let (page, next) = decode_page::<T>(&fetch(params).await?, key)?;
        if items.len() + page.len() > ITEM_LIMIT {
            break;
        }
        items.extend(page);
        let Some(next) = next else {
            return Ok(items);
        };
        if !seen.insert(next.clone()) {
            break;
        }
        cursor = Some(next);
    }
    Err(too_long())
}

/// Every page of a list on a connected server.
pub async fn list_all<T: DeserializeOwned>(
    registry: &Registry,
    server_id: &str,
    capability: &str,
    method: &str,
    key: &str,
) -> Result<Vec<T>, McpError> {
    paged(key, |params| {
        registry.request(server_id, capability, method, params)
    })
    .await
}

/// A server without the `tools` capability has no tools.
pub async fn list_tools(registry: &Registry, server_id: &str) -> Result<Vec<Tool>, McpError> {
    if !registry.supports(server_id, "tools")? {
        return Ok(Vec::new());
    }
    let tools = list_all(registry, server_id, "tools", "tools/list", "tools").await?;
    unique_names(tools)
}

pub fn unique_names(tools: Vec<Tool>) -> Result<Vec<Tool>, McpError> {
    let names: HashSet<&str> = tools.iter().map(|t| t.name.as_str()).collect();
    if names.len() != tools.len() {
        return Err(McpError::invalid(
            "The server returned duplicate tool names.",
        ));
    }
    Ok(tools)
}

fn invalid_arguments() -> McpError {
    McpError::invalid("Provide a tool name and valid JSON object arguments.")
}

/// `schema` set: the form path, which checks the arguments against the tool's
/// input schema first. `schema` unset: raw JSON, sent as written.
pub async fn call_tool(
    registry: &Registry,
    server_id: &str,
    name: &str,
    arguments_json: &str,
    schema: Option<&Value>,
    output_schema: Option<&Value>,
) -> Result<ToolCall, McpError> {
    if name.trim().is_empty() {
        return Err(invalid_arguments());
    }
    let arguments = match schema {
        Some(schema) => {
            let spec = schema::build(schema).map_err(|reason| {
                McpError::new(Kind::Validation, Some(Code::SchemaUnportable), reason)
            })?;
            schema::arguments(&spec, &Value::String(arguments_json.to_owned()), false)
                .map_err(ArgumentsError::into_mcp)?
        }
        None => match serde_json::from_str::<Value>(arguments_json) {
            Ok(Value::Object(map)) => map,
            _ => return Err(invalid_arguments()),
        },
    };
    let params = Map::from_iter([
        ("name".to_owned(), Value::String(name.to_owned())),
        ("arguments".to_owned(), Value::Object(arguments)),
    ]);
    let reply = registry
        .request(server_id, "tools", "tools/call", params)
        .await?;
    decode_call(reply, output_schema)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn map(value: Value) -> Map<String, Value> {
        value.as_object().unwrap().clone()
    }

    #[test]
    fn a_tool_error_is_a_successful_result() {
        let call = decode_call(
            map(json!({
                "content": [{"type": "text", "text": "boom"}],
                "isError": true,
            })),
            None,
        )
        .unwrap();
        assert!(call.is_error);
        assert_eq!(
            call.content,
            [ContentBlock::Text {
                text: "boom".into()
            }]
        );
        assert!(!call.has_structured_content);
        assert_eq!(call.notice, None);
    }

    #[test]
    fn intermediate_results_keep_only_the_raw_payload() {
        for kind in ["input_required", "task"] {
            let call = decode_call(map(json!({"resultType": kind, "content": 7})), None).unwrap();
            assert!(call.content.is_empty());
            assert!(call.notice.is_some());
            assert!(call.raw_text.contains("\"content\": 7"));
        }
    }

    #[test]
    fn malformed_results_are_refused() {
        for bad in [
            json!({"resultType": "later"}),
            json!({"content": "text"}),
            json!({"content": [{"type": "video"}]}),
            json!({"content": [{"type": "image", "data": "AA=="}]}),
            json!({"isError": "yes"}),
            json!({"content": [["text"]]}),
        ] {
            assert_eq!(
                decode_call(map(bad.clone()), None).unwrap_err(),
                malformed(),
                "{bad}"
            );
        }
    }

    #[test]
    fn null_fields_take_their_defaults() {
        let call = decode_call(
            map(json!({
                "resultType": null, "content": null, "isError": null,
                "structuredContent": null,
            })),
            None,
        )
        .unwrap();
        assert_eq!(call.result_type, ResultType::Complete);
        assert!(call.has_structured_content);
    }

    #[test]
    fn resource_links_accept_a_fractional_size() {
        let call = decode_call(
            map(json!({"content": [
                {"type": "resource_link", "uri": "file:///a", "name": "a", "size": 5.9},
                {"type": "resource", "resource": {"uri": "file:///b", "text": "t"}},
            ]})),
            None,
        )
        .unwrap();
        assert!(matches!(
            call.content[0],
            ContentBlock::ResourceLink { size: Some(ref n), .. } if *n == Number::from(5)
        ));
    }

    #[test]
    fn pages_need_a_list_and_a_string_cursor() {
        let page = map(json!({
            "tools": [{"name": "a", "inputSchema": {"type": "object"}}],
            "nextCursor": "c2",
        }));
        let (tools, next) = decode_page::<Tool>(&page, "tools").unwrap();
        assert_eq!(tools[0].name, "a");
        assert_eq!(next.as_deref(), Some("c2"));
        for bad in [
            json!({"tools": null}),
            json!({"tools": [], "nextCursor": 3}),
            json!({"tools": [{"name": "a"}]}),
            json!({"tools": [{"name": "a", "inputSchema": []}]}),
        ] {
            assert!(decode_page::<Tool>(&map(bad), "tools").is_err());
        }
    }
}
