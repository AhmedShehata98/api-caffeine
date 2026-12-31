//! Socket.IO on our own codec (plan §15, SP-4): Engine.IO 4 over long-polling or a
//! WebSocket, and Socket.IO 5 on it. Version 2 servers are refused.

pub mod packet;
mod session;
mod transport;

pub use session::{SocketIoRun, hint};
