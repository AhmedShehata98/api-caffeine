//! Application-level failure. Infrastructure errors are mapped to one of these
//! so the UI never sees raw errors (mirrors `lib/core/error/failure.dart`).

use serde::Serialize;
use thiserror::Error;
use ts_rs::TS;

/// Serialized as `{ "kind": "validation", "message": "..." }`.
#[derive(Debug, Clone, PartialEq, Eq, Error, Serialize, TS)]
#[serde(tag = "kind", content = "message", rename_all = "camelCase")]
#[ts(export, export_to = "failure.ts")]
pub enum Failure {
    #[error("{0}")]
    Validation(String),
    #[error("{0}")]
    Storage(String),
    #[error("{0}")]
    Network(String),
    #[error("{0}")]
    ResourceLimit(String),
    #[error("{0}")]
    Unexpected(String),
}

impl Failure {
    pub fn message(&self) -> &str {
        match self {
            Failure::Validation(m)
            | Failure::Storage(m)
            | Failure::Network(m)
            | Failure::ResourceLimit(m)
            | Failure::Unexpected(m) => m,
        }
    }
}
