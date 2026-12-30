//! The two WebSocket examples of the practice server: a chat room and live prices. All
//! content is made up.

use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use futures_util::{SinkExt as _, StreamExt as _};
use serde_json::{Value, json};
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;
use tokio::sync::broadcast::{self, error::RecvError};
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::derive_accept_key;
use tokio_tungstenite::tungstenite::protocol::{Role, WebSocketConfig};

/// The largest message the examples read.
const MAX_MESSAGE: usize = 64 * 1024;
const BOT: &str = "Barista";
const TYPING_AFTER: Duration = Duration::from_millis(300);
const ANSWERS_AFTER: Duration = Duration::from_millis(900);
const PRICES_EVERY: Duration = Duration::from_millis(500);

const REPLIES: [&str; 3] = [
    "Noted. One flat white coming up.",
    "We have oat milk again.",
    "Your order is ready at the counter.",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Example {
    Chat,
    Prices,
}

impl Example {
    pub fn named(name: &str) -> Option<Example> {
        match name {
            "chat" => Some(Example::Chat),
            "prices" => Some(Example::Prices),
            _ => None,
        }
    }
}

/// What one member says to the others.
#[derive(Clone)]
struct Said {
    from: u64,
    text: String,
    /// Typing is not shown to the one who types.
    to_sender: bool,
}

/// The chat room, shared by every connection to one server.
pub struct Room {
    said: broadcast::Sender<Said>,
    members: AtomicU64,
    messages: AtomicU64,
}

impl Default for Room {
    fn default() -> Room {
        Room {
            said: broadcast::Sender::new(64),
            members: AtomicU64::new(0),
            messages: AtomicU64::new(0),
        }
    }
}

/// The barista is not a member: it has no number of its own.
const NOBODY: u64 = 0;

impl Room {
    fn say(&self, from: u64, to_sender: bool, body: &Value) {
        // Nobody listening is not an error.
        let _ = self.said.send(Said {
            from,
            text: body.to_string(),
            to_sender,
        });
    }

    fn message(&self, from: &str, text: &str, client_id: Option<&Value>) -> Value {
        let number = self.messages.fetch_add(1, Ordering::SeqCst) + 1;
        let mut body = json!({
            "type": "message",
            "id": format!("m{number}"),
            "from": from,
            "text": text,
        });
        if let Some(id) = client_id {
            body["clientId"] = id.clone();
        }
        body
    }
}

/// Answers the upgrade, then serves the example until the app has gone.
pub async fn serve(
    mut socket: TcpStream,
    example: Example,
    key: &str,
    name: Option<&str>,
    room: Arc<Room>,
) {
    let head = format!(
        "HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\n\
         sec-websocket-accept: {}\r\n\r\n",
        derive_accept_key(key.as_bytes())
    );
    if socket.write_all(head.as_bytes()).await.is_err() {
        return;
    }
    let config = WebSocketConfig::default()
        .max_message_size(Some(MAX_MESSAGE))
        .max_frame_size(Some(MAX_MESSAGE));
    let socket = WebSocketStream::from_raw_socket(socket, Role::Server, Some(config)).await;
    match example {
        Example::Chat => chat(socket, name.unwrap_or("You"), room).await,
        Example::Prices => prices(socket).await,
    }
}

async fn send(socket: &mut WebSocketStream<TcpStream>, text: String) -> bool {
    socket.send(Message::text(text)).await.is_ok()
}

/// A JSON message, or plain text taken as the text of one.
fn read(text: &str) -> Value {
    serde_json::from_str::<Value>(text)
        .ok()
        .filter(Value::is_object)
        .unwrap_or_else(|| json!({ "type": "message", "text": text }))
}

/// Answers when there is nobody else to talk to.
fn answer(room: Arc<Room>, to: usize) {
    tokio::spawn(async move {
        tokio::time::sleep(TYPING_AFTER).await;
        room.say(NOBODY, true, &json!({ "type": "typing", "from": BOT }));
        tokio::time::sleep(ANSWERS_AFTER).await;
        let body = room.message(BOT, REPLIES[to % REPLIES.len()], None);
        room.say(NOBODY, true, &body);
    });
}

async fn chat(mut socket: WebSocketStream<TcpStream>, name: &str, room: Arc<Room>) {
    let me = room.members.fetch_add(1, Ordering::SeqCst) + 1;
    let mut others = room.said.subscribe();
    let welcome = room.message(
        BOT,
        "Welcome to the practice room. Say something and I will answer.",
        None,
    );
    if !send(&mut socket, welcome.to_string()).await {
        return;
    }
    let mut answered = 0;
    loop {
        tokio::select! {
            said = others.recv() => match said {
                Ok(said) => {
                    if (said.to_sender || said.from != me) && !send(&mut socket, said.text).await {
                        return;
                    }
                }
                Err(RecvError::Lagged(_)) => {}
                Err(RecvError::Closed) => return,
            },
            received = socket.next() => match received {
                Some(Ok(Message::Text(text))) => {
                    let body = read(&text);
                    match body["type"].as_str() {
                        Some("typing") => {
                            room.say(me, false, &json!({ "type": "typing", "from": name }));
                        }
                        Some("message") => {
                            let text = body["text"].as_str().unwrap_or_default();
                            let sent = room.message(name, text, body.get("id"));
                            room.say(me, true, &sent);
                            if room.said.receiver_count() == 1 {
                                answer(Arc::clone(&room), answered);
                                answered += 1;
                            }
                        }
                        // Anything else is passed on as it is.
                        _ => room.say(me, true, &body),
                    }
                }
                Some(Ok(Message::Binary(_))) => {
                    let body = json!({ "type": "error", "text": "The room takes text only." });
                    if !send(&mut socket, body.to_string()).await {
                        return;
                    }
                }
                // A close is answered by reading once more; then the stream ends.
                Some(Ok(_)) => {}
                Some(Err(_)) | None => return,
            },
        }
    }
}

/// Two prices that wander without randomness.
fn price(step: u32) -> Value {
    let wave = |period: f64| (f64::from(step) / period).sin();
    let round = |value: f64| (value * 100.0).round() / 100.0;
    json!({
        "coffee": round(4.2 + 0.3 * wave(9.0) + 0.05 * wave(1.9)),
        "sugar": round(1.1 + 0.08 * wave(17.0)),
    })
}

async fn prices(mut socket: WebSocketStream<TcpStream>) {
    let hint = json!({ "type": "info", "text": "Send {\"type\":\"subscribe\"} to get prices." });
    if !send(&mut socket, hint.to_string()).await {
        return;
    }
    let mut every = tokio::time::interval(PRICES_EVERY);
    let mut subscribed = false;
    let mut step = 0u32;
    loop {
        tokio::select! {
            _ = every.tick(), if subscribed => {
                if !send(&mut socket, price(step).to_string()).await {
                    return;
                }
                step = step.wrapping_add(1);
            }
            received = socket.next() => match received {
                Some(Ok(Message::Text(text))) => match read(&text)["type"].as_str() {
                    Some("subscribe") => {
                        subscribed = true;
                        every.reset_immediately();
                    }
                    Some("unsubscribe") => subscribed = false,
                    _ => {}
                },
                Some(Ok(_)) => {}
                Some(Err(_)) | None => return,
            },
        }
    }
}
