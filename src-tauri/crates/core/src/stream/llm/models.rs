//! The list of models a server offers, page by page.

use serde_json::Value;

use super::error::provider_message;
use super::types::{LlmApi, LlmModel, LlmModelList};
use crate::http::{self, NetworkProblem, NetworkSettings, build_client};
use crate::mcp::sanitizer::Sanitizer;
use crate::stream::model::{StreamProblem, StreamProblemReason as Reason, StreamReply};
use crate::stream::prepare::Prepared;
use crate::stream::problem;

const MAX_PAGES: usize = 10;
const MAX_BYTES: usize = 5 * 1024 * 1024;

fn count(value: &Value, names: &[&str]) -> Option<u32> {
    names
        .iter()
        .find_map(|name| value.get(*name).and_then(Value::as_u64))
        .and_then(|n| u32::try_from(n).ok())
}

fn text<'a>(value: &'a Value, name: &str) -> Option<&'a str> {
    value
        .get(name)
        .and_then(Value::as_str)
        .filter(|v| !v.is_empty())
}

/// One entry, or `None` for one that cannot answer a question.
fn model(api: LlmApi, value: &Value) -> Option<LlmModel> {
    let (id, name) = if api == LlmApi::Gemini {
        let generates = value
            .get("supportedGenerationMethods")
            .and_then(Value::as_array)
            .is_none_or(|methods| methods.iter().any(|m| m == "generateContent"));
        if !generates {
            return None;
        }
        let id = text(value, "name")?;
        (
            id.strip_prefix("models/").unwrap_or(id),
            text(value, "displayName"),
        )
    } else {
        (
            text(value, "id")?,
            text(value, "display_name").or_else(|| text(value, "name")),
        )
    };
    Some(LlmModel {
        id: id.to_owned(),
        name: name.unwrap_or(id).to_owned(),
        context_tokens: count(
            value,
            &[
                "context_length",
                "context_window",
                "max_context_length",
                "max_input_tokens",
                "inputTokenLimit",
            ],
        ),
        output_tokens: count(
            value,
            &["max_completion_tokens", "max_tokens", "outputTokenLimit"],
        ),
    })
}

/// The models of one page, and the query that asks for the next.
type Page = (Vec<LlmModel>, Option<(&'static str, String)>);

fn page(api: LlmApi, body: &str) -> Option<Page> {
    let value: Value = serde_json::from_str(body).ok()?;
    let key = if api == LlmApi::Gemini {
        "models"
    } else {
        "data"
    };
    let list = value.get(key)?.as_array()?;
    let models = list.iter().filter_map(|one| model(api, one)).collect();
    let next = match api {
        LlmApi::Gemini => {
            text(&value, "nextPageToken").map(|token| ("pageToken", token.to_owned()))
        }
        LlmApi::AnthropicMessages if value.get("has_more") == Some(&Value::Bool(true)) => {
            text(&value, "last_id").map(|id| ("after_id", id.to_owned()))
        }
        _ => None,
    };
    Some((models, next))
}

fn failed(problem: StreamProblem) -> LlmModelList {
    LlmModelList {
        models: Vec::new(),
        problem: Some(problem),
    }
}

/// Asks for the models with the key and headers of `prepared`. Redirects are not
/// followed: they would take the key along.
pub async fn list(prepared: Prepared, api: LlmApi, settings: &NetworkSettings) -> LlmModelList {
    match all(prepared, api, settings).await {
        Ok(models) => LlmModelList {
            models,
            problem: None,
        },
        Err(problem) => failed(problem),
    }
}

async fn all(
    prepared: Prepared,
    api: LlmApi,
    settings: &NetworkSettings,
) -> Result<Vec<LlmModel>, StreamProblem> {
    let mut sanitizer = Sanitizer::default();
    sanitizer.add_secrets(&prepared.secrets);
    let client = build_client(settings, None)
        .map_err(|failure| problem::problem(Reason::Proxy, failure.message()))?;
    let proxy = settings
        .proxy_url
        .as_deref()
        .is_some_and(|p| !p.trim().is_empty());
    let mut request = prepared.request;
    let size = match api {
        LlmApi::Gemini => Some(("pageSize", "1000")),
        LlmApi::AnthropicMessages => Some(("limit", "1000")),
        LlmApi::OpenaiChat | LlmApi::OpenaiResponses => None,
    };
    if let Some((name, value)) = size {
        request.url.query_pairs_mut().append_pair(name, value);
    }
    let first = request.url.clone();
    let mut models: Vec<LlmModel> = Vec::new();
    let mut read = 0;
    for _ in 0..MAX_PAGES {
        let asked = async {
            let mut response = http::open(&client, &request, false).await?;
            let status = response.status().as_u16();
            let mut body = Vec::new();
            while let Some(chunk) = response
                .chunk()
                .await
                .map_err(|_| NetworkProblem::NoConnection)?
            {
                if read + body.len() + chunk.len() > MAX_BYTES {
                    break;
                }
                body.extend_from_slice(&chunk);
            }
            Ok::<_, NetworkProblem>((status, body))
        };
        let (status, body) = tokio::time::timeout(settings.timeout, asked)
            .await
            .unwrap_or(Err(NetworkProblem::TimedOut))
            .map_err(|error| problem::network(error, proxy))?;
        read += body.len();
        let body = String::from_utf8_lossy(&body);
        if !(200..300).contains(&status) {
            let body = sanitizer.known(&body);
            let said = provider_message(&body);
            let reply = StreamReply {
                status,
                headers: Vec::new(),
                body,
            };
            let mut problem = problem::reply(reply, "", "");
            if let Some(said) = said {
                problem.message = said;
            }
            return Err(problem);
        }
        let Some((found, next)) = page(api, &body) else {
            return Err(problem::problem(
                Reason::NotAStream,
                "The server did not send a model list.",
            ));
        };
        models.extend(found);
        let Some((name, value)) = next else { break };
        request.url = first.clone();
        request.url.query_pairs_mut().append_pair(name, &value);
    }
    models.sort_by(|a, b| a.id.cmp(&b.id));
    models.dedup_by(|a, b| a.id == b.id);
    Ok(models)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_openai_shape() {
        let body = r#"{"object":"list","data":[{"id":"b","context_window":8},{"id":"a"},{}]}"#;
        let (models, next) = page(LlmApi::OpenaiChat, body).unwrap();
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].context_tokens, Some(8));
        assert_eq!(next, None);
    }

    #[test]
    fn follows_anthropic_and_gemini_pages() {
        let body = r#"{"data":[{"id":"c","display_name":"C"}],"has_more":true,"last_id":"c"}"#;
        let (models, next) = page(LlmApi::AnthropicMessages, body).unwrap();
        assert_eq!(models[0].name, "C");
        assert_eq!(next, Some(("after_id", "c".to_owned())));
        let body = r#"{"models":[
            {"name":"models/g","displayName":"G","inputTokenLimit":10,
             "supportedGenerationMethods":["generateContent"]},
            {"name":"models/embed","supportedGenerationMethods":["embedContent"]}],
            "nextPageToken":"t"}"#;
        let (models, next) = page(LlmApi::Gemini, body).unwrap();
        assert_eq!(models.len(), 1);
        assert_eq!(
            (models[0].id.as_str(), models[0].context_tokens),
            ("g", Some(10))
        );
        assert_eq!(next, Some(("pageToken", "t".to_owned())));
    }

    #[test]
    fn anything_else_is_no_list() {
        assert!(page(LlmApi::OpenaiChat, "<html>").is_none());
        assert!(page(LlmApi::OpenaiChat, r#"{"models":[]}"#).is_none());
    }
}
