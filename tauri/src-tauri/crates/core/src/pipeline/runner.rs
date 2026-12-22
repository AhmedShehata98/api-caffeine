//! Runs one definition, step by step. Port of `pipeline_runner.dart`.
//! Fixtures: `migration/fixtures/pipeline_7b_runner.json`.
//!
//! Dart moved large work to isolates it could kill. Here it runs on a blocking thread whose
//! result is dropped on cancel or timeout; the work itself is bounded by the size limits.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::future::Future;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;
use tokio::time::Instant;
use tokio_util::sync::CancellationToken;
use ts_rs::TS;

use super::assertions::{AssertionResult, AssertionStatus, decode_body, evaluate};
use super::diagnostics::{Diagnostics, describe};
use super::expression::{PathPart, Reference, Responses, extract_references};
use super::model::{Step, parse_definition};
use super::preflight::{Context, expand_environment, validate};
use super::prepare::prepare_step_request;
use super::redactor::{Preview, Rules, redact, redact_expected_values};
use super::sensitivity::{contains_secrets, secret_keys};
use super::summaries::{AssertionSummary, LIMIT, marks, summarize};
use super::values::{SensitivePath, ValueResolver};
use crate::failure::Failure;
use crate::http::{self, HttpResponse};
use crate::request::{HttpRequestDraft, PreparedRequest};
use crate::schema_test::{self, SchemaTestStatus};

/// Bytes of responses a run may hold, and of previews it may return.
pub const RESPONSE_BUDGET: usize = 32 * 1024 * 1024;
const PREVIEW_PER_STEP: usize = 1024 * 1024;

static ACTIVE: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Mutex::default);

/// What the runner needs from the outside world.
pub trait RunHost: Send + Sync {
    /// Whether this user may still send the request.
    fn authorize(&self, request_id: &str) -> impl Future<Output = bool> + Send;
    fn send(
        &self,
        request: &PreparedRequest,
        cancel: &CancellationToken,
        max_response_bytes: usize,
    ) -> impl Future<Output = Result<HttpResponse, Failure>> + Send;
    fn on_step(&self, result: &StepResult);
}

/// One run: a stored definition with the drafts and environment as they are now.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub struct RunInput {
    pub pipeline_id: String,
    #[ts(type = "number")]
    pub format_version: i64,
    #[ts(type = "unknown")]
    pub definition: Value,
    pub request_drafts: HashMap<String, HttpRequestDraft>,
    pub environment: HashMap<String, String>,
    pub secret_environment_keys: HashSet<String>,
    pub default_timeout_ms: u32,
}

/// What the running pipeline tells the webview.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
#[ts(export, export_to = "pipeline.ts")]
pub enum RunEvent {
    Step {
        result: Box<StepResult>,
    },
    /// Answer with `answer_pipeline_authorization` before the step can send.
    Authorize {
        request_id: String,
        call_id: u32,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub enum RunStatus {
    Passed,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub enum SkipReason {
    EarlierFailure,
    Cancelled,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub enum StepStatus {
    Pending,
    Running,
    Passed,
    Failed,
    Skipped,
    Disabled,
    Cancelled,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub enum FailureKind {
    Binding,
    Unauthorized,
    Timeout,
    Transport,
    HttpStatus,
    Assertion,
    Schema,
    ResourceLimit,
    Internal,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub struct SchemaSummary {
    pub status: SchemaTestStatus,
    pub incomplete: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub struct StepResult {
    pub step_id: String,
    pub status: StepStatus,
    pub failure: Option<FailureKind>,
    pub skip_reason: Option<SkipReason>,
    #[ts(type = "number | null")]
    pub duration_ms: Option<u64>,
    pub http_status: Option<u16>,
    pub sensitive_inputs: bool,
    pub response_preview: Option<Preview>,
    pub assertions: Vec<AssertionSummary>,
    pub assertions_truncated: bool,
    pub request: Option<Diagnostics>,
    pub schema: Option<SchemaSummary>,
}

impl StepResult {
    fn new(step_id: &str, status: StepStatus) -> Self {
        Self {
            step_id: step_id.to_owned(),
            status,
            failure: None,
            skip_reason: None,
            duration_ms: None,
            http_status: None,
            sensitive_inputs: false,
            response_preview: None,
            assertions: Vec::new(),
            assertions_truncated: false,
            request: None,
            schema: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "pipeline.ts")]
pub struct RunResult {
    pub status: RunStatus,
    pub steps: Vec<StepResult>,
}

/// Removes the pipeline from the active set however the run ends, also when it is dropped.
struct ActiveRun(String);

impl ActiveRun {
    fn claim(id: &str) -> Option<Self> {
        let mut active = ACTIVE.lock().unwrap_or_else(|e| e.into_inner());
        active.insert(id.to_owned()).then(|| Self(id.to_owned()))
    }
}

impl Drop for ActiveRun {
    fn drop(&mut self) {
        ACTIVE
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&self.0);
    }
}

/// Stopped early: by the user, or by the step's time limit.
enum Stop {
    Cancelled,
    TimedOut,
}

/// Waits for `work` unless the user cancels or the step's time runs out.
async fn within<T>(
    work: impl Future<Output = T>,
    deadline: Instant,
    cancel: &CancellationToken,
) -> Result<T, Stop> {
    if cancel.is_cancelled() {
        return Err(Stop::Cancelled);
    }
    if Instant::now() >= deadline {
        return Err(Stop::TimedOut);
    }
    tokio::select! {
        biased;
        () = cancel.cancelled() => Err(Stop::Cancelled),
        () = tokio::time::sleep_until(deadline) => Err(Stop::TimedOut),
        value = work => Ok(value),
    }
}

/// The same for CPU work, which goes to a blocking thread.
async fn compute<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
    deadline: Instant,
    cancel: &CancellationToken,
) -> Result<Option<T>, Stop> {
    within(tokio::task::spawn_blocking(work), deadline, cancel)
        .await
        .map(Result::ok)
}

pub async fn run(
    input: RunInput,
    host: &impl RunHost,
    cancel: &CancellationToken,
) -> Result<RunResult, Failure> {
    let invalid = || Failure::Validation("Pipeline definition is invalid.".into());
    if !(1_000..=300_000).contains(&input.default_timeout_ms) {
        return Err(Failure::Validation(
            "Timeout must be between 1 and 300 seconds.".into(),
        ));
    }
    let Some(_active) = ActiveRun::claim(&input.pipeline_id) else {
        return Err(Failure::Validation(
            "A run is already active for this pipeline.".into(),
        ));
    };
    let steps = parse_definition(input.format_version, &input.definition).map_err(|_| invalid())?;
    let context = Context {
        available_request_ids: input.request_drafts.keys().cloned().collect(),
        environment_keys: input.environment.keys().cloned().collect(),
        request_drafts: Some(&input.request_drafts),
        environment_values: Some(&input.environment),
        missing_device_secrets: HashSet::new(),
    };
    if !validate(&steps, &context).is_empty() {
        return Err(Failure::Validation("Pipeline has preflight issues.".into()));
    }
    // The last step that reads each step's output, so it can be dropped right after.
    let mut last_use: HashMap<String, usize> = HashMap::new();
    for (index, step) in steps.iter().enumerate().filter(|(_, s)| s.enabled) {
        for reference in extract_references(&step.overrides).map_err(|_| invalid())? {
            if let Reference::Step { step_id, .. } = reference {
                last_use.insert(step_id, index);
            }
        }
    }
    let keys = secret_keys(&input.environment, &input.secret_environment_keys);
    let environment = expand_environment(&input.environment, input.environment.keys());
    let mut secrets: Vec<String> = keys
        .iter()
        .filter_map(|key| environment.get(key).cloned())
        .collect();
    secrets.sort();
    secrets.dedup();

    let mut state = State {
        input: &input,
        environment,
        keys,
        secrets,
        last_use,
        outputs: Responses::new(),
        sensitive_outputs: HashMap::new(),
        retained: HashMap::new(),
        retained_bytes: 0,
        preview_bytes: 0,
    };
    let mut results = Vec::with_capacity(steps.len());
    let (mut stopped, mut cancelled) = (false, false);
    for (index, step) in steps.iter().enumerate() {
        let result = if !step.enabled {
            StepResult::new(&step.id, StepStatus::Disabled)
        } else if stopped || cancel.is_cancelled() {
            cancelled = cancelled || cancel.is_cancelled();
            StepResult {
                skip_reason: Some(if cancelled {
                    SkipReason::Cancelled
                } else {
                    SkipReason::EarlierFailure
                }),
                ..StepResult::new(&step.id, StepStatus::Skipped)
            }
        } else {
            host.on_step(&StepResult::new(&step.id, StepStatus::Running));
            let result = state.step(index, step, host, cancel).await;
            cancelled = result.status == StepStatus::Cancelled;
            stopped = result.status != StepStatus::Passed;
            result
        };
        host.on_step(&result);
        results.push(result);
    }
    let status = if cancelled {
        RunStatus::Cancelled
    } else if stopped {
        RunStatus::Failed
    } else {
        RunStatus::Passed
    };
    Ok(RunResult {
        status,
        steps: results,
    })
}

/// What one step's request came to.
struct Outcome {
    status: StepStatus,
    failure: Option<FailureKind>,
    response: Option<Received>,
    assertions: Vec<AssertionResult>,
    request: Option<Diagnostics>,
    schema: Option<SchemaSummary>,
}

#[derive(Clone)]
struct Received {
    status: u16,
    headers: Vec<(String, Vec<String>)>,
    text: std::sync::Arc<String>,
    valid_utf8: bool,
    size: usize,
}

struct State<'a> {
    input: &'a RunInput,
    environment: HashMap<String, String>,
    keys: HashSet<String>,
    secrets: Vec<String>,
    last_use: HashMap<String, usize>,
    outputs: Responses,
    sensitive_outputs: HashMap<String, Vec<SensitivePath>>,
    retained: HashMap<String, usize>,
    retained_bytes: usize,
    preview_bytes: usize,
}

impl State<'_> {
    async fn step(
        &mut self,
        index: usize,
        step: &Step,
        host: &impl RunHost,
        cancel: &CancellationToken,
    ) -> StepResult {
        let started = Instant::now();
        let timeout = Duration::from_millis(
            step.timeout_ms
                .map_or(u64::from(self.input.default_timeout_ms), |ms| {
                    ms.max(0) as u64
                }),
        );
        let deadline = started + timeout;
        let finish = |status: StepStatus, failure: Option<FailureKind>| StepResult {
            failure,
            duration_ms: Some(started.elapsed().as_millis() as u64),
            ..StepResult::new(&step.id, status)
        };
        let failed = |kind| finish(StepStatus::Failed, Some(kind));
        let was_cancelled = || finish(StepStatus::Cancelled, None);

        match within(host.authorize(&step.request_id), deadline, cancel).await {
            Err(Stop::Cancelled) => return was_cancelled(),
            Err(Stop::TimedOut) => return failed(FailureKind::Timeout),
            Ok(false) => return failed(FailureKind::Unauthorized),
            Ok(true) => {}
        }
        // Preflight guarantees the draft of every enabled step.
        let Some(draft) = self.input.request_drafts.get(&step.request_id) else {
            return failed(FailureKind::Internal);
        };
        let resolver = ValueResolver {
            environment: &self.environment,
            responses: &self.outputs,
            secret_environment_keys: &self.keys,
            sensitive_response_paths: &self.sensitive_outputs,
        };
        let sensitive = contains_secrets(step, draft, &resolver);
        let prepared = prepare_step_request(draft, &step.overrides, &resolver);
        let outcome = self
            .request(step, draft, prepared, sensitive, host, deadline, cancel)
            .await;

        let status_sensitive = marks(&step.sensitive_paths, "status");
        let truncated = outcome.assertions.len() > LIMIT;
        let mut sensitive_output = sensitive || !step.sensitive_paths.is_empty();
        let shown_status = |status: u16| (!status_sensitive).then_some(status);
        let mut result = StepResult {
            http_status: outcome
                .response
                .as_ref()
                .and_then(|r| shown_status(r.status)),
            sensitive_inputs: sensitive,
            assertions: summarize(
                step,
                &outcome.assertions,
                sensitive,
                &self.secrets,
                None,
                &HashMap::new(),
            ),
            assertions_truncated: truncated,
            request: outcome.request.clone(),
            schema: outcome.schema.clone(),
            ..finish(outcome.status, outcome.failure)
        };

        if let Some(response) = &outcome.response {
            let room = PREVIEW_PER_STEP.min(RESPONSE_BUDGET.saturating_sub(self.preview_bytes));
            let preview = self
                .preview(
                    step,
                    response,
                    &outcome.assertions,
                    sensitive,
                    room,
                    deadline,
                    cancel,
                )
                .await;
            match preview {
                _ if cancel.is_cancelled() => result = was_cancelled(),
                Err(Stop::Cancelled) => result = was_cancelled(),
                Err(Stop::TimedOut) => {
                    result = StepResult {
                        schema: outcome.schema.clone(),
                        ..failed(FailureKind::Timeout)
                    };
                }
                Ok(None) => {
                    result = StepResult {
                        schema: outcome.schema.clone(),
                        ..failed(FailureKind::Internal)
                    };
                }
                Ok(Some((preview, assertions))) => {
                    sensitive_output |= preview.contains_sensitive_data;
                    self.preview_bytes += preview.text.len();
                    result = StepResult {
                        http_status: shown_status(response.status),
                        sensitive_inputs: sensitive,
                        response_preview: Some(preview),
                        assertions,
                        assertions_truncated: truncated,
                        request: outcome.request.clone(),
                        schema: outcome.schema.clone(),
                        ..finish(outcome.status, outcome.failure)
                    };
                }
            }
        }

        let expired: Vec<String> = self
            .retained
            .keys()
            .filter(|id| self.last_use.get(*id) == Some(&index))
            .cloned()
            .collect();
        for id in expired {
            self.retained_bytes -= self.retained.remove(&id).unwrap_or(0);
            self.outputs.remove(&id);
            self.sensitive_outputs.remove(&id);
        }

        let Some(response) = outcome.response else {
            return result;
        };
        if result.status != StepStatus::Passed || !self.last_use.contains_key(&step.id) {
            return result;
        }
        self.retained_bytes += response.size;
        if self.retained_bytes > RESPONSE_BUDGET {
            return failed(FailureKind::ResourceLimit);
        }
        let size = response.size;
        match compute(move || output(&response), deadline, cancel).await {
            _ if cancel.is_cancelled() => was_cancelled(),
            Err(Stop::Cancelled) => was_cancelled(),
            Err(Stop::TimedOut) => failed(FailureKind::Timeout),
            Ok(None) => failed(FailureKind::Internal),
            Ok(Some(fields)) => {
                self.outputs.insert(step.id.clone(), fields);
                // An empty path marks everything this step returned.
                let marked = if sensitive_output {
                    vec![Vec::<PathPart>::new()]
                } else {
                    step.sensitive_paths.clone()
                };
                self.sensitive_outputs.insert(step.id.clone(), marked);
                self.retained.insert(step.id.clone(), size);
                result
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn request(
        &self,
        step: &Step,
        draft: &HttpRequestDraft,
        prepared: Result<PreparedRequest, Failure>,
        sensitive: bool,
        host: &impl RunHost,
        deadline: Instant,
        cancel: &CancellationToken,
    ) -> Outcome {
        let mut outcome = Outcome {
            status: StepStatus::Failed,
            failure: None,
            response: None,
            assertions: Vec::new(),
            request: None,
            schema: None,
        };
        macro_rules! stop {
            ($stop:expr) => {{
                match $stop {
                    Stop::Cancelled => outcome.status = StepStatus::Cancelled,
                    Stop::TimedOut => outcome.failure = Some(FailureKind::Timeout),
                }
                return outcome;
            }};
        }
        macro_rules! fail {
            ($kind:expr) => {{
                outcome.failure = Some($kind);
                return outcome;
            }};
        }
        if Instant::now() >= deadline {
            fail!(FailureKind::Timeout);
        }
        if cancel.is_cancelled() {
            stop!(Stop::Cancelled);
        }
        let Ok(prepared) = prepared else {
            fail!(FailureKind::Binding);
        };
        outcome.request = Some(describe(&prepared, sensitive, &self.secrets));
        let room = RESPONSE_BUDGET.saturating_sub(self.retained_bytes).max(1);
        let sent = within(host.send(&prepared, cancel, room), deadline, cancel).await;
        let response = match sent {
            Err(stop) => stop!(stop),
            Ok(_) if cancel.is_cancelled() => stop!(Stop::Cancelled),
            Ok(Err(Failure::ResourceLimit(_))) => fail!(FailureKind::ResourceLimit),
            Ok(Err(_)) => fail!(FailureKind::Transport),
            Ok(Ok(response)) => response,
        };
        let size = response.body.len();
        let (text, valid_utf8) = http::decode_body(&response.body);
        let received = Received {
            status: response.status,
            headers: response.headers,
            text: std::sync::Arc::new(text),
            valid_utf8,
            size,
        };
        let (definitions, seen) = (step.assertions.clone(), received.clone());
        let evaluated = compute(
            move || {
                evaluate(
                    &definitions,
                    i64::from(seen.status),
                    &seen.text,
                    seen.valid_utf8,
                )
            },
            deadline,
            cancel,
        )
        .await;
        let assertions = match evaluated {
            Err(stop) => stop!(stop),
            Ok(None) => fail!(FailureKind::Internal),
            Ok(Some(assertions)) => assertions,
        };
        let mut failure = assertions
            .iter()
            .find(|a| a.status != AssertionStatus::Passed)
            .map(|a| {
                if a.id.is_none() {
                    FailureKind::HttpStatus
                } else {
                    FailureKind::Assertion
                }
            });
        if draft.response_schema_enabled {
            let (source, method, seen) = (
                draft.response_schema_source.clone(),
                draft.method,
                received.clone(),
            );
            let checked = compute(
                move || {
                    let shown = if seen.size > schema_test::MAX_BODY_BYTES {
                        ""
                    } else {
                        seen.text.as_str()
                    };
                    schema_test::validate(
                        &source,
                        shown,
                        seen.size,
                        seen.valid_utf8,
                        method.as_str(),
                        seen.status,
                    )
                },
                deadline,
                cancel,
            )
            .await;
            let checked = match checked {
                Err(stop) => stop!(stop),
                Ok(checked) => checked,
            };
            let status = checked
                .as_ref()
                .map_or(SchemaTestStatus::Incomplete, |c| c.status);
            outcome.schema = Some(SchemaSummary {
                status,
                incomplete: checked.as_ref().is_some_and(|c| c.incomplete),
            });
            if !matches!(status, SchemaTestStatus::Passed | SchemaTestStatus::Skipped) {
                failure = failure.or(Some(FailureKind::Schema));
            }
        }
        outcome.status = if failure.is_some() {
            StepStatus::Failed
        } else {
            StepStatus::Passed
        };
        outcome.failure = failure;
        outcome.response = Some(received);
        outcome.assertions = assertions;
        outcome
    }

    #[allow(clippy::too_many_arguments)]
    async fn preview(
        &self,
        step: &Step,
        response: &Received,
        results: &[AssertionResult],
        sensitive: bool,
        max_bytes: usize,
        deadline: Instant,
        cancel: &CancellationToken,
    ) -> Result<Option<(Preview, Vec<AssertionSummary>)>, Stop> {
        let (step, response, results, secrets) = (
            step.clone(),
            response.clone(),
            results.to_vec(),
            self.secrets.clone(),
        );
        compute(
            move || {
                let rules = Rules {
                    sensitive,
                    sensitive_paths: &step.sensitive_paths,
                    secret_values: &secrets,
                };
                let preview = redact(
                    &response.text,
                    response.valid_utf8,
                    &response.headers,
                    &rules,
                    max_bytes,
                );
                let expected = if preview.truncated {
                    HashMap::new()
                } else {
                    redact_expected_values(
                        &response.text,
                        response.valid_utf8,
                        &response.headers,
                        &rules,
                        &step.assertions,
                    )
                };
                let assertions = summarize(
                    &step,
                    &results,
                    sensitive,
                    &secrets,
                    Some(&preview),
                    &expected,
                );
                (preview, assertions)
            },
            deadline,
            cancel,
        )
        .await
    }
}

/// The fields later steps can refer to.
fn output(response: &Received) -> serde_json::Map<String, Value> {
    let mut headers = serde_json::Map::new();
    for (name, values) in &response.headers {
        headers.insert(name.clone(), Value::from(values.clone()));
    }
    let mut fields = serde_json::Map::new();
    fields.insert("status".into(), Value::from(response.status));
    fields.insert("headers".into(), Value::Object(headers));
    fields.insert("text".into(), Value::String(response.text.to_string()));
    if response.valid_utf8
        && let Some(body) = decode_body(&response.text)
    {
        fields.insert("body".into(), body);
    }
    fields
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::Arc;

    /// Answers from the fixture's script, keyed by the URL path.
    struct Scripted {
        script: Value,
        deny: Vec<String>,
        cancel_on_run: Option<CancellationToken>,
        sent: Mutex<Vec<String>>,
        events: Arc<Mutex<Vec<String>>>,
    }

    impl RunHost for Scripted {
        async fn authorize(&self, request_id: &str) -> bool {
            !self.deny.iter().any(|d| d == request_id)
        }

        async fn send(
            &self,
            request: &PreparedRequest,
            cancel: &CancellationToken,
            _max_response_bytes: usize,
        ) -> Result<HttpResponse, Failure> {
            self.sent.lock().unwrap().push(request.url.to_string());
            let answer = &self.script[request.url.path()];
            if answer["hang"] == true {
                cancel.cancelled().await;
                return Err(http::cancelled());
            }
            match answer["fail"].as_str() {
                Some("transport") => return Err(Failure::Network("Offline".into())),
                Some(_) => return Err(Failure::ResourceLimit("Too big.".into())),
                None => {}
            }
            let headers = answer["headers"]
                .as_object()
                .map(|h| {
                    h.iter()
                        .map(|(k, v)| (k.clone(), serde_json::from_value(v.clone()).unwrap()))
                        .collect()
                })
                .unwrap_or_default();
            // Invalid UTF-8 cannot travel in JSON, so the bytes are made here.
            let mut body = answer["body"].as_str().unwrap().as_bytes().to_vec();
            if answer["validUtf8"] == false {
                body = b"ab\xff".to_vec();
            }
            Ok(HttpResponse {
                status: answer["status"].as_u64().unwrap() as u16,
                reason: None,
                headers,
                body,
                duration: Duration::ZERO,
            })
        }

        fn on_step(&self, result: &StepResult) {
            let status = serde_json::to_value(result.status).unwrap();
            self.events.lock().unwrap().push(format!(
                "{}:{}",
                result.step_id,
                status.as_str().unwrap()
            ));
            if result.status == StepStatus::Running
                && let Some(token) = self.cancel_on_run.clone()
            {
                tokio::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(50)).await;
                    token.cancel();
                });
            }
        }
    }

    /// The fields the Dart fixture records.
    fn shape(run: &RunResult) -> Value {
        let steps: Vec<Value> = run
            .steps
            .iter()
            .map(|s| {
                json!({
                    "stepId": s.step_id,
                    "status": s.status,
                    "failure": s.failure,
                    "skipReason": s.skip_reason,
                    "httpStatus": s.http_status,
                    "sensitiveInputs": s.sensitive_inputs,
                    "preview": s.response_preview.as_ref().map(|p| json!([p.text, p.truncated, p.contains_sensitive_data])),
                    "assertions": s.assertions.iter().map(|a| json!([a.status, a.is_status, a.expected, a.actual])).collect::<Vec<_>>(),
                    "destination": s.request.as_ref().map(|r| r.destination.clone()),
                    "queryNames": s.request.as_ref().map(|r| r.query_names.clone()),
                    "schema": s.schema.as_ref().map(|x| json!([x.status, x.incomplete])),
                })
            })
            .collect();
        json!({ "status": run.status, "steps": steps })
    }

    #[tokio::test]
    async fn runs_match_dart() {
        let fixtures: Value = serde_json::from_str(include_str!(
            "../../../../../../migration/fixtures/pipeline_7b_runner.json"
        ))
        .unwrap();
        let drafts: HashMap<String, HttpRequestDraft> =
            serde_json::from_value(fixtures["requests"].clone()).unwrap();
        let environment: HashMap<String, String> =
            serde_json::from_value(fixtures["environment"].clone()).unwrap();
        let mut wrong = Vec::new();
        for case in fixtures["scenarios"].as_array().unwrap() {
            let name = case["name"].as_str().unwrap();
            let cancel = CancellationToken::new();
            if case["cancelBefore"] == true {
                cancel.cancel();
            }
            let host = Scripted {
                script: case["script"].clone(),
                deny: serde_json::from_value(case["deny"].clone()).unwrap(),
                cancel_on_run: (case["cancel"] == true).then(|| cancel.clone()),
                sent: Mutex::default(),
                events: Arc::default(),
            };
            let input = RunInput {
                pipeline_id: format!("p-{name}"),
                format_version: 1,
                definition: case["definition"].clone(),
                request_drafts: drafts.clone(),
                environment: environment.clone(),
                secret_environment_keys: serde_json::from_value(case["secretKeys"].clone())
                    .unwrap(),
                default_timeout_ms: case["defaultMs"].as_u64().unwrap() as u32,
            };
            let got = run(input, &host, &cancel).await;
            let (error, result) = match &got {
                Ok(run) => (Value::Null, shape(run)),
                Err(e) => (json!(e.to_string()), Value::Null),
            };
            for (what, want, got) in [
                ("error", &case["error"], &error),
                ("result", &case["result"], &result),
                ("sent", &case["sent"], &json!(*host.sent.lock().unwrap())),
                (
                    "events",
                    &case["events"],
                    &json!(*host.events.lock().unwrap()),
                ),
            ] {
                if want != got {
                    wrong.push(format!("{name} {what}\n  want {want}\n  got  {got}"));
                }
            }
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    }

    #[tokio::test]
    async fn one_run_per_pipeline() {
        let held = ActiveRun::claim("busy");
        assert!(held.is_some());
        assert!(ActiveRun::claim("busy").is_none());
        drop(held);
        assert!(ActiveRun::claim("busy").is_some());
    }
}
