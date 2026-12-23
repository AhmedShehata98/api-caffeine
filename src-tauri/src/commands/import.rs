use api_caffeine_core::failure::Failure;
use api_caffeine_core::import::{ParsedImport, parse_curl, parse_postman};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

/// Reads a cURL command into a request; nothing is stored.
#[tauri::command]
pub fn parse_curl_command(command: String) -> Result<ParsedImport, Failure> {
    parse_curl(&command)
}

/// Lets the user choose a Postman collection (.json) and reads it. `None` when they cancel.
/// The webview never sees the file system: the dialog and the read both happen here.
#[tauri::command]
pub async fn pick_postman_collection(app: AppHandle) -> Result<Option<ParsedImport>, Failure> {
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("Choose a Postman collection")
            .add_filter("Postman collection", &["json"])
            .blocking_pick_file()
    })
    .await
    .map_err(|_| Failure::Unexpected("The file dialog stopped unexpectedly.".into()))?;
    let Some(file) = picked else {
        return Ok(None);
    };
    let path = file
        .into_path()
        .map_err(|_| Failure::Storage("This file could not be opened.".into()))?;
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = std::fs::read(&path)
            .map_err(|_| Failure::Storage("This file could not be read.".into()))?;
        // Like Dart's `utf8.decode(allowMalformed: true)`.
        parse_postman(&String::from_utf8_lossy(&bytes)).map(Some)
    })
    .await
    .map_err(|_| Failure::Unexpected("Reading the file stopped unexpectedly.".into()))?
}
