use std::path::PathBuf;
use std::sync::Mutex;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::settings::{AppSettings, SettingsStore};
use tauri::State;

/// Serializes writes so two quick changes cannot interleave on disk.
pub struct SettingsState {
    store: Mutex<SettingsStore>,
}

impl SettingsState {
    pub fn new(path: PathBuf) -> Self {
        Self {
            store: Mutex::new(SettingsStore::new(path)),
        }
    }
}

fn lock(state: &SettingsState) -> std::sync::MutexGuard<'_, SettingsStore> {
    // A panic while holding the lock leaves the file intact, so keep going.
    state.store.lock().unwrap_or_else(|e| e.into_inner())
}

impl SettingsState {
    /// The request defaults as the HTTP client takes them.
    pub fn network(&self) -> api_caffeine_core::http::NetworkSettings {
        let settings = lock(self).load();
        api_caffeine_core::http::NetworkSettings {
            timeout: std::time::Duration::from_secs(settings.timeout_seconds.max(1) as u64),
            follow_redirects: settings.follow_redirects,
            proxy_url: settings.proxy_url,
        }
    }
}

#[tauri::command]
pub fn get_settings(state: State<'_, SettingsState>) -> AppSettings {
    lock(&state).load()
}

#[tauri::command]
pub fn update_settings(
    state: State<'_, SettingsState>,
    settings: AppSettings,
) -> Result<AppSettings, Failure> {
    lock(&state).update(settings)
}
