//! Sending requests. Rust keeps the response bodies; the webview gets the metadata and
//! reads a body as raw bytes when it shows it (decision D15).

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex};

use api_caffeine_core::failure::Failure;
use api_caffeine_core::mind_map::{MindMap, build_mind_map};
use api_caffeine_core::request::HttpRequestDraft;
use api_caffeine_core::schema_test::{PathSegment, json_location};
use api_caffeine_core::send::{ResponseMeta, send_draft};
use tauri::State;
use tauri::ipc::{Channel, Response};
use tokio_util::sync::CancellationToken;

use super::settings::SettingsState;

/// Bodies kept for the webview. The oldest goes first.
const MAX_BODIES: usize = 32;

struct StoredBody {
    raw: Arc<Vec<u8>>,
    pretty: Option<Arc<Vec<u8>>>,
}

#[derive(Default)]
pub struct RequestsState {
    running: Mutex<HashMap<String, CancellationToken>>,
    bodies: Mutex<(HashMap<String, StoredBody>, VecDeque<String>)>,
    next_id: Mutex<u64>,
}

impl RequestsState {
    fn new_body_id(&self) -> String {
        let mut next = self.next_id.lock().unwrap_or_else(|e| e.into_inner());
        *next += 1;
        format!("body-{next}")
    }

    fn store(&self, id: String, body: StoredBody) {
        let mut guard = self.bodies.lock().unwrap_or_else(|e| e.into_inner());
        let (map, order) = &mut *guard;
        map.insert(id.clone(), body);
        order.push_back(id);
        while order.len() > MAX_BODIES {
            if let Some(oldest) = order.pop_front() {
                map.remove(&oldest);
            }
        }
    }
}

/// Removes a running request from the registry when the command ends, however it ends.
struct RunGuard<'a> {
    state: &'a RequestsState,
    id: String,
}

impl Drop for RunGuard<'_> {
    fn drop(&mut self) {
        self.state
            .running
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&self.id);
    }
}

#[tauri::command]
pub async fn send_request(
    requests: State<'_, RequestsState>,
    settings: State<'_, SettingsState>,
    request_id: String,
    draft: HttpRequestDraft,
    values: HashMap<String, String>,
    missing_secrets: Vec<String>,
    event_stream: Channel<()>,
) -> Result<ResponseMeta, Failure> {
    let token = CancellationToken::new();
    {
        let mut running = requests.running.lock().unwrap_or_else(|e| e.into_inner());
        if running.contains_key(&request_id) {
            return Err(Failure::Validation(
                "This request is already running.".into(),
            ));
        }
        running.insert(request_id.clone(), token.clone());
    }
    let _guard = RunGuard {
        state: &requests,
        id: request_id,
    };

    let missing: HashSet<String> = missing_secrets.into_iter().collect();
    let result = send_draft(
        &draft,
        &values,
        &missing,
        &settings.network(),
        &token,
        &|| {
            // The webview may be gone; there is nobody left to tell.
            let _ = event_stream.send(());
        },
    )
    .await?;
    let body_id = requests.new_body_id();
    let meta = result.meta(body_id.clone());
    requests.store(
        body_id,
        StoredBody {
            raw: Arc::new(result.body),
            pretty: result.pretty.map(|p| Arc::new(p.into_bytes())),
        },
    );
    Ok(meta)
}

/// Stops a running request. Nothing happens when it already finished.
#[tauri::command]
pub fn cancel_request(requests: State<'_, RequestsState>, request_id: String) {
    if let Some(token) = requests
        .running
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(&request_id)
    {
        token.cancel();
    }
}

/// The body as bytes: `raw` as received, or `pretty` (formatted text, UTF-8).
#[tauri::command]
pub fn read_response_body(
    requests: State<'_, RequestsState>,
    body_id: String,
    view: String,
) -> Result<Response, Failure> {
    let guard = requests.bodies.lock().unwrap_or_else(|e| e.into_inner());
    let stored = guard.0.get(&body_id).ok_or_else(|| {
        Failure::Validation("This response is no longer available. Send the request again.".into())
    })?;
    let bytes = match view.as_str() {
        "raw" => &stored.raw,
        "pretty" => stored
            .pretty
            .as_ref()
            .ok_or_else(|| Failure::Validation("No formatted view for this response.".into()))?,
        _ => return Err(Failure::Validation("Unknown response view.".into())),
    };
    Ok(Response::new(bytes.as_ref().clone()))
}

#[tauri::command]
pub fn release_response(requests: State<'_, RequestsState>, body_id: String) {
    let mut guard = requests.bodies.lock().unwrap_or_else(|e| e.into_inner());
    guard.0.remove(&body_id);
    guard.1.retain(|id| *id != body_id);
}

/// Where the value at `path` begins in the body, as a UTF-16 offset into the text the webview
/// shows (`raw` or `pretty`). Used to jump to a schema issue.
#[tauri::command]
pub fn response_json_location(
    requests: State<'_, RequestsState>,
    body_id: String,
    view: String,
    path: Vec<PathSegment>,
) -> Result<Option<usize>, Failure> {
    let bytes = {
        let guard = requests.bodies.lock().unwrap_or_else(|e| e.into_inner());
        let stored = guard.0.get(&body_id).ok_or_else(|| {
            Failure::Validation(
                "This response is no longer available. Send the request again.".into(),
            )
        })?;
        match view.as_str() {
            "raw" => Arc::clone(&stored.raw),
            "pretty" => Arc::clone(stored.pretty.as_ref().ok_or_else(|| {
                Failure::Validation("No formatted view for this response.".into())
            })?),
            _ => return Err(Failure::Validation("Unknown response view.".into())),
        }
    };
    Ok(json_location(&String::from_utf8_lossy(&bytes), &path))
}

/// The nodes of the Mind Map view for a stored response.
#[tauri::command]
pub fn response_mind_map(
    requests: State<'_, RequestsState>,
    body_id: String,
) -> Result<MindMap, Failure> {
    let raw = {
        let guard = requests.bodies.lock().unwrap_or_else(|e| e.into_inner());
        let stored = guard.0.get(&body_id).ok_or_else(|| {
            Failure::Validation(
                "This response is no longer available. Send the request again.".into(),
            )
        })?;
        Arc::clone(&stored.raw)
    };
    let (text, _) = api_caffeine_core::http::decode_body(&raw);
    Ok(build_mind_map(&text, raw.len()))
}
