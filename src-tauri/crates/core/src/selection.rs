//! Last opened organization and project, remembered per device.
//! Port of `LastSelectionStore` (`last_org_id`, `last_project_id`).

use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::failure::Failure;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "selection.ts")]
pub struct LastSelection {
    pub organization_id: Option<String>,
    pub project_id: Option<String>,
}

#[derive(Debug, Clone, Copy, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "selection.ts")]
pub enum SelectionKey {
    Organization,
    Project,
}

pub struct SelectionStore {
    path: PathBuf,
}

/// Ids are UUIDs; anything else is refused so the file cannot grow without bound.
fn valid_id(id: &str) -> bool {
    id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

impl SelectionStore {
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self { path: path.into() }
    }

    /// A missing or unreadable file means nothing is remembered.
    pub fn load(&self) -> LastSelection {
        fs::read_to_string(&self.path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    pub fn set(&self, key: SelectionKey, id: Option<String>) -> Result<(), Failure> {
        if id.as_deref().is_some_and(|id| !valid_id(id)) {
            return Err(Failure::Validation("That is not a valid id.".into()));
        }
        let mut current = self.load();
        match key {
            SelectionKey::Organization => current.organization_id = id,
            SelectionKey::Project => current.project_id = id,
        }
        let storage = || Failure::Storage("Could not save your last selection.".into());
        if let Some(dir) = self.path.parent() {
            fs::create_dir_all(dir).map_err(|_| storage())?;
        }
        let tmp = self.path.with_extension("json.tmp");
        fs::write(
            &tmp,
            serde_json::to_string(&current).map_err(|_| storage())?,
        )
        .map_err(|_| storage())?;
        fs::rename(&tmp, &self.path).map_err(|_| storage())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remembers_each_key_and_clears_with_none() {
        let dir = tempfile::tempdir().unwrap();
        let store = SelectionStore::new(dir.path().join("selection.json"));
        assert_eq!(store.load(), LastSelection::default());
        store
            .set(SelectionKey::Organization, Some("0a1b-2c".into()))
            .unwrap();
        store
            .set(SelectionKey::Project, Some("p-1".into()))
            .unwrap();
        let loaded = SelectionStore::new(dir.path().join("selection.json")).load();
        assert_eq!(loaded.organization_id.as_deref(), Some("0a1b-2c"));
        assert_eq!(loaded.project_id.as_deref(), Some("p-1"));
        store.set(SelectionKey::Project, None).unwrap();
        assert_eq!(store.load().project_id, None);
        assert_eq!(store.load().organization_id.as_deref(), Some("0a1b-2c"));
    }

    #[test]
    fn refuses_odd_ids_and_survives_a_damaged_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("selection.json");
        let store = SelectionStore::new(&path);
        assert!(
            store
                .set(SelectionKey::Organization, Some("../../x".into()))
                .is_err()
        );
        assert!(
            store
                .set(SelectionKey::Organization, Some("a".repeat(65)))
                .is_err()
        );
        fs::write(&path, "{not json").unwrap();
        assert_eq!(store.load(), LastSelection::default());
    }
}
