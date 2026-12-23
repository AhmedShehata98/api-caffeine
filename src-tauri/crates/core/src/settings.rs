//! Device settings: theme, request defaults, proxy and layout.
//! Port of `flutter/lib/modules/settings` (model, service and repository).

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::failure::Failure;

pub const MIN_TIMEOUT_SECONDS: i64 = 1;
pub const MAX_TIMEOUT_SECONDS: i64 = 300;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "settings.ts")]
pub enum ThemeMode {
    System,
    Light,
    Dark,
}

impl ThemeMode {
    fn from_name(name: &str) -> Option<Self> {
        match name {
            "system" => Some(Self::System),
            "light" => Some(Self::Light),
            "dark" => Some(Self::Dark),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "settings.ts")]
pub struct AppSettings {
    pub theme_mode: ThemeMode,
    #[ts(type = "number")]
    pub timeout_seconds: i64,
    pub follow_redirects: bool,
    /// Request above response (true) or side by side (false).
    pub stacked_layout: bool,
    /// Proxy URL; `None` means the proxy is off.
    pub proxy_url: Option<String>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme_mode: ThemeMode::Dark,
            timeout_seconds: 30,
            follow_redirects: true,
            stacked_layout: true,
            proxy_url: None,
        }
    }
}

impl AppSettings {
    /// Reads each field on its own; anything missing or of the wrong type
    /// falls back to the default, like the Flutter repository's `load`.
    pub fn from_value(value: &Value) -> Self {
        let d = Self::default();
        Self {
            theme_mode: value
                .get("themeMode")
                .and_then(Value::as_str)
                .and_then(ThemeMode::from_name)
                .unwrap_or(d.theme_mode),
            timeout_seconds: value
                .get("timeoutSeconds")
                .and_then(Value::as_i64)
                .unwrap_or(d.timeout_seconds),
            follow_redirects: value
                .get("followRedirects")
                .and_then(Value::as_bool)
                .unwrap_or(d.follow_redirects),
            stacked_layout: value
                .get("stackedLayout")
                .and_then(Value::as_bool)
                .unwrap_or(d.stacked_layout),
            proxy_url: value
                .get("proxyUrl")
                .and_then(Value::as_str)
                .map(str::to_owned),
        }
    }

    /// A blank proxy URL means the proxy is off; anything else is trimmed.
    pub fn normalized(mut self) -> Self {
        self.proxy_url = self
            .proxy_url
            .map(|u| u.trim().to_owned())
            .filter(|u| !u.is_empty());
        self
    }
}

/// Checks settings before they are stored.
pub fn validate(settings: &AppSettings) -> Option<Failure> {
    let timeout = settings.timeout_seconds;
    if !(MIN_TIMEOUT_SECONDS..=MAX_TIMEOUT_SECONDS).contains(&timeout) {
        return Some(Failure::Validation(format!(
            "Timeout must be between {MIN_TIMEOUT_SECONDS} and {MAX_TIMEOUT_SECONDS} seconds."
        )));
    }
    match &settings.proxy_url {
        Some(proxy) if !is_proxy_url(proxy) => Some(invalid_proxy()),
        _ => None,
    }
}

pub(crate) fn invalid_proxy() -> Failure {
    Failure::Validation("Enter the proxy as http://host:port.".to_owned())
}

/// An `http` or `https` address with a host. The `url` crate alone is too forgiving
/// (`http:///path` and `http:host` pass), and Dart's rules alone let through a host with
/// spaces or a port above 65535 (BUGS.md B1), so both have to agree. See `proxyCases` in
/// `migration/fixtures/settings.json`.
pub(crate) fn is_proxy_url(value: &str) -> bool {
    let value = value.trim();
    if url::Url::parse(value).is_err() {
        return false;
    }
    let Some((scheme, rest)) = value.split_once(':') else {
        return false;
    };
    if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
        return false;
    }
    let Some(rest) = rest.strip_prefix("//") else {
        return false;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    let host_port = authority.rsplit('@').next().unwrap_or_default();
    let (host, port) = if let Some(inner) = host_port.strip_prefix('[') {
        let Some((host, after)) = inner.split_once(']') else {
            return false;
        };
        let port = match after {
            "" => "",
            _ => match after.strip_prefix(':') {
                Some(p) => p,
                None => return false,
            },
        };
        (host, port)
    } else {
        match host_port.rsplit_once(':') {
            Some((h, p)) => (h, p),
            None => (host_port, ""),
        }
    };
    !host.is_empty() && port.chars().all(|c| c.is_ascii_digit())
}

/// Settings file in the app data folder. Writes are atomic.
#[derive(Debug, Clone)]
pub struct SettingsStore {
    path: PathBuf,
}

impl SettingsStore {
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self { path: path.into() }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Stored settings; a missing or unreadable file gives the defaults.
    pub fn load(&self) -> AppSettings {
        fs::read_to_string(&self.path)
            .ok()
            .and_then(|text| serde_json::from_str::<Value>(&text).ok())
            .map(|v| AppSettings::from_value(&v))
            .unwrap_or_default()
    }

    /// Normalizes, validates and stores `settings`; returns what was stored.
    pub fn update(&self, settings: AppSettings) -> Result<AppSettings, Failure> {
        let settings = settings.normalized();
        if let Some(failure) = validate(&settings) {
            return Err(failure);
        }
        self.write(&settings)?;
        Ok(settings)
    }

    fn write(&self, settings: &AppSettings) -> Result<(), Failure> {
        let storage = || Failure::Storage("Could not save settings on this device.".to_owned());
        if let Some(dir) = self.path.parent() {
            fs::create_dir_all(dir).map_err(|_| storage())?;
        }
        let json = serde_json::to_string_pretty(settings).map_err(|_| storage())?;
        let tmp = self.path.with_extension("json.tmp");
        fs::write(&tmp, json).map_err(|_| storage())?;
        fs::rename(&tmp, &self.path).map_err(|_| storage())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> Value {
        let path =
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../migration/fixtures/settings.json");
        let text =
            fs::read_to_string(&path).unwrap_or_else(|e| panic!("fixture {}: {e}", path.display()));
        serde_json::from_str(&text).unwrap()
    }

    fn failure_text(f: Option<Failure>) -> Value {
        f.map_or(Value::Null, |f| Value::String(f.message().to_owned()))
    }

    #[test]
    fn defaults_match_dart() {
        let f = fixture();
        let d = &f["defaults"];
        let s = AppSettings::default();
        assert_eq!(d["themeMode"], "dark");
        assert_eq!(s.theme_mode, ThemeMode::Dark);
        assert_eq!(d["timeoutSeconds"], s.timeout_seconds);
        assert_eq!(d["followRedirects"], s.follow_redirects);
        assert_eq!(d["stackedLayout"], s.stacked_layout);
        assert_eq!(d["proxyUrl"], Value::Null);
        assert_eq!(s.proxy_url, None);
        assert_eq!(f["limits"]["minTimeoutSeconds"], MIN_TIMEOUT_SECONDS);
        assert_eq!(f["limits"]["maxTimeoutSeconds"], MAX_TIMEOUT_SECONDS);
    }

    #[test]
    fn theme_modes_match_dart() {
        let f = fixture();
        for name in f["themeModes"].as_array().unwrap() {
            assert!(ThemeMode::from_name(name.as_str().unwrap()).is_some());
        }
    }

    #[test]
    fn timeout_validation_matches_dart() {
        let f = fixture();
        for case in f["timeoutCases"].as_array().unwrap() {
            let s = AppSettings {
                timeout_seconds: case["timeoutSeconds"].as_i64().unwrap(),
                ..AppSettings::default()
            };
            assert_eq!(failure_text(validate(&s)), case["failure"], "{case}");
        }
    }

    #[test]
    fn proxy_validation_matches_dart_except_for_broken_addresses() {
        // Dart accepts these (BUGS.md B1).
        const REFUSED: [&str; 3] = [
            "http://host with space",
            "http://host:99999",
            "http://ho%st",
        ];
        let f = fixture();
        let mut refused = 0;
        for case in f["proxyCases"].as_array().unwrap() {
            let s = AppSettings {
                proxy_url: case["proxyUrl"].as_str().map(str::to_owned),
                ..AppSettings::default()
            };
            let got = failure_text(validate(&s));
            if s.proxy_url.as_deref().is_some_and(|p| REFUSED.contains(&p)) {
                assert_eq!(got, "Enter the proxy as http://host:port.", "{case}");
                refused += 1;
            } else {
                assert_eq!(got, case["failure"], "{case}");
            }
        }
        assert_eq!(refused, REFUSED.len());
    }

    #[test]
    fn proxy_normalization_matches_dart() {
        let f = fixture();
        for case in f["proxyNormalize"].as_array().unwrap() {
            let s = AppSettings {
                proxy_url: case["input"].as_str().map(str::to_owned),
                ..AppSettings::default()
            }
            .normalized();
            assert_eq!(s.proxy_url.as_deref(), case["output"].as_str(), "{case}");
        }
    }

    #[test]
    fn store_round_trip_and_fallbacks() {
        let dir = std::env::temp_dir().join(format!("apic-settings-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let store = SettingsStore::new(dir.join("settings.json"));
        assert_eq!(store.load(), AppSettings::default());

        let saved = store
            .update(AppSettings {
                timeout_seconds: 45,
                proxy_url: Some("  http://h:1 ".into()),
                theme_mode: ThemeMode::Light,
                ..AppSettings::default()
            })
            .unwrap();
        assert_eq!(saved.proxy_url.as_deref(), Some("http://h:1"));
        assert_eq!(store.load(), saved);

        let err = store
            .update(AppSettings {
                timeout_seconds: 0,
                ..AppSettings::default()
            })
            .unwrap_err();
        assert_eq!(err.message(), "Timeout must be between 1 and 300 seconds.");
        assert_eq!(store.load(), saved, "invalid update leaves the file alone");

        fs::write(store.path(), "{not json").unwrap();
        assert_eq!(store.load(), AppSettings::default());
        fs::write(store.path(), r#"{"themeMode":"neon","timeoutSeconds":"x"}"#).unwrap();
        assert_eq!(store.load(), AppSettings::default());
        let _ = fs::remove_dir_all(&dir);
    }
}
