//! A saved MCP server, as the webview and the `mcp_servers` table see it.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "mcp.ts")]
pub enum Transport {
    Stdio,
    Http,
    Sse,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "mcp.ts")]
pub enum ProtocolEra {
    #[default]
    Legacy,
    Auto,
    Modern,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, export_to = "mcp.ts")]
pub struct ServerSettings {
    pub protocol_era: ProtocolEra,
    #[ts(type = "number | null")]
    pub timeout_seconds: Option<i64>,
}

/// Holds secret values in memory once hydrated: never log it.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpServerDraft")]
pub struct ServerDraft {
    pub name: String,
    pub transport: Transport,
    #[serde(default)]
    pub command: Option<String>,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
    #[serde(default)]
    pub secret_keys: Vec<String>,
    #[serde(default)]
    pub settings: ServerSettings,
}

/// Credential headers default to device-only storage and redaction.
pub fn is_credential_header(name: &str) -> bool {
    let key = name.to_lowercase();
    matches!(
        key.as_str(),
        "authorization" | "proxy-authorization" | "cookie" | "x-api-key"
    ) || ["-token", "-key", "-secret"]
        .iter()
        .any(|end| key.ends_with(end))
}
