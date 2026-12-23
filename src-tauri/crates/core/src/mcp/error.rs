//! MCP failures. Ports `mcp_failure.dart` and `mcp_error_mapper.dart`.
//! Server and OS error text is never copied into a message.

use std::sync::LazyLock;
use std::time::{Duration, SystemTime};

use regex::Regex;
use serde::Serialize;
use serde_json::Value;
use ts_rs::TS;

use super::sanitizer::Sanitizer;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts", rename = "McpFailureKind")]
pub enum Kind {
    Network,
    Auth,
    Validation,
    Storage,
    Unexpected,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export, export_to = "mcp.ts", rename = "McpErrorCode")]
pub enum Code {
    Unreachable,
    AuthRequired,
    RateLimited,
    ProtocolVersionUnsupported,
    HeaderMismatch,
    MissingCapability,
    ToolNotFound,
    InvalidParams,
    SchemaUnportable,
    StoreUnavailable,
    ProcessExited,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mcp.ts")]
pub struct McpError {
    pub kind: Kind,
    /// Absent for failures the Dart app raised without an MCP code.
    pub code: Option<Code>,
    pub message: String,
    #[ts(type = "number | null")]
    pub retry_after_ms: Option<u64>,
    pub supported_versions: Option<Vec<String>>,
    pub exit_code: Option<i32>,
    /// Sanitized before it gets here.
    pub stderr_tail: Option<String>,
}

static UNKNOWN_TOOL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i-u:unknown tool)|(?i-u:tool).*(?i-u:not found)|(?i-u:no (?:such )?tool)")
        .expect("valid pattern")
});

impl McpError {
    pub fn new(kind: Kind, code: Option<Code>, message: impl Into<String>) -> McpError {
        McpError {
            kind,
            code,
            message: message.into(),
            retry_after_ms: None,
            supported_versions: None,
            exit_code: None,
            stderr_tail: None,
        }
    }

    pub fn unreachable(message: impl Into<String>) -> McpError {
        McpError::new(Kind::Network, Some(Code::Unreachable), message)
    }

    pub fn invalid(message: impl Into<String>) -> McpError {
        McpError::new(Kind::Validation, Some(Code::InvalidParams), message)
    }

    pub fn unexpected(message: impl Into<String>) -> McpError {
        McpError::new(Kind::Unexpected, None, message)
    }

    /// A JSON-RPC error object the server answered with.
    pub fn rpc(
        code: i64,
        message: &str,
        data: Option<&Value>,
        method: &str,
        sanitizer: &Sanitizer,
    ) -> McpError {
        if matches!(code, -32602 | -32002) {
            return if method == "resources/read" {
                McpError::invalid("Resource not found.")
            } else if UNKNOWN_TOOL.is_match(message) {
                McpError::new(Kind::Validation, Some(Code::ToolNotFound), "Unknown tool.")
            } else {
                McpError::invalid("Invalid parameters.")
            };
        }
        let network = |code, message: &str| McpError::new(Kind::Network, Some(code), message);
        match code {
            -32020 => network(
                Code::HeaderMismatch,
                "MCP request headers do not match the request.",
            ),
            -32021 => network(
                Code::MissingCapability,
                "The server requires an unsupported client capability.",
            ),
            -32022 => McpError {
                supported_versions: data
                    .and_then(|d| d.get("supported"))
                    .and_then(Value::as_array)
                    .map(|list| {
                        list.iter()
                            .filter_map(Value::as_str)
                            .map(|v| sanitizer.text(v))
                            .collect()
                    }),
                ..network(
                    Code::ProtocolVersionUnsupported,
                    "The server does not support this protocol version.",
                )
            },
            _ => McpError::unexpected("The MCP server rejected the request."),
        }
    }

    /// A status outside 2xx.
    pub fn http(status: u16, retry_after: Option<&str>) -> McpError {
        McpError::http_at(status, retry_after, SystemTime::now())
    }

    pub(super) fn http_at(status: u16, retry_after: Option<&str>, now: SystemTime) -> McpError {
        match status {
            401 | 403 => McpError::new(
                Kind::Auth,
                Some(Code::AuthRequired),
                "Sign in to this MCP server to continue.",
            ),
            429 => McpError {
                retry_after_ms: retry_after.and_then(|value| {
                    let delay = match value.trim().parse::<u64>() {
                        Ok(seconds) => Duration::from_secs(seconds),
                        Err(_) => {
                            let date = httpdate::parse_http_date(value).ok()?;
                            // Dart reads the two-digit year of an RFC 850 date
                            // literally, so such a date is always in the past.
                            if value.contains('-') {
                                Duration::ZERO
                            } else {
                                date.duration_since(now).unwrap_or_default()
                            }
                        }
                    };
                    u64::try_from(delay.as_millis()).ok()
                }),
                ..McpError::new(
                    Kind::Network,
                    Some(Code::RateLimited),
                    "The MCP server is rate limiting requests.",
                )
            },
            404 => McpError::unreachable("MCP session expired. Reconnect to continue."),
            _ => McpError::unreachable(format!("MCP HTTP request failed ({status}).")),
        }
    }

    pub fn process_exited(exit_code: i32, stderr: &str, sanitizer: &Sanitizer) -> McpError {
        McpError {
            exit_code: Some(exit_code),
            stderr_tail: Some(last_units(&sanitizer.text(stderr), 8192).to_owned()),
            ..McpError::new(
                Kind::Unexpected,
                Some(Code::ProcessExited),
                format!("MCP server process exited ({exit_code})."),
            )
        }
    }
}

/// The last `limit` UTF-16 code units, without splitting a character.
pub(super) fn last_units(text: &str, limit: usize) -> &str {
    let mut units = 0;
    for (at, c) in text.char_indices().rev() {
        units += c.len_utf16();
        if units > limit {
            return &text[at + c.len_utf8()..];
        }
    }
    text
}
