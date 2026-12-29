//! Streaming connections. Sessions and secrets live in Rust; the webview names a connection.

use std::collections::BTreeMap;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::stream::registry::Registry;
use tauri::State;

use super::auth::SecretState;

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
