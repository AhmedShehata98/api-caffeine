//! Unsaved request edits kept on this device when access to a project is lost.
//! Port of `RequestDraftRecovery` (`draft:requests`). Drafts stay in a local file and never go to
//! Supabase; secrets are not special-cased, as in the Flutter app.

use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::failure::Failure;
use crate::request::HttpRequestDraft;

/// More than this is refused, so the file cannot grow without bound.
const MAX_DRAFTS: usize = 200;
const MAX_BYTES: usize = 16 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "drafts.ts")]
pub struct RecoveredDraft {
    pub name: String,
    pub draft: HttpRequestDraft,
}

pub struct DraftStore {
    path: PathBuf,
}

impl DraftStore {
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self { path: path.into() }
    }

    /// A missing or unreadable file means no drafts: never crash on it.
    pub fn pending(&self) -> Vec<RecoveredDraft> {
        fs::read_to_string(&self.path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    /// Adds drafts after the ones never restored. Returns how many were stored.
    pub fn save(&self, drafts: Vec<RecoveredDraft>) -> Result<usize, Failure> {
        if drafts.is_empty() {
            return Ok(0);
        }
        let count = drafts.len();
        let mut all = self.pending();
        all.extend(drafts);
        if all.len() > MAX_DRAFTS {
            return Err(Failure::ResourceLimit(
                "Too many unsaved requests are kept on this device.".into(),
            ));
        }
        self.write(&all)?;
        Ok(count)
    }

    pub fn clear(&self) -> Result<(), Failure> {
        match fs::remove_file(&self.path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(_) => Err(storage()),
        }
    }

    fn write(&self, drafts: &[RecoveredDraft]) -> Result<(), Failure> {
        let text = serde_json::to_string(drafts).map_err(|_| storage())?;
        if text.len() > MAX_BYTES {
            return Err(Failure::ResourceLimit(
                "Too many unsaved requests are kept on this device.".into(),
            ));
        }
        if let Some(dir) = self.path.parent() {
            fs::create_dir_all(dir).map_err(|_| storage())?;
        }
        let tmp = self.path.with_extension("json.tmp");
        fs::write(&tmp, text).map_err(|_| storage())?;
        fs::rename(&tmp, &self.path).map_err(|_| storage())
    }
}

fn storage() -> Failure {
    Failure::Storage("Could not keep your unsaved requests on this device.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn draft(name: &str, url: &str) -> RecoveredDraft {
        RecoveredDraft {
            name: name.into(),
            draft: HttpRequestDraft {
                url: url.into(),
                ..Default::default()
            },
        }
    }

    #[test]
    fn keeps_earlier_drafts_and_clears() {
        let dir = tempfile::tempdir().unwrap();
        let store = DraftStore::new(dir.path().join("drafts.json"));
        assert!(store.pending().is_empty());
        assert_eq!(store.save(vec![]).unwrap(), 0);
        assert_eq!(store.save(vec![draft("A", "http://a")]).unwrap(), 1);
        assert_eq!(
            store
                .save(vec![draft("B", "http://b"), draft("C", "http://c")])
                .unwrap(),
            2
        );
        let names: Vec<_> = store.pending().into_iter().map(|d| d.name).collect();
        assert_eq!(names, ["A", "B", "C"]);
        store.clear().unwrap();
        store.clear().unwrap();
        assert!(store.pending().is_empty());
    }

    #[test]
    fn an_unreadable_file_means_no_drafts() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("drafts.json");
        fs::write(&path, "not json").unwrap();
        let store = DraftStore::new(&path);
        assert!(store.pending().is_empty());
        // The next save replaces it.
        assert_eq!(store.save(vec![draft("A", "http://a")]).unwrap(), 1);
        assert_eq!(store.pending().len(), 1);
    }

    #[test]
    fn refuses_more_than_the_limit() {
        let dir = tempfile::tempdir().unwrap();
        let store = DraftStore::new(dir.path().join("drafts.json"));
        let many = (0..=MAX_DRAFTS)
            .map(|i| draft("x", &format!("http://{i}")))
            .collect();
        assert!(matches!(store.save(many), Err(Failure::ResourceLimit(_))));
    }
}
