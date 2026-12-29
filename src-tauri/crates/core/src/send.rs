//! Sends a request being edited: checks, resolves variables, sends, and formats the answer.
//! Port of `SendRequestService.call` and the send guard (ENV-03).

use std::collections::{HashMap, HashSet};
use std::time::Duration;

use serde::Serialize;
use tokio_util::sync::CancellationToken;
use ts_rs::TS;

use crate::failure::Failure;
use crate::graphql::{self, GraphqlReply};
use crate::http::{self, NetworkSettings};
use crate::mind_map::could_be_json;
use crate::request::{self, BodyType, HttpRequestDraft};
use crate::response_format::{ResponseSource, format_response_body, response_source};
use crate::schema_test::{self, SchemaTestResult};

/// What the UI needs to show a response. The body stays here, as bytes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SendResult {
    pub status: u16,
    pub reason: Option<String>,
    pub headers: Vec<(String, Vec<String>)>,
    pub body: Vec<u8>,
    pub valid_utf8: bool,
    /// Pretty-printed JSON or XML, or HTML as it is. `None` when the body is shown as it is.
    pub pretty: Option<String>,
    /// The verdict of the response schema test, when the request has one switched on.
    pub schema_test: Option<SchemaTestResult>,
    pub source: Option<BodySource>,
    /// The Mind Map view is offered: the response is JSON, or starts like it.
    pub mind_map_candidate: bool,
    /// What the GraphQL reply says, when the request is a GraphQL request.
    pub graphql: Option<GraphqlReply>,
    pub duration: Duration,
}

/// What kind of text the body is, from its content type. Chooses the highlighting.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "request.ts")]
pub enum BodySource {
    Json,
    Xml,
    Html,
}

/// Runs a request. `missing_secrets` are the names of secret variables with no value on this device.
/// `on_event_stream` is called while the body is still arriving, if the reply is an event stream.
pub async fn send_draft(
    draft: &HttpRequestDraft,
    values: &HashMap<String, String>,
    missing_secrets: &HashSet<String>,
    settings: &NetworkSettings,
    cancel: &CancellationToken,
    on_event_stream: &(dyn Fn() + Sync),
) -> Result<SendResult, Failure> {
    if let Some(failure) = request::missing_secret_failure(draft, missing_secrets) {
        return Err(failure);
    }
    let prepared = request::prepare(draft, values)?;
    let response = http::send_watching(&prepared, settings, cancel, None, on_event_stream).await?;
    let (headers, body) = (response.headers, response.body);
    let (pretty, valid_utf8, schema_test, source, mind_map_candidate, graphql) = {
        let headers = headers.clone();
        let body = body.clone();
        let schema = draft
            .response_schema_enabled
            .then(|| (draft.response_schema_source.clone(), draft.method.as_str()));
        let status = response.status;
        let is_graphql = draft.body.kind == BodyType::Graphql;
        tokio::task::spawn_blocking(move || {
            let (text, valid) = http::decode_body(&body);
            let pretty = format_response_body(&headers, &text);
            let source = response_source(&headers, &text).map(|s| match s {
                ResponseSource::Json => BodySource::Json,
                ResponseSource::Xml => BodySource::Xml,
                ResponseSource::Html => BodySource::Html,
            });
            let candidate = source == Some(BodySource::Json) || could_be_json(&text);
            // A body over the limit is not even handed to the check.
            let schema_test = schema.map(|(source, method)| {
                let shown = if body.len() > schema_test::MAX_BODY_BYTES {
                    ""
                } else {
                    text.as_str()
                };
                schema_test::validate(&source, shown, body.len(), valid, method, status)
            });
            let graphql = is_graphql.then(|| graphql::read_reply(&text));
            (pretty, valid, schema_test, source, candidate, graphql)
        })
        .await
        .map_err(|_| Failure::Unexpected("Something went wrong.".into()))?
    };
    if cancel.is_cancelled() {
        return Err(http::cancelled());
    }
    Ok(SendResult {
        status: response.status,
        reason: response.reason,
        headers,
        body,
        valid_utf8,
        pretty,
        schema_test,
        source,
        mind_map_candidate,
        graphql,
        duration: response.duration,
    })
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "request.ts")]
pub struct HeaderEntry {
    pub name: String,
    pub values: Vec<String>,
}

/// A response without its body. The body is fetched as bytes with `bodyId`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "request.ts")]
pub struct ResponseMeta {
    pub body_id: String,
    pub status: u16,
    pub reason: Option<String>,
    pub headers: Vec<HeaderEntry>,
    pub duration_ms: u32,
    #[ts(type = "number")]
    pub size_bytes: u64,
    pub valid_utf8: bool,
    /// A formatted version of the body exists (`pretty` view).
    pub has_pretty: bool,
    pub schema_test: Option<SchemaTestResult>,
    pub source: Option<BodySource>,
    pub mind_map_candidate: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub graphql: Option<GraphqlReply>,
}

impl SendResult {
    pub fn meta(&self, body_id: String) -> ResponseMeta {
        ResponseMeta {
            body_id,
            status: self.status,
            reason: self.reason.clone(),
            headers: self
                .headers
                .iter()
                .map(|(name, values)| HeaderEntry {
                    name: name.clone(),
                    values: values.clone(),
                })
                .collect(),
            duration_ms: u32::try_from(self.duration.as_millis()).unwrap_or(u32::MAX),
            size_bytes: self.body.len() as u64,
            valid_utf8: self.valid_utf8,
            has_pretty: self.pretty.is_some(),
            schema_test: self.schema_test.clone(),
            source: self.source,
            mind_map_candidate: self.mind_map_candidate,
            graphql: self.graphql.clone(),
        }
    }
}
