//! MCP Lab connections. Sessions and approval tickets live in Rust; the webview
//! names a server and gets events for it.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::mcp::diagnostics::Event;
use api_caffeine_core::mcp::error::Kind;
use api_caffeine_core::mcp::error::McpError;
use api_caffeine_core::mcp::model::ServerDraft;
use api_caffeine_core::mcp::monitor::{
    Entry as MonitorEntry, Filter as MonitorFilter, Kind as MonitorKind, Side as MonitorSide,
    Snapshot as MonitorSnapshot,
};
use api_caffeine_core::mcp::preferences::{LabPreferences, LabPreferencesPatch, PreferenceStore};
use api_caffeine_core::mcp::preview::{self, ResourcePreview};
use api_caffeine_core::mcp::primitives::{
    self, Completion, Prompt, PromptResult, ResourcePage, ResourceRead,
};
use api_caffeine_core::mcp::registry::{
    ConnectReply, Environment, Inspection, Registry, ServerRef,
};
use api_caffeine_core::mcp::schema::{self, ArgumentsReply, SchemaPlan};
use api_caffeine_core::mcp::tools::{self, ResourceContents, Tool, ToolCall};
use api_caffeine_core::mcp::uri_template::{self, TemplateInput, TemplateState};
use api_caffeine_core::mcp::validator;
use serde_json::{Map, Value};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

use super::auth::SecretState;
use super::settings::SettingsState;

#[derive(Default)]
pub struct McpState(Registry);

pub struct McpPreferenceState(pub PreferenceStore);

impl McpPreferenceState {
    pub fn new(path: std::path::PathBuf) -> Self {
        Self(PreferenceStore::new(path))
    }
}

/// Closes every session before the process ends, without hanging the exit.
pub fn shutdown(app: &AppHandle) {
    let state = app.state::<McpState>();
    // Nothing is left to report a cleanup failure to.
    let _ = tauri::async_runtime::block_on(async {
        tokio::time::timeout(Duration::from_secs(5), state.0.set_scope(None)).await
    });
}

/// `None` for either id means signed out or no project: every session ends.
#[tauri::command]
pub async fn mcp_set_scope(
    state: State<'_, McpState>,
    user_id: Option<String>,
    project_id: Option<String>,
) -> Result<(), McpError> {
    state.0.set_scope(user_id.zip(project_id)).await
}

#[tauri::command]
pub fn mcp_validate_server(
    draft: ServerDraft,
    confirmed_plaintext_headers: Vec<String>,
) -> Result<ServerDraft, Failure> {
    validator::validate(&draft, &confirmed_plaintext_headers)
}

/// Only the edit dialog reads values back.
#[tauri::command]
pub fn mcp_read_secrets(
    state: State<'_, McpState>,
    secrets: State<'_, SecretState>,
    project_id: String,
    server_id: String,
) -> Result<BTreeMap<String, String>, McpError> {
    state
        .0
        .read_secrets(secrets.0.as_ref(), &project_id, &server_id)
}

#[tauri::command]
pub fn mcp_write_secrets(
    state: State<'_, McpState>,
    secrets: State<'_, SecretState>,
    project_id: String,
    server_id: String,
    values: BTreeMap<String, String>,
) -> Result<(), McpError> {
    state
        .0
        .write_secrets(secrets.0.as_ref(), &project_id, &server_id, &values)
}

#[tauri::command]
pub fn mcp_inspect_server(
    state: State<'_, McpState>,
    secrets: State<'_, SecretState>,
    server: ServerRef,
) -> Result<Inspection, McpError> {
    state.0.inspect(secrets.0.as_ref(), &server)
}

#[tauri::command]
pub async fn mcp_connect(
    state: State<'_, McpState>,
    secrets: State<'_, SecretState>,
    settings: State<'_, SettingsState>,
    app: AppHandle,
    server: ServerRef,
    events: Channel<Event>,
) -> Result<ConnectReply, McpError> {
    let network = settings.network();
    let environment = Environment {
        default_timeout: network.timeout,
        proxy_url: network.proxy_url,
        inherited: std::env::vars_os()
            .map(|(key, value)| {
                (
                    key.to_string_lossy().into_owned(),
                    value.to_string_lossy().into_owned(),
                )
            })
            .collect(),
        client_version: app.package_info().version.to_string(),
    };
    // A webview that has gone away no longer wants events.
    let sink = Arc::new(move |event| {
        let _ = events.send(event);
    });
    state
        .0
        .connect(secrets.0.as_ref(), server, environment, sink)
        .await
}

#[tauri::command]
pub async fn mcp_approve(
    state: State<'_, McpState>,
    secrets: State<'_, SecretState>,
    app: AppHandle,
    server_id: String,
    remember: bool,
) -> Result<ConnectReply, McpError> {
    let version = app.package_info().version.to_string();
    state
        .0
        .approve(secrets.0.as_ref(), &server_id, remember, &version)
        .await
}

#[tauri::command]
pub async fn mcp_disconnect(state: State<'_, McpState>, server_id: String) -> Result<(), McpError> {
    state.0.disconnect(&server_id).await
}

#[tauri::command]
pub async fn mcp_retain(
    state: State<'_, McpState>,
    project_id: String,
    server_ids: Vec<String>,
) -> Result<(), McpError> {
    state.0.retain(&project_id, &server_ids).await
}

/// The tools of a connected server.
#[tauri::command]
pub async fn mcp_list_tools(
    state: State<'_, McpState>,
    server_id: String,
) -> Result<Vec<Tool>, McpError> {
    tools::list_tools(&state.0, &server_id).await
}

/// `schema` set: check the arguments against it first (the form path).
/// `schema` unset: send the JSON text as written (the raw editor).
#[tauri::command]
pub async fn mcp_call_tool(
    state: State<'_, McpState>,
    server_id: String,
    name: String,
    arguments: String,
    schema: Option<Value>,
    output_schema: Option<Value>,
) -> Result<ToolCall, McpError> {
    tools::call_tool(
        &state.0,
        &server_id,
        &name,
        &arguments,
        schema.as_ref(),
        output_schema.as_ref(),
    )
    .await
}

#[tauri::command]
pub async fn mcp_plan_schema(schema: Value) -> SchemaPlan {
    schema::plan(&schema)
}

#[tauri::command]
pub async fn mcp_check_arguments(
    schema: Value,
    input: Value,
    coerce: bool,
) -> Result<ArgumentsReply, McpError> {
    schema::check_arguments(&schema, &input, coerce)
}

#[tauri::command]
pub async fn mcp_restore_form(schema: Value, value: Value) -> Result<Value, McpError> {
    schema::restore_for(&schema, &value)
}

/// Decodes content the user opened, off the UI thread.
#[tauri::command]
pub async fn mcp_prepare_preview(contents: ResourceContents) -> Result<ResourcePreview, McpError> {
    preview::prepare(&contents)
}

#[tauri::command]
pub fn get_mcp_preferences(state: State<'_, McpPreferenceState>) -> LabPreferences {
    state.0.load()
}

#[tauri::command]
pub fn set_mcp_preferences(
    state: State<'_, McpPreferenceState>,
    patch: LabPreferencesPatch,
) -> Result<LabPreferences, Failure> {
    state.0.update(patch)
}

/// One page of resources, or of resource templates.
#[tauri::command]
pub async fn mcp_list_resources(
    state: State<'_, McpState>,
    server_id: String,
    templates: bool,
    cursor: Option<String>,
) -> Result<ResourcePage, McpError> {
    primitives::list_resources(&state.0, &server_id, templates, cursor.as_deref()).await
}

#[tauri::command]
pub async fn mcp_read_resource(
    state: State<'_, McpState>,
    server_id: String,
    uri: String,
) -> Result<ResourceRead, McpError> {
    primitives::read_resource(&state.0, &server_id, &uri).await
}

/// Why this text cannot be read as a resource URI, if it cannot.
#[tauri::command]
pub async fn mcp_resource_uri_problem(uri: String) -> Option<String> {
    primitives::resource_uri_problem(&uri).map(str::to_owned)
}

/// The template form's state for a source and its inputs.
#[tauri::command]
pub async fn mcp_template_state(source: String, inputs: Vec<TemplateInput>) -> TemplateState {
    uri_template::state(&source, &inputs)
}

#[tauri::command]
pub async fn mcp_complete_template(
    state: State<'_, McpState>,
    server_id: String,
    source: String,
    name: String,
    inputs: Vec<TemplateInput>,
) -> Result<Completion, McpError> {
    primitives::complete_template(&state.0, &server_id, &source, &name, &inputs).await
}

#[tauri::command]
pub async fn mcp_list_prompts(
    state: State<'_, McpState>,
    server_id: String,
) -> Result<Vec<Prompt>, McpError> {
    primitives::list_prompts(&state.0, &server_id).await
}

#[tauri::command]
pub async fn mcp_get_prompt(
    state: State<'_, McpState>,
    server_id: String,
    prompt: Prompt,
    arguments: Map<String, Value>,
) -> Result<PromptResult, McpError> {
    primitives::get_prompt(&state.0, &server_id, &prompt, &arguments).await
}

#[tauri::command]
pub async fn mcp_complete_prompt(
    state: State<'_, McpState>,
    server_id: String,
    prompt: Prompt,
    name: String,
    arguments: Map<String, Value>,
) -> Result<Completion, McpError> {
    primitives::complete_prompt(&state.0, &server_id, &prompt, &name, &arguments).await
}

/// Saves a binary resource where the user chooses. `false` when they cancel.
/// The dialog and the write both happen here; the webview never sees a path.
#[tauri::command]
pub async fn mcp_save_resource(
    app: AppHandle,
    contents: ResourceContents,
) -> Result<bool, McpError> {
    let name = primitives::suggested_name(contents.mime_type.as_deref());
    let bytes = tauri::async_runtime::spawn_blocking(move || primitives::export_bytes(&contents))
        .await
        .map_err(|_| {
            McpError::new(
                Kind::Storage,
                None,
                "Could not prepare the resource for saving.",
            )
        })??;
    let storage = || {
        McpError::new(
            Kind::Storage,
            None,
            "Could not save the resource. Choose another location and try again.",
        )
    };
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("Save resource")
            .set_file_name(name)
            .blocking_save_file()
    })
    .await
    .map_err(|_| storage())?;
    let Some(file) = picked else {
        return Ok(false);
    };
    let path = file.into_path().map_err(|_| storage())?;
    tauri::async_runtime::spawn_blocking(move || std::fs::write(path, bytes))
        .await
        .map_err(|_| storage())?
        .map_err(|_| storage())?;
    Ok(true)
}

/// The monitor's rows for one list: titles and counts, never the bodies.
#[tauri::command]
pub fn mcp_monitor_snapshot(
    state: State<'_, McpState>,
    server_id: String,
    kind: MonitorKind,
    filter: MonitorFilter,
) -> Result<MonitorSnapshot, McpError> {
    Ok(state.0.monitor(&server_id)?.snapshot(kind, &filter))
}

/// One capture with its previews.
#[tauri::command]
pub fn mcp_monitor_entry(
    state: State<'_, McpState>,
    server_id: String,
    kind: MonitorKind,
    sequence: u64,
) -> Result<Option<MonitorEntry>, McpError> {
    Ok(state.0.monitor(&server_id)?.entry(kind, sequence))
}

/// The whole sanitized text, for the clipboard.
#[tauri::command]
pub fn mcp_monitor_copy(
    state: State<'_, McpState>,
    server_id: String,
    kind: MonitorKind,
    sequence: u64,
    side: MonitorSide,
) -> Result<String, McpError> {
    state.0.monitor(&server_id)?.copy(kind, sequence, side)
}

/// The whole sanitized body, parsed and printed. Big bodies take a moment.
#[tauri::command]
pub async fn mcp_monitor_load_full(
    state: State<'_, McpState>,
    server_id: String,
    kind: MonitorKind,
    sequence: u64,
    side: MonitorSide,
) -> Result<String, McpError> {
    let monitor = state.0.monitor(&server_id)?;
    tauri::async_runtime::spawn_blocking(move || monitor.load_full(kind, sequence, side))
        .await
        .map_err(|_| McpError::unexpected("Could not format this diagnostic body."))?
}

#[tauri::command]
pub fn mcp_monitor_clear(
    state: State<'_, McpState>,
    server_id: String,
    kind: MonitorKind,
) -> Result<(), McpError> {
    state.0.monitor(&server_id)?.clear(kind);
    Ok(())
}

/// The filtered captures as sanitized, indented JSON.
#[tauri::command]
pub async fn mcp_monitor_export(
    state: State<'_, McpState>,
    server_id: String,
    kind: MonitorKind,
    filter: MonitorFilter,
) -> Result<String, McpError> {
    let monitor = state.0.monitor(&server_id)?;
    tauri::async_runtime::spawn_blocking(move || monitor.export(kind, &filter))
        .await
        .map_err(|_| McpError::unexpected("Could not format this export."))?
}
