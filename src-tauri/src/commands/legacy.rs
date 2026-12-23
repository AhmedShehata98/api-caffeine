//! The first-run import of the Flutter app's data. It runs once at start, before the
//! stores it fills are first read; the webview only asks what it did.

use std::path::PathBuf;
use std::sync::Mutex;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::legacy_import::{self, ImportReport, OldSecureStorage, Targets};
use api_caffeine_core::mcp::preferences::PreferenceStore;
use api_caffeine_core::secrets::SecretStore;
use api_caffeine_core::selection::SelectionStore;
use api_caffeine_core::settings::SettingsStore;
use tauri::State;

pub struct LegacyState {
    marker: PathBuf,
    report: Mutex<ImportReport>,
}

impl LegacyState {
    /// Reads the old profile once. `dir` is the new app's data folder.
    pub fn import(dir: &std::path::Path, secrets: &dyn SecretStore) -> Self {
        let marker = dir.join("legacy_import.json");
        let settings = SettingsStore::new(dir.join("settings.json"));
        let lab = PreferenceStore::new(dir.join("mcp_lab.json"));
        let selection = SelectionStore::new(dir.join("selection.json"));
        let targets = Targets {
            settings: &settings,
            lab: &lab,
            selection: &selection,
            secrets,
            marker: &marker,
        };
        let old = legacy_import::old_profile_dir();
        #[cfg(windows)]
        let secure = OldSecureStorage(api_caffeine_core::secrets::Dpapi);
        #[cfg(not(windows))]
        let secure = OldSecureStorage(Unreadable);
        let report = legacy_import::run(old.as_deref(), &secure, &targets);
        Self {
            marker,
            report: Mutex::new(report),
        }
    }
}

/// Other systems keep the old secrets in the Keychain or libsecret, which is not read yet.
#[cfg(not(windows))]
struct Unreadable;

#[cfg(not(windows))]
impl api_caffeine_core::secrets::Sealer for Unreadable {
    fn seal(&self, plain: &[u8]) -> Result<Vec<u8>, Failure> {
        Ok(plain.to_vec())
    }
    fn open(&self, _: &[u8]) -> Result<Vec<u8>, Failure> {
        Err(Failure::Storage("Not supported on this system.".into()))
    }
}

/// What the import did, until the user has seen it. Null: nothing to tell.
#[tauri::command]
pub fn legacy_import_report(state: State<'_, LegacyState>) -> Option<ImportReport> {
    let report = state.report.lock().unwrap_or_else(|e| e.into_inner());
    report.worth_showing().then(|| report.clone())
}

/// The user has read the report; it is not shown again, and its drafts are dropped.
#[tauri::command]
pub fn legacy_import_acknowledge(state: State<'_, LegacyState>) -> Result<(), Failure> {
    let mut report = state.report.lock().unwrap_or_else(|e| e.into_inner());
    legacy_import::acknowledge(&state.marker)?;
    report.acknowledged = true;
    report.drafts.clear();
    Ok(())
}
