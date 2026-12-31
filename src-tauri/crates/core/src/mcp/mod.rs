//! MCP Lab. Ports `flutter/lib/modules/mcp_lab`.

pub mod approval;
pub mod connect;
pub mod diagnostics;
pub mod error;
pub mod http;
pub mod launcher;
pub mod model;
pub mod monitor;
pub mod negotiation;
pub mod preferences;
pub mod preview;
pub mod primitives;
pub mod proxy;
pub mod registry;
pub mod sanitizer;
pub mod schema;
pub mod secrets;
pub mod session;
pub(crate) use crate::sse;
pub mod stdio;
pub mod tools;
pub mod trust;
pub mod uri_template;
pub mod validator;
#[cfg(unix)]
mod watchdog;

#[cfg(test)]
mod tests;
