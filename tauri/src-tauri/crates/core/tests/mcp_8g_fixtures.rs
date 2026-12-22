//! The monitor's buffers, titles, filters and exports against what the Dart app produced
//! (`test/migration/slice8g_mcp_monitor_fixtures_test.dart`).

use std::collections::BTreeMap;
use std::sync::Arc;

use api_caffeine_core::mcp::diagnostics::{
    ConsoleLine, Event, NetworkEntry, RpcDirection, RpcFrame, RpcFrameKind,
};
use api_caffeine_core::mcp::monitor::{
    Buffer, Entry, Filter, Kind, Monitor, Side, header_display, iso_time, matches, title,
};
use serde_json::{Map, Value, json};

/// 2026-01-01T00:00:00Z, the instant the fixtures count from.
const EPOCH_2026: u64 = 1_767_225_600_000;

fn fixtures() -> Value {
    serde_json::from_str(include_str!(
        "../../../../../migration/fixtures/mcp_8g.json"
    ))
    .unwrap()
}

fn text(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).map(str::to_owned)
}

fn flag(value: &Value, key: &str) -> bool {
    value.get(key).and_then(Value::as_bool).unwrap_or(false)
}

fn number(value: &Value, key: &str) -> u64 {
    value.get(key).and_then(Value::as_u64).unwrap_or(0)
}

fn direction(name: &str) -> RpcDirection {
    match name {
        "incoming" => RpcDirection::Incoming,
        _ => RpcDirection::Outgoing,
    }
}

fn frame_kind(name: &str) -> RpcFrameKind {
    match name {
        "request" => RpcFrameKind::Request,
        "response" => RpcFrameKind::Response,
        "notification" => RpcFrameKind::Notification,
        _ => RpcFrameKind::Warning,
    }
}

fn frame_of(op: &Value) -> RpcFrame {
    let raw_json = text(op, "text").unwrap();
    RpcFrame {
        direction: direction(&text(op, "direction").unwrap()),
        timestamp: EPOCH_2026 + number(op, "millis"),
        kind: frame_kind(&text(op, "kind").unwrap()),
        id: op.get("id").filter(|id| !id.is_null()).cloned(),
        method: text(op, "method"),
        size: raw_json.len(),
        raw_json,
        paired_id: None,
        meta: Map::new(),
        redacted: flag(op, "redacted"),
    }
}

fn headers(op: &Value, key: &str) -> BTreeMap<String, Vec<String>> {
    op.get(key)
        .and_then(Value::as_object)
        .map(|all| {
            all.iter()
                .map(|(name, values)| {
                    (
                        name.clone(),
                        values
                            .as_array()
                            .unwrap()
                            .iter()
                            .map(|v| v.as_str().unwrap().to_owned())
                            .collect(),
                    )
                })
                .collect()
        })
        .unwrap_or_default()
}

fn network_of(op: &Value) -> NetworkEntry {
    NetworkEntry {
        method: text(op, "method").unwrap_or_else(|| "POST".to_owned()),
        url: text(op, "url").unwrap_or_else(|| "https://example.test".to_owned()),
        status: op.get("status").and_then(Value::as_u64).map(|s| s as u16),
        request_headers: headers(op, "requestHeaders"),
        response_headers: headers(op, "responseHeaders"),
        request_body: text(op, "requestBody"),
        request_truncated: flag(op, "requestTruncated"),
        body: text(op, "body"),
        truncated: flag(op, "truncated"),
        duration_ms: number(op, "durationMs"),
    }
}

fn console_of(op: &Value) -> ConsoleLine {
    ConsoleLine {
        timestamp: EPOCH_2026 + number(op, "millis"),
        text: text(op, "text").unwrap(),
    }
}

fn kind_of(name: &str) -> Kind {
    match name {
        "protocol" => Kind::Protocol,
        "network" => Kind::Network,
        _ => Kind::Console,
    }
}

fn replay(buffer: &mut Buffer, ops: &Value) {
    for op in ops.as_array().unwrap() {
        match op["op"].as_str().unwrap() {
            "frame" => buffer.add_frame(frame_of(op)),
            "network" => buffer.add_network(network_of(op)),
            "console" => buffer.add_console(console_of(op)),
            "clear" => buffer.clear(),
            other => panic!("unknown op {other}"),
        }
    }
}

fn body_json(entry: &Entry) -> Value {
    entry.request_body.as_ref().map_or(Value::Null, |body| {
        json!({
            "text": body.text,
            "size": body.size,
            "truncated": body.truncated,
            "fullAvailable": body.full_available,
        })
    })
}

fn entry_json(entry: &Entry) -> Value {
    let name = |kind: RpcFrameKind| match kind {
        RpcFrameKind::Request => "request",
        RpcFrameKind::Response => "response",
        RpcFrameKind::Notification => "notification",
        RpcFrameKind::Warning => "warning",
    };
    json!({
        "sequence": entry.sequence,
        "text": entry.text,
        "size": entry.size,
        "truncated": entry.truncated,
        "fullAvailable": entry.full_available,
        "pairedSequence": entry.paired_sequence,
        "durationMs": entry.duration_ms,
        "requestBody": body_json(entry),
        "frame": entry.frame.as_ref().map(|f| json!({
            "direction": if f.direction == RpcDirection::Incoming { "incoming" } else { "outgoing" },
            "timestamp": iso_time(f.timestamp),
            "kind": name(f.kind),
            "id": f.id,
            "method": f.method,
            "rawJson": f.raw_json,
            "size": f.size,
            "redacted": f.redacted,
        })),
        "network": entry.network.as_ref().map(|n| json!({
            "method": n.method,
            "url": n.url,
            "status": n.status,
            "body": n.body,
            "truncated": n.truncated,
            "requestBody": n.request_body,
            "requestTruncated": n.request_truncated,
            "durationMs": n.duration_ms,
        })),
        "console": entry.console.as_ref().map(|c| json!({
            "timestamp": iso_time(c.timestamp),
            "text": c.text,
        })),
        "title": title(entry),
    })
}

fn outcome(result: Result<String, api_caffeine_core::mcp::error::McpError>) -> Value {
    match result {
        Ok(text) => json!({"ok": text}),
        Err(error) => json!({"error": error.message}),
    }
}

fn side_of(name: &str) -> Side {
    if name == "request" {
        Side::Request
    } else {
        Side::Response
    }
}

fn noop() -> Arc<dyn Fn() + Send + Sync> {
    Arc::new(|| {})
}

#[test]
fn buffers_keep_what_the_dart_buffer_keeps() {
    for case in fixtures()["buffers"].as_array().unwrap() {
        let name = case["name"].as_str().unwrap();
        let kind = kind_of(case["kind"].as_str().unwrap());
        let mut buffer = Buffer::new(
            case["capacity"].as_u64().unwrap() as usize,
            case["previewBytes"].as_u64().unwrap() as usize,
            case["bodyBudgetBytes"].as_u64().unwrap() as usize,
        );
        replay(&mut buffer, &case["ops"]);

        let entries: Vec<Value> = buffer.entries().map(entry_json).collect();
        assert_eq!(Value::Array(entries), case["entries"], "{name}: entries");
        assert_eq!(json!(buffer.dropped), case["dropped"], "{name}: dropped");
        assert_eq!(
            json!(buffer.retained_body_bytes()),
            case["retained"],
            "{name}: retained"
        );
        for copy in case["copies"].as_array().unwrap() {
            let side = side_of(copy["side"].as_str().unwrap());
            let mut got = outcome(buffer.copy_text(copy["sequence"].as_u64().unwrap(), side));
            got["sequence"] = copy["sequence"].clone();
            got["side"] = copy["side"].clone();
            assert_eq!(&got, copy, "{name}: copy");
        }

        let sequences: Vec<u64> = buffer.entries().map(|e| e.sequence).collect();
        let monitor = match kind {
            Kind::Protocol => {
                Monitor::with_buffers(noop(), buffer, Buffer::default(), Buffer::default())
            }
            Kind::Network => {
                Monitor::with_buffers(noop(), Buffer::default(), buffer, Buffer::default())
            }
            Kind::Console => {
                Monitor::with_buffers(noop(), Buffer::default(), Buffer::default(), buffer)
            }
        };
        let mut loads = Vec::new();
        for sequence in sequences {
            for side in ["request", "response"] {
                let mut got = outcome(monitor.load_full(kind, sequence, side_of(side)));
                got["sequence"] = json!(sequence);
                got["side"] = json!(side);
                loads.push(got);
            }
        }
        assert_eq!(Value::Array(loads), case["loads"], "{name}: loads");
    }
}

#[test]
fn titles_and_filters_match() {
    let fixtures = fixtures();
    let mut buffer = Buffer::default();
    // The same five frames the exporter filtered.
    let ops = fixtures["filterEntries"].as_array().unwrap();
    for entry in ops {
        let frame = &entry["frame"];
        let timestamp = frame["timestamp"].as_str().unwrap();
        assert!(timestamp.starts_with("2026-01-01T00:00:00."));
        buffer.add_frame(RpcFrame {
            direction: direction(frame["direction"].as_str().unwrap()),
            timestamp: EPOCH_2026,
            kind: frame_kind(frame["kind"].as_str().unwrap()),
            id: frame.get("id").filter(|id| !id.is_null()).cloned(),
            method: text(frame, "method"),
            raw_json: text(frame, "rawJson").unwrap(),
            size: frame["size"].as_u64().unwrap() as usize,
            paired_id: None,
            meta: Map::new(),
            redacted: false,
        });
    }
    let entries: Vec<&Entry> = buffer.entries().collect();
    for filter in fixtures["filters"].as_array().unwrap() {
        let wanted = Filter {
            text: filter["query"].as_str().unwrap().to_owned(),
            direction: filter["direction"].as_str().map(direction),
            frame_kind: filter["kind"].as_str().map(frame_kind),
        };
        let got: Vec<u64> = entries
            .iter()
            .filter(|e| matches(e, &wanted))
            .map(|e| e.sequence)
            .collect();
        assert_eq!(json!(got), filter["sequences"], "{filter}");
    }
    for (entry, expected) in entries.iter().zip(ops) {
        assert_eq!(title(entry), expected["title"].as_str().unwrap());
    }

    let mut console = Buffer::default();
    for line in ["first line\nsecond line", &"x".repeat(1500), ""] {
        console.add_console(ConsoleLine {
            timestamp: EPOCH_2026,
            text: line.to_owned(),
        });
    }
    let mut network = Buffer::default();
    network.add_network(NetworkEntry {
        method: "GET".into(),
        url: "https://a.test/x?y=1".into(),
        status: None,
        request_headers: BTreeMap::new(),
        response_headers: BTreeMap::new(),
        request_body: None,
        request_truncated: false,
        body: Some(String::new()),
        truncated: false,
        duration_ms: 0,
    });
    let both: Vec<&Entry> = console.entries().chain(network.entries()).collect();
    let titles: Vec<String> = both.iter().map(|e| title(e)).collect();
    assert_eq!(json!(titles), fixtures["titles"]);
    for case in fixtures["consoleFilters"].as_array().unwrap() {
        let wanted = Filter {
            text: case["query"].as_str().unwrap().to_owned(),
            ..Filter::default()
        };
        let got: Vec<u64> = both
            .iter()
            .filter(|e| matches(e, &wanted))
            .map(|e| e.sequence)
            .collect();
        assert_eq!(json!(got), case["sequences"], "{case}");
    }
}

#[test]
fn exports_are_the_same_text() {
    for case in fixtures()["exports"].as_array().unwrap() {
        let name = case["name"].as_str().unwrap();
        let kind = kind_of(case["kind"].as_str().unwrap());
        let monitor = Monitor::new(noop());
        for op in case["ops"].as_array().unwrap() {
            monitor.add(match op["op"].as_str().unwrap() {
                "frame" => Event::Frame(frame_of(op)),
                "network" => Event::Network(network_of(op)),
                _ => Event::Console(console_of(op)),
            });
        }
        let filter = Filter {
            text: case["query"].as_str().unwrap().to_owned(),
            ..Filter::default()
        };
        assert_eq!(
            outcome(monitor.export(kind, &filter)),
            case["export"],
            "{name}"
        );
    }
}

#[test]
fn header_values_decode_like_dart() {
    for case in fixtures()["headerDisplay"].as_array().unwrap() {
        assert_eq!(
            header_display(case["input"].as_str().unwrap()),
            case["output"].as_str().unwrap()
        );
    }
}

#[test]
fn the_ring_keeps_ten_thousand_and_counts_the_rest() {
    let mut buffer = Buffer::default();
    for index in 0..10_002 {
        buffer.add_frame(frame_of(&json!({
            "direction": "outgoing", "kind": "request", "id": index, "text": "{}",
        })));
    }
    assert_eq!(buffer.entries().count(), 10_000);
    assert_eq!(buffer.entries().next().unwrap().sequence, 2);
    assert_eq!(buffer.dropped, 2);
    assert!(buffer.copy_text(0, Side::Response).is_err());
    assert!(buffer.copy_text(2, Side::Response).is_ok());
}
