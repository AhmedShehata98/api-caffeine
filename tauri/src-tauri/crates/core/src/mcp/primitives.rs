//! Resources, resource templates, prompts and completions.
//! Ports `McpResourceService`, `McpPromptService`, the list entries of
//! `mcp_resources_provider.dart` and `McpResourceExportService.suggestedName`.
//! Fixtures: `migration/fixtures/mcp_8f.json`.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Number, Value, json};
use ts_rs::TS;

use super::error::{Kind, McpError};
use super::registry::Registry;
use super::tools::{
    ContentBlock, ResourceContents, decode_page, list_all, malformed, paged, truncate_size,
};
use super::uri_template::{self, InputKind, TemplateInput};
use crate::dart_uri;
use crate::json_format::pretty_print_json;
use crate::request::is_dart_space;

fn trimmed_empty(text: &str) -> bool {
    text.chars().all(is_dart_space)
}

fn plain(message: &str) -> McpError {
    McpError::new(Kind::Validation, None, message)
}

fn pretty(value: &Value) -> String {
    let compact = value.to_string();
    pretty_print_json(&compact)
        .unwrap_or_else(|| serde_json::to_string_pretty(value).unwrap_or(compact))
}

// ---- Resources -----------------------------------------------------------

/// Common display fields; a template URI is shown as it is, never read.
#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpResourceEntry")]
pub struct ResourceEntry {
    pub name: String,
    pub uri: String,
    pub mime_type: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpResourcePage")]
pub struct ResourcePage {
    pub items: Vec<ResourceEntry>,
    pub next_cursor: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawResource {
    uri: String,
    name: String,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    mime_type: Option<String>,
    /// Only its type is checked, like `json_serializable` reading an `int`.
    #[serde(default)]
    #[allow(dead_code)]
    size: Option<Number>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawTemplate {
    uri_template: String,
    name: String,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    mime_type: Option<String>,
}

/// One page of resources or of resource templates.
pub async fn list_resources(
    registry: &Registry,
    server_id: &str,
    templates: bool,
    cursor: Option<&str>,
) -> Result<ResourcePage, McpError> {
    let method = if templates {
        "resources/templates/list"
    } else {
        "resources/list"
    };
    let mut params = Map::new();
    if let Some(cursor) = cursor {
        params.insert("cursor".into(), Value::String(cursor.to_owned()));
    }
    let reply = registry
        .request(server_id, "resources", method, params)
        .await?;
    decode_resource_page(templates, &reply)
}

/// Reads one page of a resource or template list.
pub fn decode_resource_page(
    templates: bool,
    reply: &Map<String, Value>,
) -> Result<ResourcePage, McpError> {
    let key = if templates {
        "resourceTemplates"
    } else {
        "resources"
    };
    let (items, next_cursor) = if templates {
        let (raw, next) = decode_page::<RawTemplate>(reply, key)?;
        let items = raw
            .into_iter()
            .map(|t| ResourceEntry {
                name: t.title.unwrap_or(t.name),
                uri: t.uri_template,
                mime_type: t.mime_type,
                description: t.description,
            })
            .collect();
        (items, next)
    } else {
        let (raw, next) = decode_page::<RawResource>(reply, key)?;
        let items = raw
            .into_iter()
            .map(|r| ResourceEntry {
                name: r.title.unwrap_or(r.name),
                uri: r.uri,
                mime_type: r.mime_type,
                description: r.description,
            })
            .collect();
        (items, next)
    };
    Ok(ResourcePage { items, next_cursor })
}

/// The check `resources/read` makes before anything is sent.
pub fn resource_uri_problem(uri: &str) -> Option<&'static str> {
    let absolute = dart_uri::parse(uri).is_some_and(|parts| !parts.scheme.is_empty());
    (!absolute || uri.contains('{') || uri.contains('}'))
        .then_some("Provide an absolute resource URI with no unresolved template expressions.")
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpResourceRead")]
pub struct ResourceRead {
    pub contents: Vec<ResourceContents>,
    /// What the JSON view shows, indented.
    pub raw_text: String,
}

fn contents_json(item: &ResourceContents) -> Value {
    json!({
        "uri": item.uri,
        "mimeType": item.mime_type,
        "text": item.text,
        "blob": item.blob,
    })
}

pub async fn read_resource(
    registry: &Registry,
    server_id: &str,
    uri: &str,
) -> Result<ResourceRead, McpError> {
    if let Some(problem) = resource_uri_problem(uri) {
        return Err(McpError::invalid(problem));
    }
    let mut params = Map::new();
    params.insert("uri".into(), Value::String(uri.to_owned()));
    let reply = registry
        .request(server_id, "resources", "resources/read", params)
        .await?;
    decode_read(&reply)
}

/// Reads a `resources/read` result. Each item holds text or a blob, never both.
pub fn decode_read(reply: &Map<String, Value>) -> Result<ResourceRead, McpError> {
    let list = reply
        .get("contents")
        .and_then(Value::as_array)
        .ok_or_else(malformed)?;
    let mut contents = Vec::with_capacity(list.len());
    for item in list {
        if !item.is_object() {
            return Err(malformed());
        }
        let parsed: ResourceContents =
            serde_json::from_value(item.clone()).map_err(|_| malformed())?;
        if parsed.text.is_none() == parsed.blob.is_none() {
            return Err(malformed());
        }
        contents.push(parsed);
    }
    let raw_text = pretty(&json!({
        "contents": contents.iter().map(contents_json).collect::<Vec<_>>(),
    }));
    Ok(ResourceRead { contents, raw_text })
}

// ---- Prompts -------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpPromptArgument")]
pub struct PromptArgument {
    pub name: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub required: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpPrompt")]
pub struct Prompt {
    pub name: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub arguments: Vec<PromptArgument>,
}

#[derive(Deserialize)]
struct RawArgument {
    name: String,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    required: Option<bool>,
}

#[derive(Deserialize)]
struct RawPrompt {
    name: String,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    description: Option<String>,
    #[serde(default)]
    arguments: Option<Vec<RawArgument>>,
}

impl From<RawPrompt> for Prompt {
    fn from(raw: RawPrompt) -> Prompt {
        Prompt {
            name: raw.name,
            title: raw.title,
            description: raw.description,
            arguments: raw
                .arguments
                .unwrap_or_default()
                .into_iter()
                .map(|a| PromptArgument {
                    name: a.name,
                    title: a.title,
                    description: a.description,
                    required: a.required.unwrap_or(false),
                })
                .collect(),
        }
    }
}

pub async fn list_prompts(registry: &Registry, server_id: &str) -> Result<Vec<Prompt>, McpError> {
    if !registry.supports(server_id, "prompts")? {
        return Ok(Vec::new());
    }
    let raw: Vec<RawPrompt> =
        list_all(registry, server_id, "prompts", "prompts/list", "prompts").await?;
    unique_prompts(raw)
}

/// Every page of prompts from `fetch`, checked.
pub async fn collect_prompts<F, Fut>(fetch: F) -> Result<Vec<Prompt>, McpError>
where
    F: FnMut(Map<String, Value>) -> Fut,
    Fut: std::future::Future<Output = Result<Map<String, Value>, McpError>>,
{
    unique_prompts(paged::<RawPrompt, _, _>("prompts", fetch).await?)
}

fn unique_prompts(raw: Vec<RawPrompt>) -> Result<Vec<Prompt>, McpError> {
    let prompts: Vec<Prompt> = raw.into_iter().map(Prompt::from).collect();
    let names: HashSet<&str> = prompts.iter().map(|p| p.name.as_str()).collect();
    let repeated = names.len() != prompts.len()
        || prompts.iter().any(|p| {
            p.arguments
                .iter()
                .map(|a| a.name.as_str())
                .collect::<HashSet<_>>()
                .len()
                != p.arguments.len()
        });
    if repeated {
        return Err(McpError::invalid(
            "The server returned duplicate prompt or argument names.",
        ));
    }
    Ok(prompts)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "mcp.ts", rename = "McpPromptRole")]
pub enum PromptRole {
    User,
    Assistant,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpPromptMessage")]
pub struct PromptMessage {
    pub role: PromptRole,
    pub content: ContentBlock,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpPromptResult")]
pub struct PromptResult {
    pub description: Option<String>,
    pub messages: Vec<PromptMessage>,
    pub raw_text: String,
}

/// The JSON `toJson()` gives a content block: its fields, then `type`.
fn block_json(block: &ContentBlock) -> Value {
    match block {
        ContentBlock::Text { text } => json!({"text": text, "type": "text"}),
        ContentBlock::Image { data, mime_type } => {
            json!({"data": data, "mimeType": mime_type, "type": "image"})
        }
        ContentBlock::Audio { data, mime_type } => {
            json!({"data": data, "mimeType": mime_type, "type": "audio"})
        }
        ContentBlock::Resource { resource } => {
            json!({"resource": contents_json(resource), "type": "resource"})
        }
        ContentBlock::ResourceLink {
            uri,
            name,
            title,
            description,
            mime_type,
            size,
        } => json!({
            "uri": uri,
            "name": name,
            "title": title,
            "description": description,
            "mimeType": mime_type,
            "size": size,
            "type": "resource_link",
        }),
    }
}

pub async fn get_prompt(
    registry: &Registry,
    server_id: &str,
    prompt: &Prompt,
    arguments: &Map<String, Value>,
) -> Result<PromptResult, McpError> {
    let filled = |name: &str| {
        arguments
            .get(name)
            .and_then(Value::as_str)
            .is_some_and(|text| !trimmed_empty(text))
    };
    if trimmed_empty(&prompt.name)
        || prompt
            .arguments
            .iter()
            .any(|a| a.required && !filled(&a.name))
    {
        return Err(McpError::invalid("Fill all required prompt arguments."));
    }
    let mut params = Map::new();
    params.insert("name".into(), Value::String(prompt.name.clone()));
    params.insert("arguments".into(), Value::Object(arguments.clone()));
    let reply = registry
        .request(server_id, "prompts", "prompts/get", params)
        .await?;
    decode_prompt_result(&reply)
}

/// Reads a `prompts/get` result.
pub fn decode_prompt_result(reply: &Map<String, Value>) -> Result<PromptResult, McpError> {
    let list = reply
        .get("messages")
        .and_then(Value::as_array)
        .ok_or_else(malformed)?;
    let mut messages = Vec::with_capacity(list.len());
    for item in list {
        if !item.is_object() {
            return Err(malformed());
        }
        let mut message: PromptMessage =
            serde_json::from_value(item.clone()).map_err(|_| malformed())?;
        truncate_size(&mut message.content);
        messages.push(message);
    }
    let description = match reply.get("description") {
        None | Some(Value::Null) => None,
        Some(Value::String(text)) => Some(text.clone()),
        Some(_) => return Err(malformed()),
    };
    let raw_text = pretty(&json!({
        "description": description,
        "messages": messages
            .iter()
            .map(|m| json!({
                "role": match m.role { PromptRole::User => "user", PromptRole::Assistant => "assistant" },
                "content": block_json(&m.content),
            }))
            .collect::<Vec<_>>(),
    }));
    Ok(PromptResult {
        description,
        messages,
        raw_text,
    })
}

// ---- Completions ---------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpCompletion")]
pub struct Completion {
    pub values: Vec<String>,
    #[ts(type = "number | null")]
    pub total: Option<i64>,
    pub has_more: bool,
}

pub fn decode_completion(reply: &Map<String, Value>) -> Result<Completion, McpError> {
    match reply.get("resultType") {
        None | Some(Value::Null) => {}
        Some(Value::String(kind)) if kind == "complete" => {}
        Some(_) => return Err(malformed()),
    }
    let completion = reply
        .get("completion")
        .and_then(Value::as_object)
        .ok_or_else(malformed)?;
    let values = completion
        .get("values")
        .and_then(Value::as_array)
        .filter(|values| values.len() <= 100)
        .ok_or_else(malformed)?;
    let total = match completion.get("total") {
        None | Some(Value::Null) => None,
        Some(Value::Number(n)) => match n.as_i64() {
            Some(total) if total >= 0 => Some(total),
            _ => return Err(malformed()),
        },
        Some(_) => return Err(malformed()),
    };
    let has_more = match completion.get("hasMore") {
        None | Some(Value::Null) => false,
        Some(Value::Bool(flag)) => *flag,
        Some(_) => return Err(malformed()),
    };
    let mut bytes = 0;
    let mut texts = Vec::with_capacity(values.len());
    for value in values {
        let Value::String(text) = value else {
            return Err(malformed());
        };
        if text.encode_utf16().count() > 4096 {
            return Err(malformed());
        }
        bytes += text.len();
        if text.len() > 4096 || bytes > 64 * 1024 {
            return Err(malformed());
        }
        texts.push(text.clone());
    }
    Ok(Completion {
        values: texts,
        total,
        has_more,
    })
}

fn bounded(text: &str) -> bool {
    text.encode_utf16().count() <= 4096 && text.len() <= 4096
}

/// Suggestions for one text argument of a resource template. Never reads a resource.
pub async fn complete_template(
    registry: &Registry,
    server_id: &str,
    source: &str,
    name: &str,
    inputs: &[TemplateInput],
) -> Result<Completion, McpError> {
    let params = template_completion_params(source, name, inputs)?;
    let reply = registry
        .request(server_id, "completions", "completion/complete", params)
        .await?;
    decode_completion(&reply)
}

/// The `completion/complete` request for a template argument, or why it cannot be sent.
pub fn template_completion_params(
    source: &str,
    name: &str,
    inputs: &[TemplateInput],
) -> Result<Map<String, Value>, McpError> {
    let bad = || {
        McpError::invalid(
            "Choose an included Text argument and provide valid template inputs before requesting suggestions.",
        )
    };
    let template = uri_template::parse(source).map_err(|_| bad())?;
    let input = inputs.iter().find(|input| input.name == name);
    let Some(input) = input else {
        return Err(bad());
    };
    if !template.variables.iter().any(|v| v == name)
        || input.kind != InputKind::Text
        || inputs.iter().any(|i| !template.variables.contains(&i.name))
    {
        return Err(bad());
    }
    let mut context = Map::new();
    for entry in inputs {
        if uri_template::parse_input(&entry.text, entry.kind).is_err() {
            return Err(bad());
        }
        if entry.name != name && entry.kind == InputKind::Text {
            context.insert(entry.name.clone(), Value::String(entry.text.clone()));
        }
    }
    let mut params = Map::new();
    params.insert("ref".into(), json!({"type": "ref/resource", "uri": source}));
    params.insert(
        "argument".into(),
        json!({"name": name, "value": input.text}),
    );
    if !context.is_empty() {
        params.insert("context".into(), json!({"arguments": context}));
    }
    Ok(params)
}

/// Suggestions for one prompt argument. Never calls `prompts/get`.
pub async fn complete_prompt(
    registry: &Registry,
    server_id: &str,
    prompt: &Prompt,
    name: &str,
    arguments: &Map<String, Value>,
) -> Result<Completion, McpError> {
    let params = prompt_completion_params(prompt, name, arguments)?;
    let reply = registry
        .request(server_id, "completions", "completion/complete", params)
        .await?;
    decode_completion(&reply)
}

/// The `completion/complete` request for a prompt argument, or why it cannot be sent.
pub fn prompt_completion_params(
    prompt: &Prompt,
    name: &str,
    arguments: &Map<String, Value>,
) -> Result<Map<String, Value>, McpError> {
    let bad = || {
        McpError::invalid(
            "Choose a known prompt argument and keep completion inputs within their size limits.",
        )
    };
    let names: HashSet<&str> = prompt.arguments.iter().map(|a| a.name.as_str()).collect();
    let text = |value: &Value| value.as_str().map(str::to_owned);
    if trimmed_empty(&prompt.name)
        || !bounded(&prompt.name)
        || trimmed_empty(name)
        || !bounded(name)
        || !names.contains(name)
        || names.len() != prompt.arguments.len()
        || arguments.len() > 64
        || arguments.iter().any(|(key, value)| {
            !names.contains(key.as_str())
                || !bounded(key)
                || !text(value).is_some_and(|v| bounded(&v))
        })
    {
        return Err(bad());
    }
    let mut bytes = 0;
    for (key, value) in arguments {
        bytes += key.len() + value.as_str().map_or(0, str::len);
        if bytes > 64 * 1024 {
            return Err(bad());
        }
    }
    let mut context = arguments.clone();
    context.shift_remove(name);
    let mut params = Map::new();
    params.insert(
        "ref".into(),
        json!({"type": "ref/prompt", "name": prompt.name}),
    );
    params.insert(
        "argument".into(),
        json!({"name": name, "value": arguments.get(name).and_then(Value::as_str).unwrap_or("")}),
    );
    if !context.is_empty() {
        params.insert("context".into(), json!({"arguments": context}));
    }
    Ok(params)
}

// ---- Saving a resource ---------------------------------------------------

/// The file name offered in the save dialog.
pub fn suggested_name(mime_type: Option<&str>) -> String {
    let mime = mime_type.map(|m| m.split(';').next().unwrap_or("").trim().to_lowercase());
    let extension = match mime.as_deref() {
        Some("image/png") => "png",
        Some("image/jpeg") => "jpg",
        Some("image/gif") => "gif",
        Some("image/webp") => "webp",
        Some("image/bmp") => "bmp",
        Some("application/pdf") => "pdf",
        Some("audio/wav" | "audio/x-wav") => "wav",
        Some("audio/mpeg") => "mp3",
        Some("audio/ogg") => "ogg",
        Some("audio/flac") => "flac",
        _ => "bin",
    };
    format!("resource.{extension}")
}

/// The bytes of a binary resource, as Dart's `base64Decode` reads them.
pub fn export_bytes(contents: &ResourceContents) -> Result<Vec<u8>, McpError> {
    let Some(blob) = &contents.blob else {
        return Err(plain("This resource has no binary data."));
    };
    super::preview::decode_blob(blob)
        .ok_or_else(|| plain("The resource contains invalid base64 data."))
}
