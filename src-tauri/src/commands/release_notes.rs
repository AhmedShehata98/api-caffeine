use std::path::PathBuf;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::release_notes::{ReleaseNotes, ReleaseNotesStore};
use tauri::{AppHandle, State};

pub struct ReleaseNotesState(pub ReleaseNotesStore);

impl ReleaseNotesState {
    pub fn new(path: PathBuf) -> Self {
        Self(ReleaseNotesStore::new(path))
    }
}

/// Called right before an update is installed.
#[tauri::command]
pub fn save_release_notes(
    state: State<'_, ReleaseNotesState>,
    version: String,
    notes: String,
) -> Result<(), Failure> {
    state.0.save(&ReleaseNotes { version, notes })
}

/// The notes of the running version, if it was just installed as an update.
#[tauri::command]
pub fn pending_release_notes(
    app: AppHandle,
    state: State<'_, ReleaseNotesState>,
) -> Option<ReleaseNotes> {
    state.0.load_for(&app.package_info().version.to_string())
}

#[tauri::command]
pub fn clear_release_notes(state: State<'_, ReleaseNotesState>) -> Result<(), Failure> {
    state.0.clear()
}
