//! The three event streams of the practice server. All content is made up.

use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;

use super::Acts;
use crate::stream::model::StreamPracticeAct;

const HEAD: &str = "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\n\
    cache-control: no-store\r\nconnection: close\r\n\r\n";

const REASONING: &str = "The question is why coffee helps some people focus. \
    I should name the mechanism first, then what limits it.";
const ANSWER: &str = "Caffeine blocks adenosine, the signal that builds up while you are awake \
    and makes you feel tired. With that signal muted, attention is easier to hold for a few hours. \
    It does not replace sleep: the adenosine is still there when the caffeine wears off.";

/// The pause inside the answer, so there is a silence to see.
const PAUSE_AT: usize = 18;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Example {
    Answer,
    Notifications,
    Values,
}

impl Example {
    pub fn named(name: &str) -> Option<Example> {
        match name {
            "ai" => Some(Example::Answer),
            "notifications" => Some(Example::Notifications),
            "values" => Some(Example::Values),
            _ => None,
        }
    }
}

/// False once the app has gone away.
async fn send(socket: &mut TcpStream, text: &str) -> bool {
    socket.write_all(text.as_bytes()).await.is_ok() && socket.flush().await.is_ok()
}

async fn pause(ms: u64) {
    tokio::time::sleep(Duration::from_millis(ms)).await;
}

fn data(value: &Value) -> String {
    format!("data: {value}\n\n")
}

/// Chunks in the OpenAI chat completion format.
fn chunk(delta: Value) -> String {
    data(&json!({
        "object": "chat.completion.chunk",
        "model": "practice",
        "choices": [{ "index": 0, "delta": delta }],
    }))
}

async fn answer(socket: &mut TcpStream) -> Option<()> {
    let ok = |sent: bool| sent.then_some(());
    ok(send(socket, ": practice stream\n\n").await)?;
    ok(send(socket, &chunk(json!({ "role": "assistant" }))).await)?;
    for word in REASONING.split_inclusive(' ') {
        pause(30).await;
        ok(send(socket, &chunk(json!({ "reasoning_content": word }))).await)?;
    }
    for (at, word) in ANSWER.split_inclusive(' ').enumerate() {
        pause(if at == PAUSE_AT { 1_400 } else { 45 }).await;
        ok(send(socket, &chunk(json!({ "content": word }))).await)?;
    }
    let end = json!({
        "object": "chat.completion.chunk",
        "model": "practice",
        "choices": [{ "index": 0, "delta": {}, "finish_reason": "stop" }],
        "usage": { "prompt_tokens": 14, "completion_tokens": 58, "total_tokens": 72 },
    });
    ok(send(socket, &data(&end)).await)?;
    ok(send(socket, "data: [DONE]\n\n").await)
}

/// Event name, title, text and level, repeated in order.
const NOTICES: [(&str, &str, &str, &str); 4] = [
    ("order", "New order", "Order 1042: two flat whites", "info"),
    (
        "payment",
        "Payment received",
        "€8.40 for order 1042",
        "success",
    ),
    (
        "stock",
        "Running low",
        "Oat milk: 2 cartons left",
        "warning",
    ),
    (
        "payment",
        "Payment failed",
        "Card declined for order 1043",
        "error",
    ),
];

fn notice(id: u64) -> String {
    let (event, title, text, level) =
        NOTICES[usize::try_from((id - 1) % NOTICES.len() as u64).unwrap_or(0)];
    let body = json!({ "title": title, "text": text, "level": level });
    format!("id: {id}\nevent: {event}\n{}", data(&body))
}

/// How long a delayed stream sends nothing.
const DELAY: u64 = 8_000;

/// Does what was asked of a running stream; false when it was to close.
async fn obey(acts: &Acts, stream: &str) -> (bool, bool) {
    let running = |act| act != StreamPracticeAct::Refuse;
    match acts.take(stream, running) {
        Some(StreamPracticeAct::CloseEarly) => (false, false),
        Some(StreamPracticeAct::Delay) => {
            pause(DELAY).await;
            (true, false)
        }
        Some(StreamPracticeAct::SkipId) => (true, true),
        _ => (true, false),
    }
}

/// Goes on after `last_event_id`, as a server that supports resuming does.
async fn notifications(
    socket: &mut TcpStream,
    last_event_id: Option<u64>,
    acts: &Acts,
    stream: &str,
) {
    if !send(socket, "retry: 3000\n\n").await {
        return;
    }
    let mut id = last_event_id.unwrap_or(0);
    loop {
        let (open, skip) = obey(acts, stream).await;
        if !open {
            return;
        }
        id = id.wrapping_add(if skip { 2 } else { 1 }).max(1);
        if !send(socket, &notice(id)).await {
            return;
        }
        pause(1_500).await;
        if id.is_multiple_of(5) && !send(socket, ": keep-alive\n\n").await {
            return;
        }
    }
}

/// Two series that wander without randomness.
fn reading(step: u32) -> Value {
    let wave = |period: f64| (f64::from(step) / period).sin();
    let cpu = 45.0 + 25.0 * wave(7.0) + 6.0 * wave(1.7);
    let memory = 62.0 + 8.0 * wave(23.0);
    json!({ "cpu": cpu.round(), "memory": memory.round() })
}

async fn values(socket: &mut TcpStream, acts: &Acts, stream: &str) {
    let mut step = 0u32;
    while obey(acts, stream).await.0 && send(socket, &data(&reading(step))).await {
        step = step.wrapping_add(1);
        pause(500).await;
    }
}

pub async fn serve(
    mut socket: TcpStream,
    example: Example,
    last_event_id: Option<u64>,
    acts: &Acts,
    stream: &str,
) {
    if !send(&mut socket, HEAD).await {
        return;
    }
    match example {
        Example::Answer => {
            answer(&mut socket).await;
        }
        Example::Notifications => notifications(&mut socket, last_event_id, acts, stream).await,
        Example::Values => values(&mut socket, acts, stream).await,
    }
    let _ = socket.shutdown().await;
}
