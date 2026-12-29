//! What is open for the signed-in account and project.

use std::collections::BTreeMap;
use std::sync::{Mutex, MutexGuard};

use crate::failure::Failure;
use crate::item_secrets::Kind;
use crate::secrets::SecretStore;

const CONNECTION: Kind = Kind {
    prefix: "stream-secrets",
    unknown: "Unknown connection.",
    unavailable: "Could not access the connection's secrets on this device.",
};

struct Scope {
    user_id: String,
    project_id: String,
}

#[derive(Default)]
struct State {
    scope: Option<Scope>,
}

#[derive(Default)]
pub struct Registry {
    state: Mutex<State>,
}

impl Registry {
    fn state(&self) -> MutexGuard<'_, State> {
        // A panic while holding it leaves plain data; keep going.
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Opens the new account and project (`None`: signed out or no project).
    pub fn set_scope(&self, scope: Option<(String, String)>) {
        self.state().scope = scope.map(|(user_id, project_id)| Scope {
            user_id,
            project_id,
        });
    }

    /// The signed-in user, only while `project_id` is the open project.
    fn user_of(&self, project_id: &str) -> Result<String, Failure> {
        self.state()
            .scope
            .as_ref()
            .filter(|scope| scope.project_id == project_id)
            .map(|scope| scope.user_id.clone())
            .ok_or_else(|| {
                Failure::Validation("The account or project changed. Try again.".to_owned())
            })
    }

    /// Only the setup sheet reads values back.
    pub fn read_secrets(
        &self,
        store: &dyn SecretStore,
        project_id: &str,
        connection_id: &str,
    ) -> Result<BTreeMap<String, String>, Failure> {
        CONNECTION.read(store, &self.user_of(project_id)?, connection_id)
    }

    pub fn write_secrets(
        &self,
        store: &dyn SecretStore,
        project_id: &str,
        connection_id: &str,
        values: &BTreeMap<String, String>,
    ) -> Result<(), Failure> {
        CONNECTION.write(store, &self.user_of(project_id)?, connection_id, values)
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;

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

    fn values() -> BTreeMap<String, String> {
        BTreeMap::from([("auth.token".to_owned(), "abc".to_owned())])
    }

    #[test]
    fn secrets_are_kept_under_the_user_of_the_open_project() {
        let registry = Registry::default();
        let store = Memory::default();
        assert!(
            registry
                .write_secrets(&store, "p1", "c1", &values())
                .is_err()
        );

        registry.set_scope(Some(("u1".into(), "p1".into())));
        registry
            .write_secrets(&store, "p1", "c1", &values())
            .unwrap();
        assert!(store.0.lock().unwrap().contains_key("stream-secrets:u1:c1"));
        assert_eq!(registry.read_secrets(&store, "p1", "c1").unwrap(), values());
        assert!(registry.read_secrets(&store, "p2", "c1").is_err());

        registry
            .write_secrets(&store, "p1", "c1", &BTreeMap::new())
            .unwrap();
        assert!(store.0.lock().unwrap().is_empty());
    }

    #[test]
    fn an_id_that_could_reach_another_key_is_refused() {
        let registry = Registry::default();
        registry.set_scope(Some(("u1".into(), "p1".into())));
        let failure = registry
            .read_secrets(&Memory::default(), "p1", "x:u2:c1")
            .unwrap_err();
        assert_eq!(failure.message(), "Unknown connection.");
    }
}
