//! MCP Lab preferences, remembered per device.
//! Port of `McpLabPreferencesNotifier` (the `mcp-lab.*` keys in `shared_preferences`).

use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::failure::Failure;

const DEFAULT_RATIO: f64 = 0.25;
const MIN_RATIO: f64 = 0.2;
const MAX_RATIO: f64 = 0.55;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, export_to = "mcp.ts", rename = "McpLabPreferences")]
pub struct LabPreferences {
    pub monitor_pinned: bool,
    pub confirm_destructive_tools: bool,
    /// The server list's share of the screen width, 0.2 to 0.55.
    pub sidebar_ratio: f64,
    pub raw_tool_editor: bool,
}

impl Default for LabPreferences {
    fn default() -> Self {
        Self {
            monitor_pinned: false,
            confirm_destructive_tools: true,
            sidebar_ratio: DEFAULT_RATIO,
            raw_tool_editor: false,
        }
    }
}

impl LabPreferences {
    fn clamped(mut self) -> Self {
        self.sidebar_ratio = if self.sidebar_ratio.is_finite() {
            self.sidebar_ratio.clamp(MIN_RATIO, MAX_RATIO)
        } else {
            DEFAULT_RATIO
        };
        self
    }
}

/// The values to change. Unset fields stay as they are.
#[derive(Debug, Clone, Default, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, export_to = "mcp.ts", rename = "McpLabPreferencesPatch")]
pub struct LabPreferencesPatch {
    pub monitor_pinned: Option<bool>,
    pub confirm_destructive_tools: Option<bool>,
    pub sidebar_ratio: Option<f64>,
    pub raw_tool_editor: Option<bool>,
}

pub struct PreferenceStore {
    path: PathBuf,
}

impl PreferenceStore {
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self { path: path.into() }
    }

    pub fn path(&self) -> &std::path::Path {
        &self.path
    }

    /// A missing or unreadable file means the defaults.
    pub fn load(&self) -> LabPreferences {
        fs::read_to_string(&self.path)
            .ok()
            .and_then(|text| serde_json::from_str::<LabPreferences>(&text).ok())
            .unwrap_or_default()
            .clamped()
    }

    pub fn update(&self, patch: LabPreferencesPatch) -> Result<LabPreferences, Failure> {
        let mut next = self.load();
        if let Some(value) = patch.monitor_pinned {
            next.monitor_pinned = value;
        }
        if let Some(value) = patch.confirm_destructive_tools {
            next.confirm_destructive_tools = value;
        }
        if let Some(value) = patch.sidebar_ratio {
            next.sidebar_ratio = value;
        }
        if let Some(value) = patch.raw_tool_editor {
            next.raw_tool_editor = value;
        }
        let next = next.clamped();
        let storage = || Failure::Storage("Could not save MCP Lab preferences.".into());
        if let Some(dir) = self.path.parent() {
            fs::create_dir_all(dir).map_err(|_| storage())?;
        }
        let tmp = self.path.with_extension("json.tmp");
        fs::write(&tmp, serde_json::to_string(&next).map_err(|_| storage())?)
            .map_err(|_| storage())?;
        fs::rename(&tmp, &self.path).map_err(|_| storage())?;
        Ok(next)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> (tempfile::TempDir, PreferenceStore) {
        let dir = tempfile::tempdir().unwrap();
        let store = PreferenceStore::new(dir.path().join("mcp_lab.json"));
        (dir, store)
    }

    #[test]
    fn defaults_match_the_flutter_app() {
        let (_dir, store) = store();
        let prefs = store.load();
        assert!(!prefs.monitor_pinned);
        assert!(prefs.confirm_destructive_tools);
        assert_eq!(prefs.sidebar_ratio, 0.25);
        assert!(!prefs.raw_tool_editor);
    }

    #[test]
    fn each_change_is_kept_and_the_ratio_is_clamped() {
        let (dir, store) = store();
        store
            .update(LabPreferencesPatch {
                raw_tool_editor: Some(true),
                sidebar_ratio: Some(0.9),
                ..Default::default()
            })
            .unwrap();
        store
            .update(LabPreferencesPatch {
                confirm_destructive_tools: Some(false),
                ..Default::default()
            })
            .unwrap();
        let again = PreferenceStore::new(dir.path().join("mcp_lab.json")).load();
        assert!(again.raw_tool_editor);
        assert!(!again.confirm_destructive_tools);
        assert_eq!(again.sidebar_ratio, 0.55);
        let low = store
            .update(LabPreferencesPatch {
                sidebar_ratio: Some(0.01),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(low.sidebar_ratio, 0.2);
    }

    #[test]
    fn a_damaged_file_means_the_defaults() {
        let (dir, store) = store();
        fs::write(dir.path().join("mcp_lab.json"), "{not json").unwrap();
        assert_eq!(store.load(), LabPreferences::default());
        fs::write(dir.path().join("mcp_lab.json"), r#"{"sidebarRatio":1e999}"#).unwrap();
        assert_eq!(store.load().sidebar_ratio, 0.25);
    }
}
