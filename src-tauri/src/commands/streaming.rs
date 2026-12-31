//! Streaming connections. Sessions and secrets live in Rust; the webview names a connection.

use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use api_caffeine_core::failure::Failure;
use api_caffeine_core::stream::call_page::{Answer, CallHost, CallPage, CallPageEvent};
use api_caffeine_core::stream::chats::{ChatPlace, ChatStore, decode_image};
use api_caffeine_core::stream::llm::types::{LlmChat, LlmChatSummary, LlmImage, LlmModelList};
use api_caffeine_core::stream::model::{
    CallPageLink, StreamCallAnswer, StreamCheck, StreamCheckResult, StreamEvent, StreamFault,
    StreamField, StreamIceServer, StreamMapping, StreamPayload, StreamRows, StreamTarget,
    StreamVariables,
};
use api_caffeine_core::stream::registry::{Registry, export_name};
use tauri::ipc::{Channel, Response};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt as _;
use tauri_plugin_opener::OpenerExt as _;

use super::auth::SecretState;
use super::settings::SettingsState;

pub struct StreamState(Registry);

impl StreamState {
    /// `chats` is the folder chats with models are kept in.
    pub fn new(chats: PathBuf) -> StreamState {
        StreamState(Registry::default().keeping_chats(ChatStore::new(chats)))
    }
}

/// `None` for either id means signed out or no project.
#[tauri::command]
pub fn stream_set_scope(
    state: State<'_, StreamState>,
    user_id: Option<String>,
    project_id: Option<String>,
) {
    state.0.set_scope(user_id.zip(project_id));
}

#[tauri::command]
pub fn stream_read_secrets(
    state: State<'_, StreamState>,
    secrets: State<'_, SecretState>,
    project_id: String,
    connection_id: String,
) -> Result<BTreeMap<String, String>, Failure> {
    state
        .0
        .read_secrets(secrets.0.as_ref(), &project_id, &connection_id)
}

#[tauri::command]
pub fn stream_write_secrets(
    state: State<'_, StreamState>,
    secrets: State<'_, SecretState>,
    project_id: String,
    connection_id: String,
    values: BTreeMap<String, String>,
) -> Result<(), Failure> {
    state
        .0
        .write_secrets(secrets.0.as_ref(), &project_id, &connection_id, &values)
}

/// Ends every session. Called when the app exits.
pub fn shutdown(app: &AppHandle) {
    app.state::<StreamState>().0.set_scope(None);
}

/// Returns the session's number; `events` tells what became of it. Async, so the
/// session's task has a runtime to run on.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn stream_connect(
    state: State<'_, StreamState>,
    settings: State<'_, SettingsState>,
    secrets: State<'_, SecretState>,
    target: StreamTarget,
    values: HashMap<String, String>,
    secret_names: Vec<String>,
    missing_secrets: Vec<String>,
    events: Channel<StreamEvent>,
) -> Result<u64, Failure> {
    let variables = StreamVariables {
        values,
        secret_names,
        missing_secrets: missing_secrets.into_iter().collect(),
    };
    state.0.connect(
        secrets.0.as_ref(),
        target,
        &variables,
        settings.network(),
        Arc::new(move |event| {
            // The webview may be gone; there is nobody left to tell.
            let _ = events.send(event);
        }),
    )
}

#[tauri::command]
pub fn stream_disconnect(state: State<'_, StreamState>, connection_id: String) {
    state.0.disconnect(&connection_id);
}

#[tauri::command]
pub fn stream_forget(state: State<'_, StreamState>, connection_id: String) {
    state.0.forget(&connection_id);
}

#[tauri::command]
pub fn stream_rows(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    after: u64,
    limit: usize,
) -> Result<StreamRows, Failure> {
    state.0.rows(&connection_id, session, after, limit)
}

/// One message as bytes: `raw` as it came, or `pretty`.
#[tauri::command]
pub fn stream_message(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    sequence: u64,
    view: String,
) -> Result<Response, Failure> {
    let text = state.0.message(&connection_id, session, sequence, &view)?;
    Ok(Response::new(text.into_bytes()))
}

#[tauri::command]
pub fn stream_search(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    text: String,
) -> Result<Vec<u64>, Failure> {
    state.0.search(&connection_id, session, &text)
}

#[tauri::command]
pub fn stream_set_mapping(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    mapping: StreamMapping,
) -> Result<(), Failure> {
    state.0.set_mapping(&connection_id, session, mapping)
}

#[tauri::command]
pub fn stream_suggest_fields(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
) -> Result<Vec<StreamField>, Failure> {
    state.0.suggest_fields(&connection_id, session)
}

/// Pass or fail for each check, on what the session received so far.
#[tauri::command]
pub fn stream_check(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    checks: Vec<StreamCheck>,
) -> Result<Vec<StreamCheckResult>, Failure> {
    state.0.check(&connection_id, session, checks)
}

/// Sends over an open WebSocket.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn stream_send(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    participant: u8,
    payload: StreamPayload,
    values: HashMap<String, String>,
    secret_names: Vec<String>,
    missing_secrets: Vec<String>,
) -> Result<(), Failure> {
    let variables = StreamVariables {
        values,
        secret_names,
        missing_secrets: missing_secrets.into_iter().collect(),
    };
    state
        .0
        .send(&connection_id, session, participant, payload, &variables)
        .await
}

/// Closes an open WebSocket with a code and reason.
#[tauri::command]
pub async fn stream_close(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    participant: u8,
    code: Option<u16>,
    reason: String,
) -> Result<(), Failure> {
    state
        .0
        .close(&connection_id, session, participant, code, reason)
        .await
}

/// Cuts an open WebSocket without a close frame.
#[tauri::command]
pub fn stream_drop(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    participant: u8,
) -> Result<(), Failure> {
    state.0.drop_socket(&connection_id, session, participant)
}

/// Makes one WebSocket misbehave, as a test of the server.
#[tauri::command]
pub fn stream_fault(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    participant: u8,
    fault: StreamFault,
) -> Result<(), Failure> {
    state.0.fault(&connection_id, session, participant, fault)
}

/// Saves the session where the user chooses. `false` when they cancel.
/// The dialog and the write both happen here; the webview never sees a path.
#[tauri::command]
pub async fn stream_export(
    app: AppHandle,
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    name: String,
) -> Result<bool, Failure> {
    let lines = state.0.export(&connection_id, session)?;
    let storage = || {
        Failure::Storage(
            "Could not save the session. Choose another location and try again.".to_owned(),
        )
    };
    let file_name = export_name(&name);
    let picked = tauri::async_runtime::spawn_blocking(move || {
        app.dialog()
            .file()
            .set_title("Export session")
            .set_file_name(file_name)
            .blocking_save_file()
    })
    .await
    .map_err(|_| storage())?;
    let Some(file) = picked else {
        return Ok(false);
    };
    let path = file.into_path().map_err(|_| storage())?;
    tauri::async_runtime::spawn_blocking(move || std::fs::write(path, lines))
        .await
        .map_err(|_| storage())?
        .map_err(|_| storage())?;
    Ok(true)
}

/// Takes the other side's pasted offer or answer.
#[tauri::command]
pub async fn stream_describe(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    text: String,
) -> Result<(), Failure> {
    state.0.describe(&connection_id, session, text).await
}

/// Connects one participant again.
#[tauri::command]
pub async fn stream_join(
    state: State<'_, StreamState>,
    connection_id: String,
    session: u64,
    participant: u8,
) -> Result<(), Failure> {
    state.0.join(&connection_id, session, participant)
}

/// The STUN and TURN servers for a call, which the webview makes itself.
#[tauri::command]
pub fn stream_call_servers(
    state: State<'_, StreamState>,
    secrets: State<'_, SecretState>,
    target: StreamTarget,
    values: HashMap<String, String>,
    secret_names: Vec<String>,
    missing_secrets: Vec<String>,
) -> Result<Vec<StreamIceServer>, Failure> {
    let variables = StreamVariables {
        values,
        secret_names,
        missing_secrets: missing_secrets.into_iter().collect(),
    };
    state
        .0
        .call_servers(secrets.0.as_ref(), &target, &variables)
}

/// Signals a call's offer as the connection is set up to, and returns the answer.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn stream_call_offer(
    state: State<'_, StreamState>,
    settings: State<'_, SettingsState>,
    secrets: State<'_, SecretState>,
    target: StreamTarget,
    values: HashMap<String, String>,
    secret_names: Vec<String>,
    missing_secrets: Vec<String>,
    offer: String,
) -> Result<StreamCallAnswer, Failure> {
    let variables = StreamVariables {
        values,
        secret_names,
        missing_secrets: missing_secrets.into_iter().collect(),
    };
    let posting = state.0.call_offer(
        secrets.0.as_ref(),
        &target,
        &variables,
        settings.network(),
        offer,
    )?;
    posting.await
}

/// Ends the WHIP or WHEP session of a call.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn stream_call_close(
    state: State<'_, StreamState>,
    settings: State<'_, SettingsState>,
    secrets: State<'_, SecretState>,
    target: StreamTarget,
    values: HashMap<String, String>,
    secret_names: Vec<String>,
    missing_secrets: Vec<String>,
    resource: String,
) -> Result<(), Failure> {
    let variables = StreamVariables {
        values,
        secret_names,
        missing_secrets: missing_secrets.into_iter().collect(),
    };
    let closing = state.0.call_close(
        secrets.0.as_ref(),
        &target,
        &variables,
        settings.network(),
        resource,
    )?;
    closing.await
}

/// The call page that is served now, if any.
#[derive(Default)]
pub struct CallPageState(Mutex<Option<CallPage>>);

impl CallPageState {
    fn page(&self) -> std::sync::MutexGuard<'_, Option<CallPage>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// What the call page asks of the app.
struct PageHost {
    app: AppHandle,
    target: StreamTarget,
    variables: StreamVariables,
    events: Channel<CallPageEvent>,
}

impl CallHost for PageHost {
    fn asset(&self, path: &str) -> Option<(Vec<u8>, String)> {
        let asset = self.app.asset_resolver().get(path.to_owned())?;
        // A path that is not there comes back as the app's own page.
        let kind = match path.rsplit('.').next()? {
            "html" => "text/html; charset=utf-8",
            "js" => "text/javascript",
            "css" => "text/css",
            "woff2" => "font/woff2",
            "ttf" => "font/ttf",
            "svg" => "image/svg+xml",
            "png" => "image/png",
            _ => return None,
        };
        Some((asset.bytes, kind.to_owned()))
    }

    fn servers(&self) -> Result<Vec<StreamIceServer>, Failure> {
        let secrets = self.app.state::<SecretState>();
        self.app.state::<StreamState>().0.call_servers(
            secrets.0.as_ref(),
            &self.target,
            &self.variables,
        )
    }

    fn offer(&self, sdp: String) -> Answer<StreamCallAnswer> {
        let secrets = self.app.state::<SecretState>();
        let posting = self.app.state::<StreamState>().0.call_offer(
            secrets.0.as_ref(),
            &self.target,
            &self.variables,
            self.app.state::<SettingsState>().network(),
            sdp,
        );
        Box::pin(async move { posting?.await })
    }

    fn end(&self, resource: String) -> Answer<()> {
        let secrets = self.app.state::<SecretState>();
        let closing = self.app.state::<StreamState>().0.call_close(
            secrets.0.as_ref(),
            &self.target,
            &self.variables,
            self.app.state::<SettingsState>().network(),
            resource,
        );
        Box::pin(async move { closing?.await })
    }

    fn event(&self, event: CallPageEvent) {
        let _ = self.events.send(event);
    }
}

/// Serves a call page for this connection and returns its one-time link. With `browse`
/// the link is opened in the user's browser. It replaces any page before it.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn stream_call_page_open(
    app: AppHandle,
    page: State<'_, CallPageState>,
    target: StreamTarget,
    values: HashMap<String, String>,
    secret_names: Vec<String>,
    missing_secrets: Vec<String>,
    setup: String,
    browse: bool,
    events: Channel<CallPageEvent>,
) -> Result<CallPageLink, Failure> {
    let variables = StreamVariables {
        values,
        secret_names,
        missing_secrets: missing_secrets.into_iter().collect(),
    };
    let host = PageHost {
        app: app.clone(),
        target,
        variables,
        events,
    };
    let served = CallPage::start(setup, Box::new(host))?;
    let url = served.url();
    *page.page() = Some(served);
    // The link is given back either way, so it can be copied into a browser.
    let opened = browse && app.opener().open_url(&url, None::<&str>).is_ok();
    Ok(CallPageLink { url, opened })
}

#[tauri::command]
pub fn stream_call_page_send(page: State<'_, CallPageState>, command: String) {
    if let Some(page) = page.page().as_ref() {
        page.send(command);
    }
}

/// Stops serving the call page.
#[tauri::command]
pub fn stream_call_page_close(page: State<'_, CallPageState>) {
    page.page().take();
}

/// The models the server of a chat connection offers.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn stream_llm_models(
    state: State<'_, StreamState>,
    settings: State<'_, SettingsState>,
    secrets: State<'_, SecretState>,
    target: StreamTarget,
    values: HashMap<String, String>,
    secret_names: Vec<String>,
    missing_secrets: Vec<String>,
) -> Result<LlmModelList, Failure> {
    let variables = StreamVariables {
        values,
        secret_names,
        missing_secrets: missing_secrets.into_iter().collect(),
    };
    state
        .0
        .llm_models(secrets.0.as_ref(), target, &variables, settings.network())
        .await
}

fn stopped() -> Failure {
    Failure::Unexpected("Working with the chat stopped unexpectedly.".to_owned())
}

/// Does `work` on the chats of one connection, away from the main thread.
async fn with_chats<T: Send + 'static>(
    state: State<'_, StreamState>,
    project_id: &str,
    connection_id: &str,
    work: impl FnOnce(&ChatStore, &ChatPlace) -> Result<T, Failure> + Send + 'static,
) -> Result<T, Failure> {
    let (chats, place) = state.0.chats(project_id, connection_id)?;
    tauri::async_runtime::spawn_blocking(move || work(&chats, &place))
        .await
        .map_err(|_| stopped())?
}

#[tauri::command]
pub async fn stream_chats_list(
    state: State<'_, StreamState>,
    project_id: String,
    connection_id: String,
) -> Result<Vec<LlmChatSummary>, Failure> {
    with_chats(state, &project_id, &connection_id, |chats, place| {
        chats.list(place)
    })
    .await
}

#[tauri::command]
pub async fn stream_chat_read(
    state: State<'_, StreamState>,
    project_id: String,
    connection_id: String,
    chat_id: String,
) -> Result<LlmChat, Failure> {
    with_chats(state, &project_id, &connection_id, move |chats, place| {
        chats.read(place, &chat_id)
    })
    .await
}

/// `saved`: the connection is, so its chat outlives the run.
#[tauri::command]
pub async fn stream_chat_save(
    state: State<'_, StreamState>,
    project_id: String,
    connection_id: String,
    saved: bool,
    chat: LlmChat,
) -> Result<(), Failure> {
    with_chats(state, &project_id, &connection_id, move |chats, place| {
        chats.save(place, saved, &chat)
    })
    .await
}

#[tauri::command]
pub async fn stream_chat_delete(
    state: State<'_, StreamState>,
    project_id: String,
    connection_id: String,
    chat_id: String,
) -> Result<(), Failure> {
    with_chats(state, &project_id, &connection_id, move |chats, place| {
        chats.delete(place, &chat_id)
    })
    .await
}

/// `data` is the image as Base64.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn stream_chat_add_image(
    state: State<'_, StreamState>,
    project_id: String,
    connection_id: String,
    saved: bool,
    chat_id: String,
    name: String,
    data: String,
    resized: bool,
) -> Result<LlmImage, Failure> {
    with_chats(state, &project_id, &connection_id, move |chats, place| {
        let bytes = decode_image(&data)?;
        chats.add_image(place, saved, &chat_id, &name, &bytes, resized)
    })
    .await
}

#[tauri::command]
pub async fn stream_chat_image(
    state: State<'_, StreamState>,
    project_id: String,
    connection_id: String,
    chat_id: String,
    image: LlmImage,
) -> Result<Response, Failure> {
    let bytes = with_chats(state, &project_id, &connection_id, move |chats, place| {
        chats.image(place, &chat_id, &image)
    })
    .await?;
    Ok(Response::new(bytes))
}

/// The connection was saved.
#[tauri::command]
pub async fn stream_chats_keep(
    state: State<'_, StreamState>,
    project_id: String,
    connection_id: String,
) -> Result<(), Failure> {
    with_chats(state, &project_id, &connection_id, |chats, place| {
        chats.keep(place)
    })
    .await
}

/// Every chat of one connection.
#[tauri::command]
pub async fn stream_chats_delete(
    state: State<'_, StreamState>,
    project_id: String,
    connection_id: String,
) -> Result<(), Failure> {
    with_chats(state, &project_id, &connection_id, |chats, place| {
        chats.delete_connection(place)
    })
    .await
}

/// Every chat of the signed-in account.
#[tauri::command]
pub async fn stream_chats_clear(
    state: State<'_, StreamState>,
    project_id: String,
) -> Result<(), Failure> {
    state.0.clear_chats(&project_id)
}
