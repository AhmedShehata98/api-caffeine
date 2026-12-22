//! First-run import of what the Flutter app (v2.0) kept on this device.
//!
//! Rules (migration/DECISIONS.md D5, D11, D17, D23):
//! - the old files are only read, never moved, changed or deleted: they are the rollback;
//! - nothing already set in the new app is overwritten;
//! - the marker is written last, so a crash halfway repeats the import safely;
//! - an unreadable or damaged item is skipped and reported by name, never by value;
//! - the Supabase session is not imported (users sign in once); an anonymous one is only
//!   noticed, so the user can be told to sign up in the old app first.
//!
//! Old layout (Windows): one folder holding `shared_preferences.json` (`flutter.` keys) and
//! `flutter_secure_storage.dat` (one JSON map sealed with DPAPI, as written by the plugin).

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use base64::{Engine, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use ts_rs::TS;

use crate::environment_secrets::valid_environment_id as valid_id;
use crate::failure::Failure;
use crate::mcp::preferences::{LabPreferencesPatch, PreferenceStore};
use crate::mcp::trust::Record;
use crate::secrets::{Sealer, SecretStore};
use crate::selection::{SelectionKey, SelectionStore};
use crate::settings::{AppSettings, SettingsStore};

const MARKER_VERSION: u32 = 1;
const SECURE_FILE: &str = "flutter_secure_storage.dat";
const PREFERENCES_FILE: &str = "shared_preferences.json";
/// A preferences file bigger than this is not read (the real one is a few KB).
const MAX_PREFERENCES_BYTES: u64 = 32 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "legacy.ts")]
pub enum Outcome {
    /// Something was copied over.
    Imported,
    /// There was an old profile, but nothing in it to copy.
    NothingToImport,
    /// No old profile on this device (or this system is not supported yet).
    NoOldProfile,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "legacy.ts")]
pub struct Skipped {
    /// What could not be carried over, in words. Never a value.
    pub item: String,
    pub reason: String,
}

/// A request the old app kept after losing access to a project. The row is Supabase's shape;
/// the webview turns it into a draft.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "legacy.ts")]
pub struct LegacyDraft {
    pub name: String,
    #[ts(type = "Record<string, unknown>")]
    pub row: Map<String, Value>,
}

/// What the import did. Counts and names only: nothing here is a secret.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, export_to = "legacy.ts")]
pub struct ImportReport {
    pub outcome: Outcome,
    pub settings: bool,
    #[ts(type = "number")]
    pub lab_preferences: usize,
    #[ts(type = "number")]
    pub selection: usize,
    #[ts(type = "number")]
    pub environment_secrets: usize,
    #[ts(type = "number")]
    pub server_secrets: usize,
    #[ts(type = "number")]
    pub launch_approvals: usize,
    pub skipped: Vec<Skipped>,
    /// The old app was signed in as a guest: that work is not reachable from here.
    pub guest_session: bool,
    pub drafts: Vec<LegacyDraft>,
    /// The user has seen this report.
    pub acknowledged: bool,
}

impl Default for ImportReport {
    fn default() -> Self {
        Self {
            outcome: Outcome::NoOldProfile,
            settings: false,
            lab_preferences: 0,
            selection: 0,
            environment_secrets: 0,
            server_secrets: 0,
            launch_approvals: 0,
            skipped: Vec::new(),
            guest_session: false,
            drafts: Vec::new(),
            acknowledged: false,
        }
    }
}

impl ImportReport {
    fn copied(&self) -> bool {
        self.settings
            || self.lab_preferences
                + self.selection
                + self.environment_secrets
                + self.server_secrets
                + self.launch_approvals
                + self.drafts.len()
                > 0
    }

    /// Whether the user has anything to read.
    pub fn worth_showing(&self) -> bool {
        !self.acknowledged && (self.copied() || self.guest_session || !self.skipped.is_empty())
    }

    fn skip(&mut self, item: impl Into<String>, reason: impl Into<String>) {
        self.skipped.push(Skipped {
            item: item.into(),
            reason: reason.into(),
        });
    }
}

#[derive(Serialize, Deserialize)]
struct Marker {
    version: u32,
    report: ImportReport,
}

/// Reads the old app's secure storage. Windows seals one JSON map with DPAPI.
pub struct OldSecureStorage<S: Sealer>(pub S);

impl<S: Sealer> OldSecureStorage<S> {
    /// `Ok(None)`: there is no file. `Err`: there is one and it could not be read.
    fn read(&self, dir: &Path) -> Result<Option<BTreeMap<String, String>>, &'static str> {
        let bytes = match fs::read(dir.join(SECURE_FILE)) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(_) => return Err("the file could not be opened"),
        };
        let plain = self
            .0
            .open(&bytes)
            .map_err(|_| "it could not be decrypted for this user")?;
        let map: Map<String, Value> =
            serde_json::from_slice(&plain).map_err(|_| "its content is damaged")?;
        Ok(Some(
            map.into_iter()
                .filter_map(|(key, value)| Some((key, value.as_str()?.to_owned())))
                .collect(),
        ))
    }
}

/// Where the new app keeps what the importer fills.
pub struct Targets<'a> {
    pub settings: &'a SettingsStore,
    pub lab: &'a PreferenceStore,
    pub selection: &'a SelectionStore,
    pub secrets: &'a dyn SecretStore,
    /// The marker file, written last.
    pub marker: &'a Path,
}

/// The marker's report, or `None` when the import has not run (or the marker is damaged,
/// which runs it again: it is safe to repeat).
pub fn recorded(marker: &Path) -> Option<ImportReport> {
    let text = fs::read_to_string(marker).ok()?;
    let marker: Marker = serde_json::from_str(&text).ok()?;
    (marker.version == MARKER_VERSION).then_some(marker.report)
}

fn write_marker(path: &Path, report: &ImportReport) -> Result<(), Failure> {
    let storage = || Failure::Storage("Could not record the import on this device.".into());
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|_| storage())?;
    }
    let text = serde_json::to_string(&Marker {
        version: MARKER_VERSION,
        report: report.clone(),
    })
    .map_err(|_| storage())?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, text).map_err(|_| storage())?;
    fs::rename(&tmp, path).map_err(|_| storage())
}

/// Marks the report as read and drops the drafts it carried.
pub fn acknowledge(marker: &Path) -> Result<(), Failure> {
    let Some(mut report) = recorded(marker) else {
        return Ok(());
    };
    report.acknowledged = true;
    report.drafts.clear();
    write_marker(marker, &report)
}

/// Runs once. A later start returns the recorded report without reading the old files again.
pub fn run<S: Sealer>(
    old_dir: Option<&Path>,
    secure: &OldSecureStorage<S>,
    targets: &Targets,
) -> ImportReport {
    if let Some(done) = recorded(targets.marker) {
        return done;
    }
    let mut report = ImportReport::default();
    let Some(dir) = old_dir.filter(|dir| dir.is_dir()) else {
        // Nothing to read, and nothing to remember: a profile that appears later is imported.
        return report;
    };
    let prefs = read_preferences(dir, &mut report);
    let secrets = read_secure(secure, dir, &mut report);
    if prefs.is_none() && secrets.is_none() && report.skipped.is_empty() {
        return report;
    }
    report.outcome = Outcome::NothingToImport;
    if let Some(prefs) = &prefs {
        import_settings(prefs, targets, &mut report);
        import_lab(prefs, targets, &mut report);
        import_selection(prefs, targets, &mut report);
        import_drafts(prefs, &mut report);
        report.guest_session = was_guest(prefs);
    }
    import_secrets(prefs.as_ref(), secrets.as_ref(), targets, &mut report);
    if report.copied() {
        report.outcome = Outcome::Imported;
    }
    // A marker that cannot be written only means the import runs again next time.
    let _ = write_marker(targets.marker, &report);
    report
}

fn read_preferences(dir: &Path, report: &mut ImportReport) -> Option<Map<String, Value>> {
    let path = dir.join(PREFERENCES_FILE);
    match fs::metadata(&path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return None,
        Err(_) => {
            report.skip("saved settings", "the file could not be opened");
            return None;
        }
        Ok(meta) if meta.len() > MAX_PREFERENCES_BYTES => {
            report.skip("saved settings", "the file is too large");
            return None;
        }
        Ok(_) => {}
    }
    match fs::read_to_string(&path)
        .ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok())
    {
        Some(Value::Object(map)) => Some(map),
        _ => {
            report.skip("saved settings", "the file is damaged");
            None
        }
    }
}

fn read_secure<S: Sealer>(
    secure: &OldSecureStorage<S>,
    dir: &Path,
    report: &mut ImportReport,
) -> Option<BTreeMap<String, String>> {
    let old_format = fs::read_dir(dir)
        .map(|entries| {
            entries
                .flatten()
                .any(|e| e.path().extension().is_some_and(|x| x == "secure"))
        })
        .unwrap_or(false);
    if old_format {
        report.skip(
            "secrets in the older storage format",
            "this version of the old app wrote a format that is not read; open the old app once to update it, then reinstall",
        );
    }
    match secure.read(dir) {
        Ok(found) => found,
        Err(reason) => {
            report.skip("saved secrets", reason);
            None
        }
    }
}

fn pref<'a>(prefs: &'a Map<String, Value>, key: &str) -> Option<&'a Value> {
    prefs.get(&format!("flutter.{key}"))
}

fn import_settings(prefs: &Map<String, Value>, targets: &Targets, report: &mut ImportReport) {
    let keys = [
        ("themeMode", "settings.themeMode"),
        ("timeoutSeconds", "settings.timeoutSeconds"),
        ("followRedirects", "settings.followRedirects"),
        ("stackedLayout", "settings.stackedLayout"),
        ("proxyUrl", "settings.proxyUrl"),
    ];
    let found: Map<String, Value> = keys
        .iter()
        .filter_map(|(name, key)| Some(((*name).to_owned(), pref(prefs, key)?.clone())))
        .collect();
    if found.is_empty() || targets.settings.path().exists() {
        return;
    }
    let settings = AppSettings::from_value(&Value::Object(found));
    match targets.settings.update(settings) {
        Ok(_) => report.settings = true,
        Err(failure) => report.skip("request settings", failure.message().to_owned()),
    }
}

fn import_lab(prefs: &Map<String, Value>, targets: &Targets, report: &mut ImportReport) {
    let patch = LabPreferencesPatch {
        monitor_pinned: pref(prefs, "mcp-lab.monitor-pinned.v1").and_then(Value::as_bool),
        confirm_destructive_tools: pref(prefs, "mcp-lab.confirm-destructive-tools.v1")
            .and_then(Value::as_bool),
        sidebar_ratio: pref(prefs, "mcp-lab.sidebar-ratio.v1").and_then(Value::as_f64),
        raw_tool_editor: pref(prefs, "mcp-lab.tool-editor-json.v1").and_then(Value::as_bool),
    };
    let count = [
        patch.monitor_pinned.is_some(),
        patch.confirm_destructive_tools.is_some(),
        patch.sidebar_ratio.is_some(),
        patch.raw_tool_editor.is_some(),
    ]
    .into_iter()
    .filter(|set| *set)
    .count();
    if count == 0 || targets.lab.path().exists() {
        return;
    }
    match targets.lab.update(patch) {
        Ok(_) => report.lab_preferences = count,
        Err(failure) => report.skip("MCP Lab preferences", failure.message().to_owned()),
    }
}

fn import_selection(prefs: &Map<String, Value>, targets: &Targets, report: &mut ImportReport) {
    if targets.selection.load() != Default::default() {
        return;
    }
    for (key, which) in [
        ("last_org_id", SelectionKey::Organization),
        ("last_project_id", SelectionKey::Project),
    ] {
        let Some(id) = pref(prefs, key).and_then(Value::as_str) else {
            continue;
        };
        match targets.selection.set(which, Some(id.to_owned())) {
            Ok(()) => report.selection += 1,
            Err(_) => report.skip(
                "last opened organization or project",
                "the saved id is not valid",
            ),
        }
    }
}

fn import_drafts(prefs: &Map<String, Value>, report: &mut ImportReport) {
    let Some(text) = pref(prefs, "draft:requests").and_then(Value::as_str) else {
        return;
    };
    let Ok(Value::Array(items)) = serde_json::from_str::<Value>(text) else {
        report.skip("unsaved requests", "the saved list is damaged");
        return;
    };
    for item in items {
        let name = item.get("name").and_then(Value::as_str);
        let row = item.get("row").and_then(Value::as_object);
        match (name, row) {
            (Some(name), Some(row)) => report.drafts.push(LegacyDraft {
                name: name.to_owned(),
                row: row.clone(),
            }),
            _ => report.skip("an unsaved request", "its saved form is damaged"),
        }
    }
}

/// An anonymous Supabase session sits under `sb-<ref>-auth-token`. Only the flag is read.
fn was_guest(prefs: &Map<String, Value>) -> bool {
    prefs
        .iter()
        .filter(|(key, _)| key.starts_with("flutter.sb-") && key.ends_with("-auth-token"))
        .filter_map(|(_, value)| serde_json::from_str::<Value>(value.as_str()?).ok())
        .any(|session| {
            session
                .pointer("/user/is_anonymous")
                .and_then(Value::as_bool)
                .unwrap_or(false)
        })
}

/// A device key, and the secrets and approvals that depend on it. Existing values stay.
fn import_secrets(
    prefs: Option<&Map<String, Value>>,
    secure: Option<&BTreeMap<String, String>>,
    targets: &Targets,
    report: &mut ImportReport,
) {
    let put = |key: &str, value: &str, report: &mut ImportReport| -> Option<bool> {
        match targets.secrets.get(key) {
            Ok(Some(_)) => Some(false),
            Ok(None) => match targets.secrets.set(key, value) {
                Ok(()) => Some(true),
                Err(_) => {
                    report.skip("a secret", "this device refused to store it");
                    None
                }
            },
            Err(_) => {
                report.skip("a secret", "this device's secret store could not be read");
                None
            }
        }
    };
    let mut users_with_key: Vec<String> = Vec::new();
    for (key, value) in secure.into_iter().flatten() {
        if let Some(id) = key.strip_prefix("environment-secrets:") {
            if valid_id(id) && is_string_map(value) {
                if put(key, value, report) == Some(true) {
                    report.environment_secrets += 1;
                }
            } else {
                report.skip("environment secrets", "one saved entry is damaged");
            }
        } else if let Some(rest) = key.strip_prefix("mcp-server-secrets:") {
            let valid = rest
                .split_once(':')
                .is_some_and(|(u, s)| valid_id(u) && valid_id(s));
            if valid && is_string_map(value) {
                if put(key, value, report) == Some(true) {
                    report.server_secrets += 1;
                }
            } else {
                report.skip("MCP server secrets", "one saved entry is damaged");
            }
        } else if let Some(user) = key.strip_prefix("mcp-trust-key:") {
            let good_key = STANDARD.decode(value).is_ok_and(|bytes| bytes.len() == 32);
            if valid_id(user) && good_key {
                users_with_key.push(user.to_owned());
                put(key, value, report);
            } else {
                report.skip("launch approvals", "the device key is damaged");
            }
        }
    }
    // An approval record is worthless without its device key.
    for (key, value) in prefs.into_iter().flatten() {
        let Some(rest) = key.strip_prefix("flutter.mcp-trust:") else {
            continue;
        };
        let Some(text) = value.as_str() else { continue };
        let Some((user, server)) = rest.split_once(':') else {
            continue;
        };
        if !valid_id(user) || !valid_id(server) {
            continue;
        }
        let has_key = users_with_key.iter().any(|u| u == user)
            || targets
                .secrets
                .get(&format!("mcp-trust-key:{user}"))
                .ok()
                .flatten()
                .is_some();
        if !has_key || Record::parse(text).is_none() {
            report.skip(
                "a launch approval",
                "it cannot be checked, so the server asks again",
            );
            continue;
        }
        if put(&format!("mcp-trust:{user}:{server}"), text, report) == Some(true) {
            report.launch_approvals += 1;
        }
    }
}

fn is_string_map(text: &str) -> bool {
    serde_json::from_str::<BTreeMap<String, String>>(text).is_ok()
}

/// The folder the old app used on this system, when it is one this build can read.
pub fn old_profile_dir() -> Option<PathBuf> {
    // Lets a debug run read a copy, so a test never touches the real profile.
    #[cfg(debug_assertions)]
    if let Some(dir) = std::env::var_os("API_CAFFEINE_OLD_PROFILE") {
        return Some(PathBuf::from(dir));
    }
    #[cfg(windows)]
    {
        let appdata = std::env::var_os("APPDATA")?;
        Some(
            PathBuf::from(appdata)
                .join("com.example")
                .join("API Caffeine"),
        )
    }
    #[cfg(not(windows))]
    {
        None
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;
    use std::sync::Mutex;

    use serde_json::json;

    use super::*;

    /// Not secure: lets the file logic run on every OS.
    struct Reverse;
    impl Sealer for Reverse {
        fn seal(&self, plain: &[u8]) -> Result<Vec<u8>, Failure> {
            Ok(plain.iter().rev().copied().collect())
        }
        fn open(&self, sealed: &[u8]) -> Result<Vec<u8>, Failure> {
            Ok(sealed.iter().rev().copied().collect())
        }
    }

    /// Never opens anything, as a profile of another user would behave.
    struct Locked;
    impl Sealer for Locked {
        fn seal(&self, plain: &[u8]) -> Result<Vec<u8>, Failure> {
            Ok(plain.to_vec())
        }
        fn open(&self, _: &[u8]) -> Result<Vec<u8>, Failure> {
            Err(Failure::Storage("no".into()))
        }
    }

    #[derive(Default)]
    struct Memory(Mutex<HashMap<String, String>>);
    impl SecretStore for Memory {
        fn get(&self, key: &str) -> Result<Option<String>, Failure> {
            Ok(self.0.lock().unwrap().get(key).cloned())
        }
        fn set(&self, key: &str, value: &str) -> Result<(), Failure> {
            self.0.lock().unwrap().insert(key.into(), value.into());
            Ok(())
        }
        fn remove(&self, key: &str) -> Result<(), Failure> {
            self.0.lock().unwrap().remove(key);
            Ok(())
        }
    }

    const USER: &str = "11111111-1111-1111-1111-111111111111";
    const SERVER: &str = "22222222-2222-2222-2222-222222222222";
    const ENV: &str = "33333333-3333-3333-3333-333333333333";
    const CANARY: &str = "canary-value-9f3";

    fn record() -> String {
        let digest = "ab".repeat(32);
        json!({"version": 1, "fields": {
            "command": digest, "executable": digest, "cwd": digest, "args": digest
        }})
        .to_string()
    }

    fn device_key() -> String {
        STANDARD.encode([7u8; 32])
    }

    struct World {
        old: tempfile::TempDir,
        new: tempfile::TempDir,
        secrets: Memory,
    }

    impl World {
        fn new() -> World {
            World {
                old: tempfile::tempdir().unwrap(),
                new: tempfile::tempdir().unwrap(),
                secrets: Memory::default(),
            }
        }

        fn old_prefs(&self, prefs: Value) {
            fs::write(self.old.path().join(PREFERENCES_FILE), prefs.to_string()).unwrap();
        }

        fn old_secure(&self, map: Value) {
            let sealed = Reverse.seal(map.to_string().as_bytes()).unwrap();
            fs::write(self.old.path().join(SECURE_FILE), sealed).unwrap();
        }

        fn run_with<S: Sealer>(&self, sealer: S) -> ImportReport {
            let settings = SettingsStore::new(self.new.path().join("settings.json"));
            let lab = PreferenceStore::new(self.new.path().join("mcp_lab.json"));
            let selection = SelectionStore::new(self.new.path().join("selection.json"));
            let marker = self.new.path().join("legacy_import.json");
            run(
                Some(self.old.path()),
                &OldSecureStorage(sealer),
                &Targets {
                    settings: &settings,
                    lab: &lab,
                    selection: &selection,
                    secrets: &self.secrets,
                    marker: &marker,
                },
            )
        }

        fn run(&self) -> ImportReport {
            self.run_with(Reverse)
        }

        fn stored(&self, key: &str) -> Option<String> {
            self.secrets.get(key).unwrap()
        }
    }

    fn full_profile(world: &World) {
        world.old_prefs(json!({
            "flutter.settings.themeMode": "light",
            "flutter.settings.timeoutSeconds": 45,
            "flutter.settings.followRedirects": false,
            "flutter.settings.stackedLayout": false,
            "flutter.settings.proxyUrl": "http://proxy.local:8080",
            "flutter.mcp-lab.monitor-pinned.v1": true,
            "flutter.mcp-lab.confirm-destructive-tools.v1": false,
            "flutter.mcp-lab.sidebar-ratio.v1": 0.9,
            "flutter.mcp-lab.tool-editor-json.v1": true,
            "flutter.last_org_id": USER,
            "flutter.last_project_id": SERVER,
            "flutter.draft:requests": json!([{"name": "Draft", "row": {"method": "GET", "url": "https://x.test"}}]).to_string(),
            format!("flutter.mcp-trust:{USER}:{SERVER}"): record(),
            "flutter.sb-abc-auth-token": json!({"access_token": "t", "user": {"id": USER, "is_anonymous": false}}).to_string(),
        }));
        world.old_secure(json!({
            format!("environment-secrets:{ENV}"): json!({"TOKEN": CANARY}).to_string(),
            format!("mcp-server-secrets:{USER}:{SERVER}"): json!({"env.API": CANARY}).to_string(),
            format!("mcp-trust-key:{USER}"): device_key(),
            "something-else": "ignored",
        }));
    }

    #[test]
    fn a_full_profile_is_carried_over() {
        let world = World::new();
        full_profile(&world);
        let report = world.run();

        assert_eq!(report.outcome, Outcome::Imported);
        assert!(report.settings);
        assert_eq!(report.lab_preferences, 4);
        assert_eq!(report.selection, 2);
        assert_eq!(report.environment_secrets, 1);
        assert_eq!(report.server_secrets, 1);
        assert_eq!(report.launch_approvals, 1);
        assert_eq!(report.drafts.len(), 1);
        assert!(!report.guest_session);
        assert!(report.skipped.is_empty(), "{:?}", report.skipped);

        let settings = SettingsStore::new(world.new.path().join("settings.json")).load();
        assert_eq!(settings.timeout_seconds, 45);
        assert!(!settings.follow_redirects);
        assert!(!settings.stacked_layout);
        assert_eq!(
            settings.proxy_url.as_deref(),
            Some("http://proxy.local:8080")
        );
        let lab = PreferenceStore::new(world.new.path().join("mcp_lab.json")).load();
        assert!(lab.monitor_pinned && lab.raw_tool_editor && !lab.confirm_destructive_tools);
        assert!((lab.sidebar_ratio - 0.55).abs() < f64::EPSILON, "clamped");
        let selection = SelectionStore::new(world.new.path().join("selection.json")).load();
        assert_eq!(selection.project_id.as_deref(), Some(SERVER));
        assert!(
            world
                .stored(&format!("environment-secrets:{ENV}"))
                .is_some()
        );
        assert_eq!(
            world.stored(&format!("mcp-trust-key:{USER}")),
            Some(device_key())
        );
        assert_eq!(
            world.stored(&format!("mcp-trust:{USER}:{SERVER}")),
            Some(record())
        );
        assert!(world.stored("something-else").is_none());
        // The session is never copied.
        assert!(!report_text(&report).contains("access_token"));
    }

    fn report_text(report: &ImportReport) -> String {
        serde_json::to_string(report).unwrap()
    }

    #[test]
    fn the_report_never_holds_a_secret() {
        let world = World::new();
        full_profile(&world);
        let text = report_text(&world.run());
        assert!(!text.contains(CANARY));
        assert!(!text.contains(&device_key()));
    }

    #[test]
    fn a_second_run_changes_nothing_and_does_not_read_the_old_files() {
        let world = World::new();
        full_profile(&world);
        let first = world.run();
        fs::remove_file(world.old.path().join(PREFERENCES_FILE)).unwrap();
        let second = world.run();
        assert_eq!(first, second);
    }

    #[test]
    fn a_crash_before_the_marker_repeats_without_overwriting() {
        let world = World::new();
        full_profile(&world);
        world.run();
        // The user changed a value in the new app, then the marker was lost.
        world
            .secrets
            .set(&format!("environment-secrets:{ENV}"), r#"{"TOKEN":"new"}"#)
            .unwrap();
        SettingsStore::new(world.new.path().join("settings.json"))
            .update(AppSettings {
                timeout_seconds: 99,
                ..AppSettings::default()
            })
            .unwrap();
        fs::remove_file(world.new.path().join("legacy_import.json")).unwrap();
        let again = world.run();
        assert_eq!(
            world
                .stored(&format!("environment-secrets:{ENV}"))
                .as_deref(),
            Some(r#"{"TOKEN":"new"}"#)
        );
        assert_eq!(
            SettingsStore::new(world.new.path().join("settings.json"))
                .load()
                .timeout_seconds,
            99
        );
        assert!(!again.settings);
        assert_eq!(again.environment_secrets, 0);
    }

    #[test]
    fn the_old_files_are_left_as_they_were() {
        let world = World::new();
        full_profile(&world);
        let before = (
            fs::read(world.old.path().join(PREFERENCES_FILE)).unwrap(),
            fs::read(world.old.path().join(SECURE_FILE)).unwrap(),
        );
        world.run();
        assert_eq!(
            fs::read(world.old.path().join(PREFERENCES_FILE)).unwrap(),
            before.0
        );
        assert_eq!(
            fs::read(world.old.path().join(SECURE_FILE)).unwrap(),
            before.1
        );
        assert_eq!(fs::read_dir(world.old.path()).unwrap().count(), 2);
    }

    #[test]
    fn an_empty_profile_has_nothing_to_import() {
        let world = World::new();
        let report = world.run();
        assert_eq!(report.outcome, Outcome::NoOldProfile);
        assert!(!report.worth_showing());
        assert!(!world.new.path().join("legacy_import.json").exists());
    }

    #[test]
    fn a_profile_with_empty_files_is_marked_done() {
        let world = World::new();
        world.old_prefs(json!({"flutter.unrelated": 1}));
        let report = world.run();
        assert_eq!(report.outcome, Outcome::NothingToImport);
        assert!(!report.worth_showing());
        assert!(world.new.path().join("legacy_import.json").exists());
    }

    #[test]
    fn a_missing_old_folder_is_not_an_error() {
        let world = World::new();
        let settings = SettingsStore::new(world.new.path().join("settings.json"));
        let lab = PreferenceStore::new(world.new.path().join("mcp_lab.json"));
        let selection = SelectionStore::new(world.new.path().join("selection.json"));
        let marker = world.new.path().join("legacy_import.json");
        let report = run(
            Some(&world.old.path().join("gone")),
            &OldSecureStorage(Reverse),
            &Targets {
                settings: &settings,
                lab: &lab,
                selection: &selection,
                secrets: &world.secrets,
                marker: &marker,
            },
        );
        assert_eq!(report.outcome, Outcome::NoOldProfile);
    }

    #[test]
    fn damaged_files_are_reported_and_the_rest_is_imported() {
        let world = World::new();
        fs::write(world.old.path().join(PREFERENCES_FILE), "{not json").unwrap();
        fs::write(world.old.path().join(SECURE_FILE), b"\x00\x01garbage").unwrap();
        let report = world.run();
        let items: Vec<&str> = report.skipped.iter().map(|s| s.item.as_str()).collect();
        assert!(items.contains(&"saved settings"));
        assert!(items.contains(&"saved secrets"));
        assert!(report.worth_showing());
        assert_eq!(report.outcome, Outcome::NothingToImport);
        // Again: the same, with no crash.
        assert_eq!(world.run(), report);
    }

    #[test]
    fn secrets_that_cannot_be_decrypted_do_not_stop_the_settings() {
        let world = World::new();
        full_profile(&world);
        let report = world.run_with(Locked);
        assert!(report.settings);
        assert_eq!(report.environment_secrets, 0);
        // No device key was read, so the approval is not copied either.
        assert_eq!(report.launch_approvals, 0);
        assert!(report.skipped.iter().any(|s| s.item == "saved secrets"));
        assert!(report.skipped.iter().any(|s| s.item == "a launch approval"));
    }

    #[test]
    fn damaged_entries_are_skipped_one_by_one() {
        let world = World::new();
        world.old_prefs(json!({
            "flutter.last_org_id": "../etc",
            "flutter.draft:requests": "[1, {\"name\": \"x\"}]",
            format!("flutter.mcp-trust:{USER}:{SERVER}"): "not a record",
        }));
        world.old_secure(json!({
            format!("environment-secrets:{ENV}"): "not json",
            "environment-secrets:../x": "{}",
            format!("mcp-trust-key:{USER}"): "AAAA",
        }));
        let report = world.run();
        assert_eq!(report.environment_secrets, 0);
        assert_eq!(report.selection, 0);
        assert!(report.drafts.is_empty());
        assert!(report.skipped.len() >= 5, "{:?}", report.skipped);
        assert!(
            world
                .stored(&format!("environment-secrets:{ENV}"))
                .is_none()
        );
    }

    #[test]
    fn an_anonymous_session_is_noticed_but_never_copied() {
        let world = World::new();
        world.old_prefs(json!({
            "flutter.sb-abc-auth-token": json!({"access_token": "tok", "refresh_token": "ref", "user": {"id": USER, "is_anonymous": true}}).to_string(),
        }));
        let report = world.run();
        assert!(report.guest_session);
        assert!(report.worth_showing());
        assert!(!report_text(&report).contains("tok"));
    }

    #[test]
    fn a_report_is_shown_until_it_is_acknowledged() {
        let world = World::new();
        full_profile(&world);
        let report = world.run();
        assert!(report.worth_showing());
        let marker = world.new.path().join("legacy_import.json");
        acknowledge(&marker).unwrap();
        let again = world.run();
        assert!(again.acknowledged);
        assert!(!again.worth_showing());
        assert!(again.drafts.is_empty());
        assert!(again.settings, "the counts stay");
    }

    #[cfg(windows)]
    #[test]
    fn a_file_sealed_with_dpapi_is_read() {
        use crate::secrets::Dpapi;
        let world = World::new();
        let map = json!({format!("environment-secrets:{ENV}"): json!({"A": CANARY}).to_string()});
        fs::write(
            world.old.path().join(SECURE_FILE),
            Dpapi.seal(map.to_string().as_bytes()).unwrap(),
        )
        .unwrap();
        let report = world.run_with(Dpapi);
        assert_eq!(report.environment_secrets, 1);
    }

    /// `OLD_PROFILE_COPY=<folder>`: runs the importer on a copy of a real profile and prints
    /// counts and item names only. Never point it at the original folder.
    #[cfg(windows)]
    #[test]
    #[ignore = "needs a copy of a real profile"]
    fn a_real_profile_copy() {
        use crate::secrets::Dpapi;
        let Some(copy) = std::env::var_os("OLD_PROFILE_COPY") else {
            return;
        };
        let world = World::new();
        for entry in fs::read_dir(&copy).unwrap().flatten() {
            fs::copy(entry.path(), world.old.path().join(entry.file_name())).unwrap();
        }
        let first = world.run_with(Dpapi);
        let second = world.run_with(Dpapi);
        assert_eq!(first, second);
        let mut shown = first.clone();
        shown.drafts.clear();
        println!("{shown:#?}");
        println!("drafts: {}", first.drafts.len());
    }
}
