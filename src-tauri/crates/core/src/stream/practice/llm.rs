//! A model that needs no key: it streams a made-up answer in the OpenAI chat format and
//! quotes the question, so several turns can be tried.

use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::AsyncWriteExt;
use tokio::net::TcpStream;

const REASONING: &str = "The question is here. I will quote it, then show a list, \
    a table and some code.";

const BODY: &str = "This is the **practice model**. It runs on this computer, so no key is \
    needed and nothing leaves it.\n\n\
    - Each answer quotes your last message\n\
    - Say `error` to see a refusal, or `stop` to end early\n\n\
    | Drink | Caffeine |\n| --- | --- |\n| Espresso | 63 mg |\n| Filter coffee | 95 mg |\n\n\
    ```ts\nconst cups = 2;\nconsole.log(`${cups * 95} mg`);\n```\n";

#[derive(Debug, Clone, Copy)]
pub enum Example {
    Models,
    Chat,
}

impl Example {
    pub fn named(name: &str) -> Option<Example> {
        match name {
            "llm/models" => Some(Example::Models),
            "llm/chat/completions" => Some(Example::Chat),
            _ => None,
        }
    }
}

/// False once the app has gone away.
async fn send(socket: &mut TcpStream, text: &str) -> bool {
    socket.write_all(text.as_bytes()).await.is_ok() && socket.flush().await.is_ok()
}

async fn reply(socket: &mut TcpStream, status: &str, body: &Value) {
    let body = body.to_string();
    let head = format!(
        "HTTP/1.1 {status}\r\ncontent-type: application/json\r\n\
         content-length: {}\r\nconnection: close\r\n\r\n{body}",
        body.len()
    );
    send(socket, &head).await;
}

/// The text of the last user message, and how many images came with it.
fn question(body: &[u8]) -> (String, usize) {
    let value: Value = serde_json::from_slice(body).unwrap_or_default();
    let last = value["messages"]
        .as_array()
        .and_then(|messages| messages.iter().rev().find(|m| m["role"] == "user"));
    let content = last.map(|m| &m["content"]).unwrap_or(&Value::Null);
    if let Some(text) = content.as_str() {
        return (text.to_owned(), 0);
    }
    let parts = content.as_array().map(Vec::as_slice).unwrap_or_default();
    let text = parts.iter().filter_map(|p| p["text"].as_str()).collect();
    let images = parts.iter().filter(|p| p["type"] == "image_url").count();
    (text, images)
}

fn chunk(delta: Value, finish: Option<&str>) -> String {
    let value = json!({
        "object": "chat.completion.chunk",
        "model": "practice",
        "choices": [{ "index": 0, "delta": delta, "finish_reason": finish }],
    });
    format!("data: {value}\n\n")
}

async fn words(socket: &mut TcpStream, field: &str, text: &str) -> bool {
    for word in text.split_inclusive(' ') {
        tokio::time::sleep(Duration::from_millis(25)).await;
        if !send(socket, &chunk(json!({ field: word }), None)).await {
            return false;
        }
    }
    true
}

async fn answer(socket: &mut TcpStream, asked: &str, images: usize) -> bool {
    let head = "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\n\
        cache-control: no-store\r\nconnection: close\r\n\r\n";
    if !send(socket, head).await || !words(socket, "reasoning_content", REASONING).await {
        return false;
    }
    let quoted: String = asked.chars().take(200).collect();
    let mut text = format!("You asked: “{}”", quoted.replace('\n', " "));
    if images > 0 {
        text.push_str(&format!(" with {images} image(s)"));
    }
    text.push_str("\n\n");
    if !words(socket, "content", &text).await {
        return false;
    }
    if asked.to_lowercase().contains("stop") {
        // Closed with no end marker, as a dropped answer is.
        return words(socket, "content", "This answer ends ").await;
    }
    if !words(socket, "content", BODY).await {
        return false;
    }
    let end = json!({
        "object": "chat.completion.chunk",
        "model": "practice",
        "choices": [{ "index": 0, "delta": {}, "finish_reason": "stop" }],
        "usage": { "prompt_tokens": 24, "completion_tokens": 96, "total_tokens": 120 },
    });
    send(socket, &format!("data: {end}\n\ndata: [DONE]\n\n")).await
}

pub async fn serve(mut socket: TcpStream, example: Example, body: &[u8]) {
    match example {
        Example::Models => {
            let list = json!({ "object": "list", "data": [{ "id": "practice" }] });
            reply(&mut socket, "200 OK", &list).await;
        }
        Example::Chat => {
            let (asked, images) = question(body);
            if asked.to_lowercase().contains("error") {
                let error = json!({ "error": {
                    "message": "Rate limit reached for practice. This is what a refusal looks like.",
                    "type": "rate_limit_error",
                } });
                reply(&mut socket, "429 Too Many Requests", &error).await;
            } else {
                answer(&mut socket, &asked, images).await;
            }
        }
    }
    let _ = socket.shutdown().await;
}
