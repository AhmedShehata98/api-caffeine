use std::path::PathBuf;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::selection::{LastSelection, SelectionKey, SelectionStore};
use tauri::State;

pub struct SelectionState(pub SelectionStore);

impl SelectionState {
    pub fn new(path: PathBuf) -> Self {
        Self(SelectionStore::new(path))
    }
}

#[tauri::command]
pub fn get_last_selection(state: State<'_, SelectionState>) -> LastSelection {
    state.0.load()
}

#[tauri::command]
pub fn set_last_selection(
    state: State<'_, SelectionState>,
    key: SelectionKey,
    id: Option<String>,
) -> Result<(), Failure> {
    state.0.set(key, id)
}
