//! The streaming formats of LLM APIs: what one message adds to the answer.
//! Field names checked against the providers' docs on 2026-12-29, except OpenAI's
//! Responses events.

use serde_json::Value;

use super::model::StreamUsage;

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Delta {
    pub text: String,
    pub reasoning: String,
    pub usage: Option<StreamUsage>,
    /// The end marker of the format.
    pub end: bool,
}

fn text_at<'a>(value: &'a Value, pointer: &str) -> &'a str {
    value.pointer(pointer).and_then(Value::as_str).unwrap_or("")
}

fn usage(value: &Value, sent: &str, received: &str) -> Option<StreamUsage> {
    let count = |key: &str| {
        value
            .get(key)
            .and_then(Value::as_u64)
            .and_then(|n| u32::try_from(n).ok())
    };
    let usage = StreamUsage {
        input: count(sent),
        output: count(received),
    };
    (usage.input.is_some() || usage.output.is_some()).then_some(usage)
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
        usage: value
            .get("usage")
            .and_then(|u| usage(u, "prompt_tokens", "completion_tokens")),
        end: false,
    })
}

/// Anthropic Messages and OpenAI Responses, which both name each event in `type`.
fn typed(value: &Value) -> Option<Delta> {
    let mut delta = Delta::default();
    match value.get("type")?.as_str()? {
        "message_start" => {
            delta.usage = value
                .pointer("/message/usage")
                .and_then(|u| usage(u, "input_tokens", "output_tokens"));
        }
        "content_block_delta" => {
            delta.text = text_at(value, "/delta/text").to_owned();
            delta.reasoning = text_at(value, "/delta/thinking").to_owned();
        }
        "message_delta" => {
            delta.usage = value
                .get("usage")
                .and_then(|u| usage(u, "input_tokens", "output_tokens"));
        }
        "message_stop" => delta.end = true,
        "content_block_start" | "content_block_stop" | "ping" => {}
        "response.output_text.delta" => delta.text = text_at(value, "/delta").to_owned(),
        "response.reasoning_summary_text.delta" => {
            delta.reasoning = text_at(value, "/delta").to_owned();
        }
        "response.completed" => {
            delta.end = true;
            delta.usage = value
                .pointer("/response/usage")
                .and_then(|u| usage(u, "input_tokens", "output_tokens"));
        }
        other if other.starts_with("response.") => {}
        _ => return None,
    }
    Some(delta)
}

/// Google Gemini. Its stream has no end marker but the last chunk's reason.
fn gemini(value: &Value) -> Option<Delta> {
    let candidate = value.get("candidates")?.as_array()?.first()?;
    let mut delta = Delta {
        end: candidate.get("finishReason").is_some_and(Value::is_string),
        usage: value
            .get("usageMetadata")
            .and_then(|u| usage(u, "promptTokenCount", "candidatesTokenCount")),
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

    #[test]
    fn anything_else_is_unknown() {
        for data in ["plain", r#"{"type":"order"}"#, r#"{"body":1}"#] {
            let json = serde_json::from_str(data).ok();
            assert_eq!(read(data, json.as_ref()), None, "{data}");
        }
    }
}
