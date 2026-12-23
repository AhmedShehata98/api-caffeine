//! Per-device approval to start a local server. Only HMAC digests are stored, so an
//! approval cannot be read back into credentials. Ports `mcp_trust_digest.dart` and
//! `mcp_trust_repository_impl.dart`; the digest matches byte for byte, so approvals
//! made in the Flutter app stay valid after the data import.

use std::collections::{BTreeMap, BTreeSet};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use hmac::{Hmac, KeyInit, Mac};
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::Sha256;

use crate::failure::Failure;
use crate::secrets::SecretStore;

/// Exactly what will be started. Holds credentials: never log or persist it.
#[derive(Clone, PartialEq, Eq)]
pub struct LaunchSnapshot {
    pub command: String,
    pub executable: String,
    pub cwd: String,
    pub args: Vec<String>,
    pub environment: BTreeMap<String, String>,
}

pub struct Owner<'a> {
    pub user_id: &'a str,
    pub project_id: &'a str,
    pub server_id: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Record {
    pub version: u32,
    pub fields: BTreeMap<String, String>,
}

impl Record {
    /// `None` for anything this version did not write.
    pub(crate) fn parse(text: &str) -> Option<Record> {
        let record: Record = serde_json::from_str(text).ok()?;
        let mandatory = ["command", "executable", "cwd", "args"];
        let valid = record.version == 1
            && mandatory.iter().all(|k| record.fields.contains_key(*k))
            && record.fields.iter().all(|(key, digest)| {
                (mandatory.contains(&key.as_str()) || key.starts_with("env."))
                    && digest.len() == 64
                    && digest
                        .bytes()
                        .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
            });
        valid.then_some(record)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Check {
    pub approved: bool,
    pub changed_fields: Vec<String>,
}

const UNAPPROVED: Check = Check {
    approved: false,
    changed_fields: Vec::new(),
};

pub fn digest(key: &[u8; 32], owner: &Owner, snapshot: &LaunchSnapshot) -> Record {
    let mut fields = BTreeMap::from([
        ("command".to_owned(), json!(snapshot.command)),
        ("executable".to_owned(), json!(snapshot.executable)),
        ("cwd".to_owned(), json!(snapshot.cwd)),
        ("args".to_owned(), json!(snapshot.args)),
    ]);
    for (name, value) in &snapshot.environment {
        fields.insert(format!("env.{name}"), json!(value));
    }
    let fields = fields
        .into_iter()
        .map(|(name, value)| {
            let message = json!([
                1,
                owner.user_id,
                owner.project_id,
                owner.server_id,
                name,
                value
            ])
            .to_string();
            let mut mac =
                <Hmac<Sha256>>::new_from_slice(key).expect("HMAC takes a key of any length");
            mac.update(message.as_bytes());
            let hex = mac
                .finalize()
                .into_bytes()
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect();
            (name, hex)
        })
        .collect();
    Record { version: 1, fields }
}

pub fn compare(stored: Option<&Record>, current: &Record) -> Check {
    let Some(stored) = stored else {
        return UNAPPROVED;
    };
    let names: BTreeSet<&String> = stored.fields.keys().chain(current.fields.keys()).collect();
    let mut changed_fields: Vec<String> = names
        .into_iter()
        .filter(|name| stored.fields.get(*name) != current.fields.get(*name))
        .cloned()
        .collect();
    // Dart sorts by UTF-16 code unit.
    changed_fields.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));
    Check {
        approved: changed_fields.is_empty(),
        changed_fields,
    }
}

fn storage_failure() -> Failure {
    Failure::Storage("Could not access launch approvals on this device.".to_owned())
}

fn key_name(user_id: &str) -> String {
    format!("mcp-trust-key:{user_id}")
}

fn record_name(owner: &Owner) -> String {
    format!("mcp-trust:{}:{}", owner.user_id, owner.server_id)
}

fn device_key(store: &dyn SecretStore, user_id: &str) -> Result<Option<[u8; 32]>, Failure> {
    let Some(text) = store
        .get(&key_name(user_id))
        .map_err(|_| storage_failure())?
    else {
        return Ok(None);
    };
    let bytes = STANDARD.decode(text).map_err(|_| storage_failure())?;
    bytes.try_into().map(Some).map_err(|_| storage_failure())
}

/// A missing device key means unapproved, even when a record is left over.
pub fn check(
    store: &dyn SecretStore,
    owner: &Owner,
    snapshot: &LaunchSnapshot,
) -> Result<Check, Failure> {
    let Some(key) = device_key(store, owner.user_id)? else {
        return Ok(UNAPPROVED);
    };
    let stored = store
        .get(&record_name(owner))
        .map_err(|_| storage_failure())?
        .and_then(|text| Record::parse(&text));
    Ok(compare(stored.as_ref(), &digest(&key, owner, snapshot)))
}

pub fn approve(
    store: &dyn SecretStore,
    owner: &Owner,
    snapshot: &LaunchSnapshot,
) -> Result<(), Failure> {
    let key = match device_key(store, owner.user_id)? {
        Some(key) => key,
        None => {
            let mut key = [0u8; 32];
            getrandom::fill(&mut key).map_err(|_| storage_failure())?;
            store
                .set(&key_name(owner.user_id), &STANDARD.encode(key))
                .map_err(|_| storage_failure())?;
            key
        }
    };
    let text =
        serde_json::to_string(&digest(&key, owner, snapshot)).map_err(|_| storage_failure())?;
    store
        .set(&record_name(owner), &text)
        .map_err(|_| storage_failure())
}

pub fn clear(store: &dyn SecretStore, owner: &Owner) -> Result<(), Failure> {
    store
        .remove(&record_name(owner))
        .map_err(|_| storage_failure())
}
