//! The streaming formats of LLM APIs: what one message adds to the answer.
//! Field names checked against the providers' docs on 2026-12-31.

use serde_json::Value;

use super::types::{LlmApi, LlmStop};
use crate::stream::model::StreamUsage;

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Delta {
    pub text: String,
    pub reasoning: String,
    /// The model's words for why it will not answer.
    pub refusal: String,
    pub usage: Option<StreamUsage>,
    pub stop: Option<LlmStop>,
    /// The server says the answer failed.
    pub error: Option<String>,
    /// The end marker of the format.
    pub end: bool,
}

fn text_at<'a>(value: &'a Value, pointer: &str) -> &'a str {
    value.pointer(pointer).and_then(Value::as_str).unwrap_or("")
}

fn usage(value: &Value, sent: &str, received: &str, reasoning: &str) -> Option<StreamUsage> {
    let count = |pointer: &str| {
        value
            .pointer(pointer)
            .and_then(Value::as_u64)
            .and_then(|n| u32::try_from(n).ok())
    };
    let usage = StreamUsage {
        input: count(sent),
        output: count(received),
        reasoning: count(reasoning),
    };
    (usage.input.is_some() || usage.output.is_some()).then_some(usage)
}

fn chat_usage(value: &Value) -> Option<StreamUsage> {
    usage(
        value,
        "/prompt_tokens",
        "/completion_tokens",
        "/completion_tokens_details/reasoning_tokens",
    )
}

/// Anthropic Messages and OpenAI Responses name the counts alike.
fn token_usage(value: &Value) -> Option<StreamUsage> {
    usage(
        value,
        "/input_tokens",
        "/output_tokens",
        "/output_tokens_details/reasoning_tokens",
    )
}

fn refused(reason: &str) -> LlmStop {
    LlmStop::Refused {
        reason: reason.to_owned(),
    }
}

fn other(reason: &str) -> LlmStop {
    LlmStop::Other {
        reason: reason.to_owned(),
    }
}

fn chat_stop(reason: &str) -> LlmStop {
    match reason {
        "stop" => LlmStop::Complete,
        "length" => LlmStop::Length,
        "content_filter" => refused("Stopped by the content filter."),
        "tool_calls" | "function_call" => LlmStop::ToolCall,
        reason => other(reason),
    }
}

fn anthropic_stop(reason: &str) -> LlmStop {
    match reason {
        "end_turn" | "stop_sequence" => LlmStop::Complete,
        "max_tokens" | "model_context_window_exceeded" => LlmStop::Length,
        "refusal" => refused(""),
        "tool_use" => LlmStop::ToolCall,
        reason => other(reason),
    }
}

fn gemini_stop(reason: &str) -> LlmStop {
    match reason {
        "STOP" => LlmStop::Complete,
        "MAX_TOKENS" => LlmStop::Length,
        "SAFETY" | "RECITATION" | "BLOCKLIST" | "PROHIBITED_CONTENT" | "SPII" | "IMAGE_SAFETY" => {
            refused(reason)
        }
        "MALFORMED_FUNCTION_CALL" | "UNEXPECTED_TOOL_CALL" => LlmStop::ToolCall,
        reason => other(reason),
    }
}

/// OpenAI Chat Completions, which many servers copy.
fn chat(value: &Value) -> Option<Delta> {
    let choices = value.get("choices")?.as_array()?;
    let delta = choices.first().and_then(|c| c.get("delta"));
    // The last chunk with usage has no choices.
    if delta.is_none() && !value.get("usage").is_some_and(Value::is_object) {
        return None;
    }
    let part = |key: &str| {
        delta
            .and_then(|d| d.get(key))
            .and_then(Value::as_str)
            .unwrap_or("")
    };
    let reasoning = match part("reasoning_content") {
        "" => part("reasoning"),
        text => text,
    };
    Some(Delta {
        text: part("content").to_owned(),
        reasoning: reasoning.to_owned(),
        refusal: part("refusal").to_owned(),
        usage: value.get("usage").and_then(chat_usage),
        stop: choices
            .first()
            .and_then(|c| c.get("finish_reason"))
            .and_then(Value::as_str)
            .map(chat_stop),
        ..Delta::default()
    })
}

/// Anthropic Messages and OpenAI Responses, which both name each event in `type`.
fn typed(value: &Value) -> Option<Delta> {
    let mut delta = Delta::default();
    match value.get("type")?.as_str()? {
        "message_start" => {
            delta.usage = value.pointer("/message/usage").and_then(token_usage);
        }
        "content_block_delta" => {
            delta.text = text_at(value, "/delta/text").to_owned();
            delta.reasoning = text_at(value, "/delta/thinking").to_owned();
        }
        "message_delta" => {
            delta.usage = value.get("usage").and_then(token_usage);
            delta.stop = value
                .pointer("/delta/stop_reason")
                .and_then(Value::as_str)
                .map(anthropic_stop);
        }
        "message_stop" => delta.end = true,
        "content_block_start" | "content_block_stop" | "ping" => {}
        "response.output_text.delta" => delta.text = text_at(value, "/delta").to_owned(),
        "response.reasoning_summary_text.delta" | "response.reasoning_text.delta" => {
            delta.reasoning = text_at(value, "/delta").to_owned();
        }
        "response.refusal.delta" => delta.refusal = text_at(value, "/delta").to_owned(),
        end @ ("response.completed" | "response.incomplete" | "response.failed") => {
            delta.end = true;
            delta.usage = value.pointer("/response/usage").and_then(token_usage);
            match end {
                "response.completed" => delta.stop = Some(LlmStop::Complete),
                "response.incomplete" => {
                    delta.stop = Some(
                        match text_at(value, "/response/incomplete_details/reason") {
                            "max_output_tokens" => LlmStop::Length,
                            "content_filter" => refused("Stopped by the content filter."),
                            reason => other(reason),
                        },
                    );
                }
                _ => delta.error = Some(said(value.pointer("/response"))),
            }
        }
        other if other.starts_with("response.") => {}
        _ => return None,
    }
    Some(delta)
}

/// Google Gemini. Its stream has no end marker but the last chunk's reason.
fn gemini(value: &Value) -> Option<Delta> {
    let counted = || {
        value.get("usageMetadata").and_then(|u| {
            usage(
                u,
                "/promptTokenCount",
                "/candidatesTokenCount",
                "/thoughtsTokenCount",
            )
        })
    };
    // A blocked question has no candidates at all.
    if let Some(reason) = value
        .pointer("/promptFeedback/blockReason")
        .and_then(Value::as_str)
    {
        return Some(Delta {
            stop: Some(refused(reason)),
            usage: counted(),
            end: true,
            ..Delta::default()
        });
    }
    let candidate = value.get("candidates")?.as_array()?.first()?;
    let finish = candidate.get("finishReason").and_then(Value::as_str);
    let mut delta = Delta {
        end: finish.is_some(),
        stop: finish.map(gemini_stop),
        usage: counted(),
        ..Delta::default()
    };
    let parts = candidate
        .pointer("/content/parts")
        .and_then(Value::as_array);
    for part in parts.into_iter().flatten() {
        let thought = part.get("thought").and_then(Value::as_bool) == Some(true);
        let target = if thought {
            &mut delta.reasoning
        } else {
            &mut delta.text
        };
        target.push_str(part.get("text").and_then(Value::as_str).unwrap_or(""));
    }
    Some(delta)
}

/// The words of an `error` object, or of the object that should have held one.
fn said(value: Option<&Value>) -> String {
    let words = value.and_then(|v| {
        v.pointer("/error/message")
            .or_else(|| v.get("message"))
            .and_then(Value::as_str)
    });
    words
        .unwrap_or("The server said the answer failed.")
        .to_owned()
}

/// What the message adds, or `None` when it is in none of the formats.
pub fn read(data: &str, json: Option<&Value>) -> Option<Delta> {
    if data.trim() == "[DONE]" {
        return Some(Delta {
            end: true,
            ..Delta::default()
        });
    }
    let value = json?;
    chat(value)
        .or_else(|| gemini(value))
        .or_else(|| typed(value))
}

/// What an answer gained since it was last taken.
#[derive(Debug, Default, PartialEq)]
pub struct Answer {
    /// Only what is new, as is `reasoning`.
    pub text: String,
    pub reasoning: String,
    pub usage: Option<StreamUsage>,
    pub stop: Option<LlmStop>,
    pub error: Option<String>,
    pub ended: bool,
    pub first_text_ms: Option<u32>,
}

/// Reads one named format and keeps what has not been passed on yet.
pub struct Reader {
    api: LlmApi,
    pending: Answer,
    refusal: String,
    changed: bool,
}

impl Reader {
    pub fn new(api: LlmApi) -> Reader {
        Reader {
            api,
            pending: Answer::default(),
            refusal: String::new(),
            changed: false,
        }
    }

    fn delta(&self, data: &str, json: Option<&Value>) -> Option<Delta> {
        if self.api == LlmApi::OpenaiChat && data.trim() == "[DONE]" {
            return Some(Delta {
                end: true,
                ..Delta::default()
            });
        }
        let value = json?;
        let failed = value.get("error").is_some_and(|e| !e.is_null())
            || value.get("type").and_then(Value::as_str) == Some("error");
        if failed {
            return Some(Delta {
                error: Some(said(Some(value))),
                ..Delta::default()
            });
        }
        match self.api {
            LlmApi::OpenaiChat => chat(value),
            LlmApi::OpenaiResponses | LlmApi::AnthropicMessages => typed(value),
            LlmApi::Gemini => gemini(value),
        }
    }

    /// Takes in one message, `ms` after the question was asked.
    pub fn add(&mut self, data: &str, json: Option<&Value>, ms: u32) {
        let Some(delta) = self.delta(data, json) else {
            return;
        };
        let answer = &mut self.pending;
        if !delta.text.is_empty() {
            answer.first_text_ms.get_or_insert(ms);
        }
        self.changed |= !delta.text.is_empty()
            || !delta.reasoning.is_empty()
            || !delta.refusal.is_empty()
            || delta.usage.is_some()
            || delta.stop.is_some()
            || delta.error.is_some()
            || delta.end;
        answer.text.push_str(&delta.text);
        answer.reasoning.push_str(&delta.reasoning);
        self.refusal.push_str(&delta.refusal);
        if let Some(new) = delta.usage {
            let old = answer.usage;
            answer.usage = Some(StreamUsage {
                input: new.input.or(old.and_then(|u| u.input)),
                output: new.output.or(old.and_then(|u| u.output)),
                reasoning: new.reasoning.or(old.and_then(|u| u.reasoning)),
            });
        }
        answer.stop = delta.stop.or(answer.stop.take());
        // A refusal in words is the reason, whatever the stop is called.
        if !self.refusal.is_empty() {
            answer.stop = Some(refused(&self.refusal));
        }
        answer.error = delta.error.or(answer.error.take());
        answer.ended |= delta.end;
    }

    /// Whether the end marker of the format has arrived.
    pub fn ended(&self) -> bool {
        self.pending.ended
    }

    /// What is new, or `None` when nothing is. All but the two texts stay as they are.
    pub fn take(&mut self) -> Option<Answer> {
        if !std::mem::take(&mut self.changed) {
            return None;
        }
        let kept = &self.pending;
        let next = Answer {
            usage: kept.usage,
            stop: kept.stop.clone(),
            error: kept.error.clone(),
            ended: kept.ended,
            first_text_ms: kept.first_text_ms,
            ..Answer::default()
        };
        Some(std::mem::replace(&mut self.pending, next))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Text, reasoning, usage and whether an end marker came, over a whole stream.
    fn joined(lines: &[&str]) -> (String, String, Option<u32>, Option<u32>, bool) {
        let mut all = (String::new(), String::new(), None, None, false);
        for line in lines {
            let json = serde_json::from_str(line).ok();
            let delta = read(line, json.as_ref()).unwrap_or_else(|| panic!("unknown: {line}"));
            all.0.push_str(&delta.text);
            all.1.push_str(&delta.reasoning);
            if let Some(usage) = delta.usage {
                all.2 = usage.input.or(all.2);
                all.3 = usage.output.or(all.3);
            }
            all.4 |= delta.end;
        }
        all
    }

    fn expected() -> (String, String, Option<u32>, Option<u32>, bool) {
        ("Hi there".into(), "Think.".into(), Some(5), Some(7), true)
    }

    #[test]
    fn openai_chat() {
        let stream = [
            r#"{"choices":[{"index":0,"delta":{"role":"assistant","content":""}}],"usage":null}"#,
            r#"{"choices":[{"delta":{"reasoning_content":"Think."}}]}"#,
            r#"{"choices":[{"delta":{"content":"Hi "}}]}"#,
            r#"{"choices":[{"delta":{"content":"there"},"finish_reason":null}]}"#,
            r#"{"choices":[{"delta":{},"finish_reason":"stop"}]}"#,
            r#"{"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":7}}"#,
            "[DONE]",
        ];
        assert_eq!(joined(&stream), expected());
    }

    #[test]
    fn openai_responses() {
        let stream = [
            r#"{"type":"response.created","response":{}}"#,
            r#"{"type":"response.reasoning_summary_text.delta","delta":"Think."}"#,
            r#"{"type":"response.output_text.delta","delta":"Hi there"}"#,
            r#"{"type":"response.completed","response":{"usage":{"input_tokens":5,"output_tokens":7}}}"#,
        ];
        assert_eq!(joined(&stream), expected());
    }

    #[test]
    fn anthropic() {
        let stream = [
            r#"{"type":"message_start","message":{"usage":{"input_tokens":5,"output_tokens":1}}}"#,
            r#"{"type":"content_block_start","index":0,"content_block":{"type":"thinking"}}"#,
            r#"{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"Think."}}"#,
            r#"{"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi there"}}"#,
            r#"{"type":"ping"}"#,
            r#"{"type":"content_block_stop","index":0}"#,
            r#"{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":7}}"#,
            r#"{"type":"message_stop"}"#,
        ];
        assert_eq!(joined(&stream), expected());
    }

    #[test]
    fn gemini_format() {
        let stream = [
            r#"{"candidates":[{"content":{"parts":[{"text":"Think.","thought":true}]}}]}"#,
            r#"{"candidates":[{"content":{"parts":[{"text":"Hi "}]}}]}"#,
            r#"{"candidates":[{"content":{"parts":[{"text":"there"}]},"finishReason":"STOP"}],
                "usageMetadata":{"promptTokenCount":5,"candidatesTokenCount":7}}"#,
        ];
        assert_eq!(joined(&stream), expected());
    }

    /// The whole answer of a named format.
    fn answered(api: LlmApi, lines: &[&str]) -> Answer {
        let mut reader = Reader::new(api);
        let mut all = Answer::default();
        for (ms, line) in (10..).zip(lines) {
            let json = serde_json::from_str(line).ok();
            reader.add(line, json.as_ref(), ms);
            if let Some(part) = reader.take() {
                all.text.push_str(&part.text);
                all.reasoning.push_str(&part.reasoning);
                all.usage = part.usage;
                all.stop = part.stop;
                all.error = part.error;
                all.ended = part.ended;
                all.first_text_ms = part.first_text_ms;
            }
        }
        all
    }

    #[test]
    fn a_reader_takes_each_piece_once() {
        let all = answered(
            LlmApi::OpenaiChat,
            &[
                r#"{"choices":[{"delta":{"content":"Hi "}}]}"#,
                r#"{"choices":[{"delta":{"content":"there"},"finish_reason":"length"}]}"#,
                r#"{"choices":[],"usage":{"prompt_tokens":5,"completion_tokens":7,
                    "completion_tokens_details":{"reasoning_tokens":2}}}"#,
                "[DONE]",
            ],
        );
        assert_eq!(all.text, "Hi there");
        assert_eq!(all.stop, Some(LlmStop::Length));
        assert_eq!(all.usage.and_then(|u| u.reasoning), Some(2));
        assert_eq!(all.first_text_ms, Some(10));
        assert!(all.ended);
    }

    #[test]
    fn refusals_are_said() {
        let words = |api, lines: &[&str]| answered(api, lines).stop;
        assert_eq!(
            words(
                LlmApi::OpenaiResponses,
                &[
                    r#"{"type":"response.refusal.delta","delta":"No."}"#,
                    r#"{"type":"response.completed","response":{}}"#,
                ]
            ),
            Some(refused("No."))
        );
        assert_eq!(
            words(
                LlmApi::OpenaiChat,
                &[r#"{"choices":[{"delta":{"refusal":"No."},"finish_reason":"stop"}]}"#]
            ),
            Some(refused("No."))
        );
        assert_eq!(
            words(
                LlmApi::Gemini,
                &[r#"{"promptFeedback":{"blockReason":"SAFETY"}}"#]
            ),
            Some(refused("SAFETY"))
        );
        assert_eq!(
            words(
                LlmApi::AnthropicMessages,
                &[r#"{"type":"message_delta","delta":{"stop_reason":"refusal"}}"#]
            ),
            Some(refused(""))
        );
    }

    #[test]
    fn a_cut_off_response_says_why() {
        let all = answered(
            LlmApi::OpenaiResponses,
            &[
                r#"{"type":"response.incomplete","response":{"incomplete_details":{"reason":"max_output_tokens"}}}"#,
            ],
        );
        assert_eq!(all.stop, Some(LlmStop::Length));
        assert!(all.ended);
    }

    #[test]
    fn errors_in_the_middle_are_read() {
        let cases = [
            (
                LlmApi::OpenaiChat,
                r#"{"error":{"message":"Busy"},"choices":[]}"#,
            ),
            (
                LlmApi::AnthropicMessages,
                r#"{"type":"error","error":{"type":"overloaded_error","message":"Busy"}}"#,
            ),
            (
                LlmApi::OpenaiResponses,
                r#"{"type":"error","message":"Busy"}"#,
            ),
            (
                LlmApi::OpenaiResponses,
                r#"{"type":"response.failed","response":{"error":{"message":"Busy"}}}"#,
            ),
            (LlmApi::Gemini, r#"{"error":{"message":"Busy"}}"#),
        ];
        for (api, line) in cases {
            assert_eq!(
                answered(api, &[line]).error.as_deref(),
                Some("Busy"),
                "{line}"
            );
        }
    }

    #[test]
    fn anything_else_is_unknown() {
        for data in ["plain", r#"{"type":"order"}"#, r#"{"body":1}"#] {
            let json = serde_json::from_str(data).ok();
            assert_eq!(read(data, json.as_ref()), None, "{data}");
        }
    }
}
