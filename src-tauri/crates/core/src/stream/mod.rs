//! Streaming connections (SSE, later WebSocket and WebRTC). See docs/features/streaming/.

pub mod call_page;
pub mod chats;
mod checks;
pub mod llm;
mod log;
pub mod model;
mod path;
mod peer;
pub mod practice;
mod prepare;
mod problem;
mod project;
pub mod registry;
mod session;
mod socketio;
mod sse_client;
mod ws_client;

/// Connections that may be open at once.
pub const MAX_LIVE: usize = 10;
/// Message logs kept, of live and closed connections.
pub const MAX_LOGS: usize = 10;
pub const MAX_ROWS: usize = 5_000;
pub const MAX_LOG_BYTES: usize = 50 * 1024 * 1024;
pub const MAX_MESSAGE_BYTES: usize = 16 * 1024 * 1024;
