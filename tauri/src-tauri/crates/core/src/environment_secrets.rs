//! Secret variable values of one environment, kept on this device only.
//! Supabase stores the key and the `secret` flag with an empty value (PRD §5.5).
//!
//! Same storage key and JSON shape as the Flutter app (`environment-secrets:<id>`,
//! a JSON object of name to value), so the first-run importer can copy it as is.

use std::collections::BTreeMap;

use crate::failure::Failure;
use crate::secrets::SecretStore;

/// Ids are UUIDs; anything else is refused so the webview cannot pick other keys.
pub fn valid_environment_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn key(id: &str) -> Result<String, Failure> {
    if valid_environment_id(id) {
        Ok(format!("environment-secrets:{id}"))
    } else {
        Err(Failure::Validation("Unknown environment.".into()))
    }
}

/// Nothing stored is an empty map. A value that cannot be read fails loudly:
/// saving over it would destroy secrets we could not read.
pub fn read(store: &dyn SecretStore, id: &str) -> Result<BTreeMap<String, String>, Failure> {
    let Some(text) = store.get(&key(id)?)? else {
        return Ok(BTreeMap::new());
    };
    serde_json::from_str(&text)
        .map_err(|_| Failure::Storage("Secret values saved on this device are unreadable.".into()))
}

/// An empty map clears the entry. That is best effort: when the store is
/// unavailable nothing can have been saved in it, and failing here would block
/// environments that have no secrets at all.
pub fn write(
    store: &dyn SecretStore,
    id: &str,
    values: &BTreeMap<String, String>,
) -> Result<(), Failure> {
    let key = key(id)?;
    if values.is_empty() {
        let _ = store.remove(&key);
        return Ok(());
    }
    let text = serde_json::to_string(values)
        .map_err(|_| Failure::Storage("Could not save the secrets.".into()))?;
    store.set(&key, &text)
}

pub fn remove(store: &dyn SecretStore, id: &str) -> Result<(), Failure> {
    store.remove(&key(id)?)
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;
    use std::sync::Mutex;

    use super::*;

    #[derive(Default)]
    struct Memory {
        data: Mutex<HashMap<String, String>>,
        down: bool,
    }

    impl SecretStore for Memory {
        fn get(&self, key: &str) -> Result<Option<String>, Failure> {
            if self.down {
                return Err(Failure::Storage("Secure storage is unavailable.".into()));
            }
            Ok(self.data.lock().unwrap().get(key).cloned())
        }
        fn set(&self, key: &str, value: &str) -> Result<(), Failure> {
            if self.down {
                return Err(Failure::Storage("Secure storage is unavailable.".into()));
            }
            self.data.lock().unwrap().insert(key.into(), value.into());
            Ok(())
        }
        fn remove(&self, key: &str) -> Result<(), Failure> {
            if self.down {
                return Err(Failure::Storage("Secure storage is unavailable.".into()));
            }
            self.data.lock().unwrap().remove(key);
            Ok(())
        }
    }

    fn map(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| ((*k).into(), (*v).into()))
            .collect()
    }

    #[test]
    fn round_trips_under_the_flutter_key() {
        let store = Memory::default();
        write(&store, "e-1", &map(&[("token", "s3")])).unwrap();
        assert_eq!(
            store.data.lock().unwrap()["environment-secrets:e-1"],
            r#"{"token":"s3"}"#
        );
        assert_eq!(read(&store, "e-1").unwrap(), map(&[("token", "s3")]));
        assert!(read(&store, "e-2").unwrap().is_empty());
    }

    #[test]
    fn an_empty_map_clears_the_entry_even_when_the_store_is_down() {
        let store = Memory::default();
        write(&store, "e-1", &map(&[("a", "1")])).unwrap();
        write(&store, "e-1", &BTreeMap::new()).unwrap();
        assert!(read(&store, "e-1").unwrap().is_empty());
        let down = Memory {
            down: true,
            ..Memory::default()
        };
        assert!(write(&down, "e-1", &BTreeMap::new()).is_ok());
        assert!(write(&down, "e-1", &map(&[("a", "1")])).is_err());
    }

    #[test]
    fn unreadable_values_fail_visibly() {
        let store = Memory::default();
        for bad in ["not json", r#"{"token": 5}"#, "[1]"] {
            store
                .data
                .lock()
                .unwrap()
                .insert("environment-secrets:e-1".into(), bad.into());
            assert_eq!(
                read(&store, "e-1").unwrap_err().message(),
                "Secret values saved on this device are unreadable."
            );
        }
    }

    #[test]
    fn only_environment_ids_are_accepted() {
        let store = Memory::default();
        for id in ["", "a/b", "sb-x:y", "e 1", &"x".repeat(65)] {
            assert!(read(&store, id).is_err(), "{id:?}");
        }
    }
}
