//! Secret environment and header values of one server, kept on this device only.
//! Same storage key and JSON shape as the Flutter app, so the importer copies it as is.

use std::collections::BTreeMap;

use crate::failure::Failure;
use crate::item_secrets::Kind;
use crate::secrets::SecretStore;

const SERVER: Kind = Kind {
    prefix: "mcp-server-secrets",
    unknown: "Unknown server.",
    unavailable: "Could not access MCP secrets on this device.",
};

pub fn read(
    store: &dyn SecretStore,
    user_id: &str,
    server_id: &str,
) -> Result<BTreeMap<String, String>, Failure> {
    SERVER.read(store, user_id, server_id)
}

pub fn write(
    store: &dyn SecretStore,
    user_id: &str,
    server_id: &str,
    values: &BTreeMap<String, String>,
) -> Result<(), Failure> {
    SERVER.write(store, user_id, server_id, values)
}
