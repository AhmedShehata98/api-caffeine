//! Ported API Caffeine logic. Nothing here depends on `tauri`, so it tests fast.
//! Module names follow `lib/modules` in the Flutter app.

pub mod connectivity;
pub(crate) mod dart_uri;
pub mod drafts;
pub mod environment_secrets;
pub mod failure;
pub mod graphql;
pub mod http;
pub mod import;
pub mod item_secrets;
pub mod json_format;
pub mod legacy_import;
pub mod links;
pub mod mcp;
pub mod mind_map;
pub mod pipeline;
pub mod release_notes;
pub mod request;
pub mod response_format;
pub mod schema_test;
pub mod secrets;
pub mod selection;
pub mod send;
pub mod settings;
pub mod sse;
pub mod stream;
pub mod variables;
pub mod websocket;
