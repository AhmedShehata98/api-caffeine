use std::path::PathBuf;

use api_caffeine_core::drafts::{DraftStore, RecoveredDraft};
use api_caffeine_core::failure::Failure;
use tauri::State;

pub struct DraftState(DraftStore);

impl DraftState {
    pub fn new(path: PathBuf) -> Self {
        Self(DraftStore::new(path))
    }
}

/// Keeps unsaved requests on this device; returns how many were stored.
#[tauri::command]
pub fn save_request_drafts(
    state: State<'_, DraftState>,
    drafts: Vec<RecoveredDraft>,
) -> Result<usize, Failure> {
    state.0.save(drafts)
}

#[tauri::command]
pub fn pending_request_drafts(state: State<'_, DraftState>) -> Vec<RecoveredDraft> {
    state.0.pending()
}

#[tauri::command]
pub fn clear_request_drafts(state: State<'_, DraftState>) -> Result<(), Failure> {
    state.0.clear()
}
