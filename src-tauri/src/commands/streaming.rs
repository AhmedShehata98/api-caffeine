//! Streaming connections. Sessions and secrets live in Rust; the webview names a connection.

use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::stream::model::{
    StreamCallAnswer, StreamCheck, StreamCheckResult, StreamEvent, StreamFault, StreamField,
    StreamIceServer, StreamMapping, StreamPayload, StreamRows, StreamTarget, StreamVariables,
};
use api_caffeine_core::stream::registry::{Registry, export_name};
use tauri::ipc::{Channel, Response};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt as _;

use super::auth::SecretState;
use super::settings::SettingsState;

#[derive(Default)]
pub struct StreamState(Registry);

/// `None` for either id means signed out or no project.
#[tauri::command]
pub fn stream_set_scope(
    state: State<'_, StreamState>,
    user_id: Option<String>,
    project_id: Option<String>,
) {
    state.0.set_scope(user_id.zip(project_id));
}

#[tauri::command]
pub fn stream_read_secrets(
    state: State<'_, StreamState>,
    secrets: State<'_, SecretState>,
    project_id: String,
    connection_id: String,
) -> Result<BTreeMap<String, String>, Failure> {
    state
        .0
        .read_secrets(secrets.0.as_ref(), &project_id, &connection_id)
}

#[tauri::command]
pub fn stream_write_secrets(
    state: State<'_, StreamState>,
    secrets: State<'_, SecretState>,
    project_id: String,
    connection_id: String,
    values: BTreeMap<String, String>,
) -> Result<(), Failure> {
    state
        .0
        .write_secrets(secrets.0.as_ref(), &project_id, &connection_id, &values)
}

/// Ends every session. Called when the app exits.
pub fn shutdown(app: &AppHandle) {
    app.state::<StreamState>().0.set_scope(None);
}

/// Returns the session's number; `events` tells what became of it. Async, so the
/// session's task has a runtime to run on.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn stream_connect(
    state: State<'_, StreamState>,
    settings: State<'_, SettingsState>,
    secrets: State<'_, SecretState>,
    target: StreamTarget,
    values: HashMap<String, String>,
    secret_names: Vec<String>,
    missing_secrets: Vec<String>,
    events: Channel<StreamEvent>,
) -> Result<u64, Failure> {
    let variables = StreamVariables {
        values,
        secret_names,
        missing_secrets: missing_secrets.into_iter().collect(),
    };
    state.0.connect(
        secrets.0.as_ref(),
        target,
        &variables,
        settings.network(),
        Arc::new(move |event| {
            // The webview may be gone; there is nobody left to tell.
            let _ = events.send(event);
        }),
    )
}

#[tauri::command]
pub fn stream_disconnect(state: State<'_, StreamState>, connection_id: String) {
    state.0.disconnect(&connection_id);
}

#[tauri::command]
pub fn stream_forget(state: State<'_, StreamState>, connection_id: String) {
    state.0.forget(&connection_id);
}

#[tauri::command]
pub fn stream_rows(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    after: u64,
    limit: usize,
) -> Result<StreamRows, Failure> {
    state.0.rows(&connection_id, session, after, limit)
}

/// One message as bytes: `raw` as it came, or `pretty`.
#[tauri::command]
pub fn stream_message(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    sequence: u64,
    view: String,
) -> Result<Response, Failure> {
    let text = state.0.message(&connection_id, session, sequence, &view)?;
    Ok(Response::new(text.into_bytes()))
}

#[tauri::command]
pub fn stream_search(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    text: String,
) -> Result<Vec<u64>, Failure> {
    state.0.search(&connection_id, session, &text)
}

#[tauri::command]
pub fn stream_set_mapping(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    mapping: StreamMapping,
) -> Result<(), Failure> {
    state.0.set_mapping(&connection_id, session, mapping)
}

#[tauri::command]
pub fn stream_suggest_fields(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
) -> Result<Vec<StreamField>, Failure> {
    state.0.suggest_fields(&connection_id, session)
}

/// Pass or fail for each check, on what the session received so far.
#[tauri::command]
pub fn stream_check(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    checks: Vec<StreamCheck>,
) -> Result<Vec<StreamCheckResult>, Failure> {
    state.0.check(&connection_id, session, checks)
}

/// Sends over an open WebSocket.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn stream_send(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    participant: u8,
    payload: StreamPayload,
    values: HashMap<String, String>,
    secret_names: Vec<String>,
    missing_secrets: Vec<String>,
) -> Result<(), Failure> {
    let variables = StreamVariables {
        values,
        secret_names,
        missing_secrets: missing_secrets.into_iter().collect(),
    };
    state
        .0
        .send(&connection_id, session, participant, payload, &variables)
        .await
}

/// Closes an open WebSocket with a code and reason.
#[tauri::command]
pub async fn stream_close(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    participant: u8,
    code: Option<u16>,
    reason: String,
) -> Result<(), Failure> {
    state
        .0
        .close(&connection_id, session, participant, code, reason)
        .await
}

/// Cuts an open WebSocket without a close frame.
#[tauri::command]
pub fn stream_drop(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    participant: u8,
) -> Result<(), Failure> {
    state.0.drop_socket(&connection_id, session, participant)
}

/// Makes one WebSocket misbehave, as a test of the server.
#[tauri::command]
pub fn stream_fault(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    participant: u8,
    fault: StreamFault,
) -> Result<(), Failure> {
    state.0.fault(&connection_id, session, participant, fault)
}

/// Saves the session where the user chooses. `false` when they cancel.
/// The dialog and the write both happen here; the webview never sees a path.
#[tauri::command]
pub async fn stream_export(
    app: AppHandle,
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    name: String,
) -> Result<bool, Failure> {
    let lines = state.0.export(&connection_id, session)?;
    let storage = || {
        Failure::Storage(
            "Could not save the session. Choose another location and try again.".to_owned(),
        )
    };
    let file_name = export_name(&name);
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("Export session")
            .set_file_name(file_name)
            .blocking_save_file()
    })
    .await
    .map_err(|_| storage())?;
    let Some(file) = picked else {
        return Ok(false);
    };
    let path = file.into_path().map_err(|_| storage())?;
    tauri::async_runtime::spawn_blocking(move || std::fs::write(path, lines))
        .await
        .map_err(|_| storage())?
        .map_err(|_| storage())?;
    Ok(true)
}

/// Takes the other side's pasted offer or answer.
#[tauri::command]
pub async fn stream_describe(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    text: String,
) -> Result<(), Failure> {
    state.0.describe(&connection_id, session, text).await
}

/// Connects one participant again.
#[tauri::command]
pub async fn stream_join(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    participant: u8,
) -> Result<(), Failure> {
    state.0.join(&connection_id, session, participant)
}

/// The STUN and TURN servers for a call, which the webview makes itself.
#[tauri::command]
pub fn stream_call_servers(
    state: State<'_, StreamState>,
    secrets: State<'_, SecretState>,
    target: StreamTarget,
    values: HashMap<String, String>,
    secret_names: Vec<String>,
    missing_secrets: Vec<String>,
) -> Result<Vec<StreamIceServer>, Failure> {
    let variables = StreamVariables {
        values,
        secret_names,
        missing_secrets: missing_secrets.into_iter().collect(),
    };
    state
        .0
        .call_servers(secrets.0.as_ref(), &target, &variables)
}

/// Signals a call's offer as the connection is set up to, and returns the answer.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn stream_call_offer(
    state: State<'_, StreamState>,
    settings: State<'_, SettingsState>,
    secrets: State<'_, SecretState>,
    target: StreamTarget,
    values: HashMap<String, String>,
    secret_names: Vec<String>,
    missing_secrets: Vec<String>,
    offer: String,
) -> Result<StreamCallAnswer, Failure> {
    let variables = StreamVariables {
        values,
        secret_names,
        missing_secrets: missing_secrets.into_iter().collect(),
    };
    let posting = state.0.call_offer(
        secrets.0.as_ref(),
        &target,
        &variables,
        settings.network(),
        offer,
    )?;
    posting.await
}

/// Ends the WHIP or WHEP session of a call.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn stream_call_close(
    state: State<'_, StreamState>,
    settings: State<'_, SettingsState>,
    secrets: State<'_, SecretState>,
    target: StreamTarget,
    values: HashMap<String, String>,
    secret_names: Vec<String>,
    missing_secrets: Vec<String>,
    resource: String,
) -> Result<(), Failure> {
    let variables = StreamVariables {
        values,
        secret_names,
        missing_secrets: missing_secrets.into_iter().collect(),
    };
    let closing = state.0.call_close(
        secrets.0.as_ref(),
        &target,
        &variables,
        settings.network(),
        resource,
    )?;
    closing.await
}
