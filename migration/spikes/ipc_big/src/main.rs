//! Spike: how expensive is it to move a 5 MB JSON response from Rust to the webview?
use std::sync::Mutex;
use std::time::Instant;

use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, State};

#[derive(Default)]
struct Body(Mutex<String>);

#[derive(Serialize)]
struct Report {
    compact_bytes: usize,
    pretty_bytes: usize,
    build_ms: u128,
    parse_ms: u128,
    pretty_ms: u128,
    parse_and_pretty_ms: u128,
}

fn make_items(target: usize) -> Value {
    let mut items = Vec::new();
    let mut size = 0usize;
    let mut i = 0u64;
    while size < target {
        let o = json!({
            "id": i, "uuid": format!("{:08x}-1735-4e6e-8441-{:012x}", i, i * 7919),
            "name": format!("Item {i} café ✓"), "active": i % 3 == 0, "score": (i as f64) * 1.37 % 1000.0,
            "tags": ["alpha", "beta", format!("t{}", i % 17)],
            "address": {"street": format!("{i} Main St"), "city": "Springfield", "geo": {"lat": 40.123456789, "lng": -70.987654321}},
            "history": (0..3).map(|k| json!({"at": 1_700_000_000u64 + i * 60 + k, "event": "update", "ok": true})).collect::<Vec<_>>()
        });
        size += o.to_string().len() + 1;
        items.push(o);
        i += 1;
    }
    Value::Array(items)
}

/// Builds a body, then times parse and pretty-print the way the response viewer would.
#[tauri::command]
fn prepare(bytes: usize, body: State<'_, Body>) -> Report {
    let t = Instant::now();
    let compact = make_items(bytes).to_string();
    let build_ms = t.elapsed().as_millis();

    let t = Instant::now();
    let value: Value = serde_json::from_str(&compact).unwrap();
    let parse_ms = t.elapsed().as_millis();
    let t = Instant::now();
    let pretty = serde_json::to_string_pretty(&value).unwrap();
    let pretty_ms = t.elapsed().as_millis();

    // Typed-free path: parse + pretty in one go.
    let t = Instant::now();
    let _ = serde_json::to_string_pretty(&serde_json::from_str::<Value>(&compact).unwrap()).unwrap();
    let both = t.elapsed().as_millis();

    let report = Report { compact_bytes: compact.len(), pretty_bytes: pretty.len(), build_ms, parse_ms, pretty_ms, parse_and_pretty_ms: both };
    *body.0.lock().unwrap() = pretty;
    report
}

#[tauri::command]
fn get_text(body: State<'_, Body>) -> String {
    body.0.lock().unwrap().clone()
}

#[tauri::command]
fn get_bytes(body: State<'_, Body>) -> tauri::ipc::Response {
    tauri::ipc::Response::new(body.0.lock().unwrap().clone().into_bytes())
}

/// First `len` bytes cut at a char boundary: the "send only what is shown" design.
#[tauri::command]
fn get_slice(offset: usize, len: usize, body: State<'_, Body>) -> String {
    let b = body.0.lock().unwrap();
    let mut start = offset.min(b.len());
    while !b.is_char_boundary(start) { start += 1; }
    let mut end = (start + len).min(b.len());
    while !b.is_char_boundary(end) { end -= 1; }
    b[start..end].to_owned()
}

#[tauri::command]
fn finish(text: String, app: AppHandle) {
    if let Ok(path) = std::env::var("SPIKE_OUT") {
        let _ = std::fs::write(path, text);
    }
    app.exit(0);
}

fn main() {
    tauri::Builder::default()
        .manage(Body::default())
        .invoke_handler(tauri::generate_handler![prepare, get_text, get_bytes, get_slice, finish])
        .run(tauri::generate_context!())
        .expect("run");
}
