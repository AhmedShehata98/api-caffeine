//! Turns a JSON body into the nodes of the "Mind Map" view.
//! Port of `response_mind_map.dart`; fixtures: `migration/fixtures/mind_map.json`.

use serde::Serialize;
use ts_rs::TS;

use crate::json_format::{Json, dart_double, parse_json};

/// Larger bodies are not drawn.
pub const MAX_BYTES: usize = 256 * 1024;
const MAX_NODES: usize = 1000;
const MAX_DEPTH: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mind_map.ts")]
pub struct MindMapNode {
    pub id: usize,
    pub parent_id: Option<usize>,
    pub label: String,
    pub value: String,
    pub is_scalar: bool,
    pub children: Vec<usize>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "mind_map.ts")]
pub struct MindMap {
    pub nodes: Vec<MindMapNode>,
    /// Why there is no map (too big, not JSON, too deep or too many nodes).
    pub unavailable_reason: Option<String>,
}

fn unavailable(reason: &str) -> MindMap {
    MindMap {
        nodes: Vec::new(),
        unavailable_reason: Some(reason.into()),
    }
}

/// Could the text be JSON at all? (The Mind Map option is offered only then.)
pub fn could_be_json(body: &str) -> bool {
    body.trim_start_matches(crate::request::is_dart_space)
        .chars()
        .next()
        .is_some_and(|c| "{[\"-0123456789tfn".contains(c))
}

pub fn build_mind_map(body: &str, size_bytes: usize) -> MindMap {
    if size_bytes > MAX_BYTES || body.encode_utf16().count() > MAX_BYTES {
        return unavailable("Mind Map supports up to 256 KiB.");
    }
    let Some(root) = parse_json(body) else {
        return unavailable("Mind Map requires valid JSON.");
    };
    let mut nodes = Vec::new();
    match add(&mut nodes, &root, "JSON".into(), None, 1) {
        None => MindMap {
            nodes,
            unavailable_reason: None,
        },
        Some(reason) => unavailable(reason),
    }
}

fn scalar_text(value: &Json) -> String {
    match value {
        Json::Null => "null".into(),
        Json::Bool(b) => b.to_string(),
        Json::Int(i) => i.to_string(),
        Json::Double(d) if d.is_infinite() => {
            if *d > 0.0 { "Infinity" } else { "-Infinity" }.into()
        }
        Json::Double(d) => dart_double(*d),
        Json::Str(s) => String::from_utf16_lossy(s),
        Json::Array(items) => format!("[{}]", items.len()),
        Json::Object(members) => format!("{{{}}}", members.len()),
    }
}

/// `Some(reason)` when the map cannot be completed.
fn add(
    nodes: &mut Vec<MindMapNode>,
    value: &Json,
    label: String,
    parent: Option<usize>,
    depth: usize,
) -> Option<&'static str> {
    if depth > MAX_DEPTH {
        return Some("Mind Map supports up to 64 levels.");
    }
    if nodes.len() == MAX_NODES {
        return Some("Mind Map supports up to 1,000 nodes.");
    }
    let id = nodes.len();
    nodes.push(MindMapNode {
        id,
        parent_id: parent,
        label,
        value: scalar_text(value),
        is_scalar: !matches!(value, Json::Array(_) | Json::Object(_)),
        children: Vec::new(),
    });
    if let Some(parent) = parent {
        nodes[parent].children.push(id);
    }
    match value {
        Json::Object(members) => {
            for (key, child) in members {
                let reason = add(
                    nodes,
                    child,
                    String::from_utf16_lossy(key),
                    Some(id),
                    depth + 1,
                );
                if reason.is_some() {
                    return reason;
                }
            }
        }
        Json::Array(items) => {
            for (i, child) in items.iter().enumerate() {
                let reason = add(nodes, child, format!("[{i}]"), Some(id), depth + 1);
                if reason.is_some() {
                    return reason;
                }
            }
        }
        _ => {}
    }
    None
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;

    fn fixture() -> Value {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../../migration/fixtures/mind_map.json");
        serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap()
    }

    #[test]
    fn build_matches_dart() {
        let fixture = fixture();
        let mut failures = Vec::new();
        for case in fixture["cases"].as_array().unwrap() {
            let body = case["body"].as_str().unwrap();
            let got = build_mind_map(body, body.len());
            let want_reason = case["unavailable"].as_str();
            let want_nodes: Vec<MindMapNode> = case["nodes"]
                .as_array()
                .unwrap()
                .iter()
                .map(|n| MindMapNode {
                    id: n["id"].as_u64().unwrap() as usize,
                    parent_id: n["parentId"].as_u64().map(|p| p as usize),
                    label: n["label"].as_str().unwrap().into(),
                    value: n["value"].as_str().unwrap().into(),
                    is_scalar: n["isScalar"].as_bool().unwrap(),
                    children: n["children"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .map(|c| c.as_u64().unwrap() as usize)
                        .collect(),
                })
                .collect();
            if got.unavailable_reason.as_deref() != want_reason || got.nodes != want_nodes {
                failures.push(format!(
                    "{:?}: got {:?} / {} nodes, want {want_reason:?} / {} nodes",
                    &body[..body.len().min(50)],
                    got.unavailable_reason,
                    got.nodes.len(),
                    want_nodes.len()
                ));
            }
        }
        assert!(failures.is_empty(), "{}", failures.join("\n"));
    }

    #[test]
    fn size_limit_and_json_hint_match_dart() {
        let fixture = fixture();
        let got = build_mind_map("[1]", 300 * 1024);
        assert_eq!(
            got.unavailable_reason.as_deref(),
            fixture["tooBig"].as_str()
        );
        for (text, want) in fixture["couldBeJson"].as_object().unwrap() {
            assert_eq!(could_be_json(text), want.as_bool().unwrap(), "{text:?}");
        }
    }
}
