//! Notes of an update that is about to be installed, kept over the restart so the new version can show
//! them once.

use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::failure::Failure;

/// Far above any real change log section; the notes come from the release endpoint.
const MAX_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "release_notes.ts")]
pub struct ReleaseNotes {
    pub version: String,
    /// Markdown, as in the change log.
    pub notes: String,
}

pub struct ReleaseNotesStore {
    path: PathBuf,
}

impl ReleaseNotesStore {
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self { path: path.into() }
    }

    /// The kept notes, only if `running` is the version they are for: an update that was cancelled or
    /// failed leaves notes for a version that is not installed. A damaged file means nothing is kept.
    pub fn load_for(&self, running: &str) -> Option<ReleaseNotes> {
        let text = fs::read_to_string(&self.path).ok()?;
        serde_json::from_str::<ReleaseNotes>(&text)
            .ok()
            .filter(|kept| kept.version == running)
    }

    pub fn save(&self, notes: &ReleaseNotes) -> Result<(), Failure> {
        if notes.notes.len() > MAX_BYTES {
            return Err(Failure::Validation(
                "The release notes are too long.".into(),
            ));
        }
        let storage = || Failure::Storage("Could not save the release notes.".into());
        if let Some(dir) = self.path.parent() {
            fs::create_dir_all(dir).map_err(|_| storage())?;
        }
        let tmp = self.path.with_extension("json.tmp");
        fs::write(&tmp, serde_json::to_string(notes).map_err(|_| storage())?)
            .map_err(|_| storage())?;
        fs::rename(&tmp, &self.path).map_err(|_| storage())
    }

    /// The user has read them. Fine when there is nothing to forget.
    pub fn clear(&self) -> Result<(), Failure> {
        match fs::remove_file(&self.path) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(Failure::Storage(
                "Could not close the release notes for good.".into(),
            )),
            _ => Ok(()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn notes(text: &str) -> ReleaseNotes {
        ReleaseNotes {
            version: "3.0.2".into(),
            notes: text.into(),
        }
    }

    #[test]
    fn shows_the_notes_only_to_their_version_and_until_cleared() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("release_notes.json");
        let store = ReleaseNotesStore::new(&path);
        assert_eq!(store.load_for("3.0.2"), None);
        store.save(&notes("### Changes")).unwrap();
        assert_eq!(store.load_for("3.0.1"), None);
        let restarted = ReleaseNotesStore::new(&path);
        assert_eq!(restarted.load_for("3.0.2"), Some(notes("### Changes")));
        restarted.clear().unwrap();
        assert_eq!(restarted.load_for("3.0.2"), None);
        restarted.clear().unwrap();
    }

    #[test]
    fn refuses_huge_notes_and_survives_a_damaged_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("release_notes.json");
        let store = ReleaseNotesStore::new(&path);
        assert!(store.save(&notes(&"a".repeat(MAX_BYTES + 1))).is_err());
        fs::write(&path, "{not json").unwrap();
        assert_eq!(store.load_for("3.0.2"), None);
    }
}
