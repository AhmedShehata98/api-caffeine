//! Secret values of environments, kept on this device. The webview names an
//! environment, never a storage key, so it cannot read the Supabase session.

use std::collections::BTreeMap;

use api_caffeine_core::environment_secrets as secrets;
use api_caffeine_core::failure::Failure;
use tauri::State;

use super::auth::SecretState;

#[tauri::command]
pub fn get_environment_secrets(
    state: State<'_, SecretState>,
    environment_id: String,
) -> Result<BTreeMap<String, String>, Failure> {
    secrets::read(state.0.as_ref(), &environment_id)
}

#[tauri::command]
pub fn set_environment_secrets(
    state: State<'_, SecretState>,
    environment_id: String,
    values: BTreeMap<String, String>,
) -> Result<(), Failure> {
    secrets::write(state.0.as_ref(), &environment_id, &values)
}

#[tauri::command]
pub fn remove_environment_secrets(
    state: State<'_, SecretState>,
    environment_id: String,
) -> Result<(), Failure> {
    secrets::remove(state.0.as_ref(), &environment_id)
}
