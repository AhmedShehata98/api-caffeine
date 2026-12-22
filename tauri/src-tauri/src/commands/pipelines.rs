//! Running pipelines. The webview loads the project data and decides who may send;
//! Rust runs the steps (port of `pipeline_runner.dart`).

use std::collections::{HashMap, HashSet};
use std::sync::{Mutex, MutexGuard};

use api_caffeine_core::failure::Failure;
use api_caffeine_core::http::{self, HttpResponse, NetworkSettings};
use api_caffeine_core::pipeline::authoring::{self, EditableBinding, ResponseField};
use api_caffeine_core::pipeline::diagnostics::Diagnostics;
use api_caffeine_core::pipeline::duplicate::duplicate_definition;
use api_caffeine_core::pipeline::editor::{self, StepDetails, StepEdit};
use api_caffeine_core::pipeline::model::parse_definition;
use api_caffeine_core::pipeline::overrides::{self, AssertionInput, OverrideInput};
use api_caffeine_core::pipeline::preflight::{self, Context, Issue};
use api_caffeine_core::pipeline::runner::{
    self, RunEvent, RunHost, RunInput, RunResult, StepResult,
};
use api_caffeine_core::request::{HttpRequestDraft, PreparedRequest};
use serde_json::Value;
use tauri::State;
use tauri::ipc::Channel;
use tokio::sync::oneshot;
use tokio_util::sync::CancellationToken;

use super::settings::SettingsState;

#[derive(Default)]
struct Run {
    cancel: CancellationToken,
    /// Authorization questions waiting for the webview's answer.
    waiting: HashMap<u32, oneshot::Sender<bool>>,
    next_call: u32,
}

#[derive(Default)]
pub struct PipelinesState {
    runs: Mutex<HashMap<String, Run>>,
}

impl PipelinesState {
    fn runs(&self) -> MutexGuard<'_, HashMap<String, Run>> {
        self.runs.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// Forgets the run when the command ends, however it ends.
struct RunGuard<'a> {
    state: &'a PipelinesState,
    id: String,
}

impl Drop for RunGuard<'_> {
    fn drop(&mut self) {
        self.state.runs().remove(&self.id);
    }
}

struct Host<'a> {
    state: &'a PipelinesState,
    run_id: &'a str,
    network: NetworkSettings,
    events: Channel<RunEvent>,
}

impl RunHost for Host<'_> {
    async fn authorize(&self, request_id: &str) -> bool {
        let (sender, answer) = oneshot::channel();
        let call_id = {
            let mut runs = self.state.runs();
            let Some(run) = runs.get_mut(self.run_id) else {
                return false;
            };
            run.next_call += 1;
            run.waiting.insert(run.next_call, sender);
            run.next_call
        };
        let asked = self.events.send(RunEvent::Authorize {
            request_id: request_id.to_owned(),
            call_id,
        });
        // No webview to ask, or no answer: not allowed.
        asked.is_ok() && answer.await.unwrap_or(false)
    }

    async fn send(
        &self,
        request: &PreparedRequest,
        cancel: &CancellationToken,
        max_response_bytes: usize,
    ) -> Result<HttpResponse, Failure> {
        http::send(request, &self.network, cancel, Some(max_response_bytes)).await
    }

    fn on_step(&self, result: &StepResult) {
        // A webview that went away misses updates; the run's result still returns.
        let _ = self.events.send(RunEvent::Step {
            result: Box::new(result.clone()),
        });
    }
}

#[tauri::command]
pub async fn run_pipeline(
    pipelines: State<'_, PipelinesState>,
    settings: State<'_, SettingsState>,
    run_id: String,
    input: RunInput,
    on_event: Channel<RunEvent>,
) -> Result<RunResult, Failure> {
    let cancel = {
        let mut runs = pipelines.runs();
        if runs.contains_key(&run_id) {
            return Err(Failure::Validation(
                "A run is already active for this pipeline.".into(),
            ));
        }
        runs.entry(run_id.clone()).or_default().cancel.clone()
    };
    let _guard = RunGuard {
        state: &pipelines,
        id: run_id.clone(),
    };
    let host = Host {
        state: &pipelines,
        run_id: &run_id,
        network: settings.network(),
        events: on_event,
    };
    runner::run(input, &host, &cancel).await
}

#[tauri::command]
pub fn answer_pipeline_authorization(
    pipelines: State<'_, PipelinesState>,
    run_id: String,
    call_id: u32,
    allowed: bool,
) {
    let sender = pipelines
        .runs()
        .get_mut(&run_id)
        .and_then(|run| run.waiting.remove(&call_id));
    if let Some(sender) = sender {
        // The step may have timed out meanwhile.
        let _ = sender.send(allowed);
    }
}

/// Stops a run. Nothing happens when it already finished.
#[tauri::command]
pub fn cancel_pipeline(pipelines: State<'_, PipelinesState>, run_id: String) {
    if let Some(run) = pipelines.runs().get(&run_id) {
        run.cancel.cancel();
    }
}

/// A copy of a stored definition under `new_ids`, one per step, references rewritten.
#[tauri::command]
pub fn duplicate_pipeline_definition(
    format_version: i64,
    definition: Value,
    new_ids: Vec<String>,
) -> Result<Value, Failure> {
    duplicate_definition(format_version, &definition, &new_ids)
        .map_err(|_| Failure::Validation("Pipeline definition cannot be duplicated.".into()))
}

#[tauri::command]
pub fn edit_pipeline_definition(
    format_version: i64,
    definition: Value,
    edit: StepEdit,
) -> Result<Value, Failure> {
    editor::edit_definition(format_version, &definition, &edit)
        .map_err(|message| Failure::Validation(message.into()))
}

/// IDs of the steps that read a response of `step_id`.
#[tauri::command]
pub fn pipeline_dependents(
    format_version: i64,
    definition: Value,
    step_id: String,
) -> Result<Vec<String>, Failure> {
    editor::dependents(format_version, &definition, &step_id)
        .map_err(|message| Failure::Validation(message.into()))
}

#[tauri::command]
pub fn describe_pipeline_steps(
    format_version: i64,
    definition: Value,
    drafts: HashMap<String, HttpRequestDraft>,
) -> Result<HashMap<String, StepDetails>, Failure> {
    editor::describe_steps(format_version, &definition, &drafts)
        .map_err(|message| Failure::Validation(message.into()))
}

/// Saved URLs with paths and queries hidden, in the same order.
#[tauri::command]
pub fn saved_destinations(urls: Vec<String>) -> Vec<String> {
    urls.iter()
        .map(|url| editor::saved_destination(url))
        .collect()
}

/// What would stop the pipeline from running with this project data.
#[tauri::command]
pub fn check_pipeline(
    format_version: i64,
    definition: Value,
    drafts: HashMap<String, HttpRequestDraft>,
    environment: HashMap<String, String>,
    missing_secrets: Vec<String>,
) -> Result<Vec<Issue>, Failure> {
    let steps = parse_definition(format_version, &definition)
        .map_err(|error| Failure::Validation(error.0.into()))?;
    let context = Context {
        available_request_ids: drafts.keys().cloned().collect(),
        environment_keys: environment.keys().cloned().collect(),
        request_drafts: Some(&drafts),
        environment_values: Some(&environment),
        missing_device_secrets: missing_secrets.into_iter().collect(),
    };
    Ok(preflight::validate(&steps, &context))
}

/// The stored form of what an override dialog holds, or why it is refused.
#[tauri::command]
pub fn build_override(input: OverrideInput) -> Result<Value, Failure> {
    overrides::build_override(&input).map_err(|message| Failure::Validation(message.into()))
}

#[tauri::command]
pub fn build_assertion(input: AssertionInput) -> Result<Value, Failure> {
    overrides::build_assertion(&input).map_err(|message| Failure::Validation(message.into()))
}

#[tauri::command]
pub fn editable_bindings(text: String, json: bool) -> Vec<EditableBinding> {
    authoring::editable_bindings(&text, json)
}

#[tauri::command]
pub fn valid_expressions(expressions: Vec<String>) -> Vec<bool> {
    authoring::valid_expressions(&expressions)
}

#[tauri::command]
pub fn sample_response_fields(text: String) -> Vec<ResponseField> {
    authoring::sample_fields(&text)
}

/// Async: preparing a large body must not block the window.
#[tauri::command]
pub async fn preview_step_request(
    format_version: i64,
    definition: Value,
    step_id: String,
    draft: HttpRequestDraft,
    environment: HashMap<String, String>,
    secret_keys: HashSet<String>,
) -> Result<Option<Diagnostics>, Failure> {
    Ok(authoring::preview_step_request(
        format_version,
        &definition,
        &step_id,
        &draft,
        &environment,
        &secret_keys,
    ))
}
