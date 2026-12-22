//! The handshake. Ports `McpNegotiationService`; it cannot launch a process.

use serde_json::{Map, Value, json};

use super::diagnostics::NegotiatedEra;
use super::error::{Code, Kind, McpError};
use super::model::ProtocolEra;
use super::session::Session;

pub const STABLE_VERSION: &str = "2026-07-28";
pub const LEGACY_VERSIONS: [&str; 5] = [
    "2025-11-25",
    "2025-06-18",
    "2025-03-26",
    "2024-11-05",
    "2024-10-07",
];

#[derive(Debug, Clone, PartialEq)]
pub struct Negotiation {
    pub era: NegotiatedEra,
    pub version: String,
    pub discovery: Map<String, Value>,
}

pub(super) fn unsupported(message: &str) -> McpError {
    McpError::new(
        Kind::Network,
        Some(Code::ProtocolVersionUnsupported),
        message,
    )
}

const INCOMPATIBLE: &str = "The server does not support a compatible MCP protocol version.";

/// Closes the session when the handshake fails. A cleanup failure wins over the
/// handshake failure, so a process left behind is never hidden.
pub async fn negotiate(
    session: &Session,
    era: ProtocolEra,
    client_version: &str,
) -> Result<Negotiation, McpError> {
    let result = attempt(session, era, client_version).await;
    if result.is_err() {
        session.close().await?;
    }
    result
}

async fn attempt(
    session: &Session,
    era: ProtocolEra,
    client_version: &str,
) -> Result<Negotiation, McpError> {
    if era != ProtocolEra::Legacy {
        match session
            .request("server/discover", Map::new(), None, None)
            .await
        {
            Ok(value) => {
                let modern = value
                    .get("supportedVersions")
                    .and_then(Value::as_array)
                    .is_some_and(|list| {
                        list.iter().all(Value::is_string)
                            && list.iter().any(|v| v == STABLE_VERSION)
                    });
                if modern {
                    return finish(session, NegotiatedEra::Modern, STABLE_VERSION, value).await;
                }
                if era == ProtocolEra::Modern {
                    return Err(unsupported(INCOMPATIBLE));
                }
            }
            Err(failure) if era == ProtocolEra::Modern => return Err(failure),
            // Auto only. No ordinary operation is ever retried or replayed here.
            Err(_) => {}
        }
    }
    let params = Map::from_iter([
        ("protocolVersion".to_owned(), json!(LEGACY_VERSIONS[0])),
        ("capabilities".to_owned(), json!({})),
        (
            "clientInfo".to_owned(),
            json!({"name": "API Caffeine", "version": client_version}),
        ),
    ]);
    let value = session.request("initialize", params, None, None).await?;
    let version = value
        .get("protocolVersion")
        .and_then(Value::as_str)
        .filter(|v| LEGACY_VERSIONS.contains(v))
        .map(str::to_owned)
        .ok_or_else(|| unsupported(INCOMPATIBLE))?;
    finish(session, NegotiatedEra::Legacy, &version, value).await
}

async fn finish(
    session: &Session,
    era: NegotiatedEra,
    version: &str,
    value: Map<String, Value>,
) -> Result<Negotiation, McpError> {
    let info = value.get("serverInfo").and_then(Value::as_object);
    let valid = value.get("capabilities").is_some_and(Value::is_object)
        && info.is_some_and(|info| {
            ["name", "version"]
                .iter()
                .all(|k| info.get(*k).is_some_and(Value::is_string))
        })
        && value
            .get("instructions")
            .is_none_or(|i| i.is_null() || i.is_string());
    if !valid {
        return Err(McpError::invalid(
            "The MCP server returned an invalid handshake.",
        ));
    }
    session.configure_protocol(era, version)?;
    if era == NegotiatedEra::Legacy {
        session
            .notify("notifications/initialized", Map::new())
            .await?;
    }
    Ok(Negotiation {
        era,
        version: version.to_owned(),
        discovery: value,
    })
}
