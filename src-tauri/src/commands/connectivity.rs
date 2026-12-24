use tauri::State;

use super::settings::SettingsState;

/// Whether the internet answers, asked from Rust so it follows the proxy setting
/// and is not limited by the webview's CORS rules.
#[tauri::command]
pub async fn check_internet(settings: State<'_, SettingsState>) -> Result<bool, ()> {
    let network = settings.network();
    Ok(api_caffeine_core::connectivity::has_internet(&network).await)
}
