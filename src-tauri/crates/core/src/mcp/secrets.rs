//! Secret environment and header values of one server, kept on this device only.
//! Same storage key and JSON shape as the Flutter app, so the importer copies it as is.

use std::collections::BTreeMap;

use crate::environment_secrets::valid_environment_id as valid_id;
use crate::failure::Failure;
use crate::secrets::SecretStore;

fn storage_failure() -> Failure {
    Failure::Storage("Could not access MCP secrets on this device.".to_owned())
}

/// Ids are UUIDs; anything else is refused so the webview cannot pick other keys.
fn key(user_id: &str, server_id: &str) -> Result<String, Failure> {
    if valid_id(user_id) && valid_id(server_id) {
        Ok(format!("mcp-server-secrets:{user_id}:{server_id}"))
    } else {
        Err(Failure::Validation("Unknown server.".to_owned()))
    }
}

pub fn read(
    store: &dyn SecretStore,
    user_id: &str,
    server_id: &str,
) -> Result<BTreeMap<String, String>, Failure> {
    let Some(text) = store
        .get(&key(user_id, server_id)?)
        .map_err(|_| storage_failure())?
    else {
        return Ok(BTreeMap::new());
    };
    serde_json::from_str(&text).map_err(|_| storage_failure())
}

pub fn write(
    store: &dyn SecretStore,
    user_id: &str,
    server_id: &str,
    values: &BTreeMap<String, String>,
) -> Result<(), Failure> {
    let key = key(user_id, server_id)?;
    let result = if values.is_empty() {
        store.remove(&key)
    } else {
        store.set(
            &key,
            &serde_json::to_string(values).map_err(|_| storage_failure())?,
        )
    };
    result.map_err(|_| storage_failure())
}
