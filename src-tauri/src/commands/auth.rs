//! Storage for the Supabase session and links handed over by the OS.

use std::sync::Mutex;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::links::{is_app_link, is_safe_external};
use api_caffeine_core::secrets::SecretStore;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_opener::OpenerExt;

pub struct SecretState(pub Box<dyn SecretStore>);

const KEY_PREFIX: &str = "sb-";
const MAX_KEY: usize = 200;
const MAX_VALUE: usize = 64 * 1024;

/// The webview may only touch the Supabase session keys, never other secrets.
fn check_key(key: &str) -> Result<(), Failure> {
    if key.starts_with(KEY_PREFIX) && key.len() <= MAX_KEY {
        Ok(())
    } else {
        Err(Failure::Validation("Unknown storage key.".into()))
    }
}

#[tauri::command]
pub fn auth_storage_get(
    state: State<'_, SecretState>,
    key: String,
) -> Result<Option<String>, Failure> {
    check_key(&key)?;
    state.0.get(&key)
}

#[tauri::command]
pub fn auth_storage_set(
    state: State<'_, SecretState>,
    key: String,
    value: String,
) -> Result<(), Failure> {
    check_key(&key)?;
    if value.len() > MAX_VALUE {
        return Err(Failure::Validation(
            "That value is too large to store.".into(),
        ));
    }
    state.0.set(&key, &value)
}

#[tauri::command]
pub fn auth_storage_remove(state: State<'_, SecretState>, key: String) -> Result<(), Failure> {
    check_key(&key)?;
    state.0.remove(&key)
}

/// Links that arrived before the webview was listening.
#[derive(Default)]
pub struct PendingLinks(Mutex<Vec<String>>);

/// Queues an app link and tells the webview to collect it. Other URLs are dropped.
pub fn push_link(app: &AppHandle, state: &PendingLinks, url: &str) {
    if !is_app_link(url) {
        return;
    }
    state
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .push(url.to_owned());
    let _ = app.emit("deep-link-available", ());
}

#[tauri::command]
pub fn take_pending_links(state: State<'_, PendingLinks>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap_or_else(|e| e.into_inner()))
}

#[tauri::command]
pub fn open_external(app: AppHandle, url: String) -> Result<(), Failure> {
    if !is_safe_external(&url) {
        return Err(Failure::Validation("That address cannot be opened.".into()));
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|_| Failure::Storage("Could not open your browser.".into()))
}
