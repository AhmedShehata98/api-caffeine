//! One connected server, over either transport. Ports `McpSession`.

use std::time::Duration;

use serde_json::{Map, Value};

use super::diagnostics::NegotiatedEra;
use super::error::McpError;
use super::{http, stdio};

pub enum Session {
    Stdio(stdio::Session),
    Http(http::Session),
}

impl Session {
    /// Applied only after the negotiated version has been checked.
    pub fn configure_protocol(&self, era: NegotiatedEra, version: &str) -> Result<(), McpError> {
        match self {
            Session::Stdio(s) => s.configure_protocol(era, version),
            Session::Http(s) => s.configure_protocol(era, version),
        }
    }

    /// Returns the JSON-RPC result object. Nothing is replayed.
    pub async fn request(
        &self,
        method: &str,
        params: Map<String, Value>,
        id: Option<Value>,
        timeout: Option<Duration>,
    ) -> Result<Map<String, Value>, McpError> {
        match self {
            Session::Stdio(s) => s.request(method, params, id, timeout).await,
            Session::Http(s) => s.request(method, params, id, timeout).await,
        }
    }

    pub async fn notify(&self, method: &str, params: Map<String, Value>) -> Result<(), McpError> {
        match self {
            Session::Stdio(s) => s.notify(method, params).await,
            Session::Http(s) => s.notify(method, params).await,
        }
    }

    pub async fn close(&self) -> Result<(), McpError> {
        match self {
            Session::Stdio(s) => s.close().await,
            Session::Http(s) => s.close().await,
        }
    }
}
