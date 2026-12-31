//! Secret values of one saved item (an MCP server, a streaming connection), kept on this device.
//! One entry per user and item, holding a JSON object of field name to value.

use std::collections::BTreeMap;

use crate::environment_secrets::valid_environment_id as valid_id;
use crate::failure::Failure;
use crate::secrets::SecretStore;

/// What this kind of item is called in storage and in messages.
pub struct Kind {
    pub prefix: &'static str,
    pub unknown: &'static str,
    pub unavailable: &'static str,
}

impl Kind {
    /// Ids are UUIDs; anything else is refused so the webview cannot pick other keys.
    fn key(&self, user_id: &str, item_id: &str) -> Result<String, Failure> {
        if valid_id(user_id) && valid_id(item_id) {
            Ok(format!("{}:{user_id}:{item_id}", self.prefix))
        } else {
            Err(Failure::Validation(self.unknown.to_owned()))
        }
    }

    fn failure(&self) -> Failure {
        Failure::Storage(self.unavailable.to_owned())
    }

    pub fn read(
        &self,
        store: &dyn SecretStore,
        user_id: &str,
        item_id: &str,
    ) -> Result<BTreeMap<String, String>, Failure> {
        let Some(text) = store
            .get(&self.key(user_id, item_id)?)
            .map_err(|_| self.failure())?
        else {
            return Ok(BTreeMap::new());
        };
        serde_json::from_str(&text).map_err(|_| self.failure())
    }

    /// An empty map clears the entry.
    pub fn write(
        &self,
        store: &dyn SecretStore,
        user_id: &str,
        item_id: &str,
        values: &BTreeMap<String, String>,
    ) -> Result<(), Failure> {
        let key = self.key(user_id, item_id)?;
        let result = if values.is_empty() {
            store.remove(&key)
        } else {
            store.set(
                &key,
                &serde_json::to_string(values).map_err(|_| self.failure())?,
            )
        };
        result.map_err(|_| self.failure())
    }
}
