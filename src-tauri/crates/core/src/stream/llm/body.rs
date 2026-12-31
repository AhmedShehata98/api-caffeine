//! The body of a question, in each API's own shape. Fields checked against the
//! providers' docs on 2026-12-31. Messages are sent exactly as they were typed.

use serde_json::{Map, Value, json};

use super::types::{LlmApi, LlmOptions, LlmRole};
use crate::failure::Failure;

/// Anthropic needs a limit; this one when none is set.
const ANTHROPIC_MAX_TOKENS: u32 = 8192;

/// An image as it goes out.
pub struct Image {
    pub media_type: String,
    pub base64: String,
}

pub struct Turn {
    pub role: LlmRole,
    pub text: String,
    pub images: Vec<Image>,
}

impl Image {
    fn data_url(&self) -> String {
        format!("data:{};base64,{}", self.media_type, self.base64)
    }

    fn part(&self, api: LlmApi) -> Value {
        match api {
            LlmApi::OpenaiResponses => {
                json!({"type": "input_image", "image_url": self.data_url()})
            }
            LlmApi::OpenaiChat => {
                json!({"type": "image_url", "image_url": {"url": self.data_url()}})
            }
            LlmApi::AnthropicMessages => json!({
                "type": "image",
                "source": {"type": "base64", "media_type": self.media_type, "data": self.base64},
            }),
            LlmApi::Gemini => {
                json!({"inlineData": {"mimeType": self.media_type, "data": self.base64}})
            }
        }
    }
}

fn text_part(api: LlmApi, role: LlmRole, text: &str) -> Value {
    match (api, role) {
        (LlmApi::Gemini, _) => json!({"text": text}),
        (LlmApi::OpenaiResponses, LlmRole::User) => json!({"type": "input_text", "text": text}),
        (LlmApi::OpenaiResponses, LlmRole::Assistant) => {
            json!({"type": "output_text", "text": text})
        }
        _ => json!({"type": "text", "text": text}),
    }
}

/// Images first, then the text.
fn parts(api: LlmApi, turn: &Turn) -> Vec<Value> {
    let mut parts: Vec<Value> = turn.images.iter().map(|image| image.part(api)).collect();
    if !turn.text.is_empty() {
        parts.push(text_part(api, turn.role, &turn.text));
    }
    parts
}

fn message(api: LlmApi, turn: &Turn) -> Value {
    let role = match (turn.role, api) {
        (LlmRole::User, _) => "user",
        (LlmRole::Assistant, LlmApi::Gemini) => "model",
        (LlmRole::Assistant, _) => "assistant",
    };
    if api == LlmApi::Gemini {
        return json!({"role": role, "parts": parts(api, turn)});
    }
    // Many compatible servers only take plain text for what needs no parts.
    let content = match api {
        LlmApi::OpenaiChat | LlmApi::AnthropicMessages if turn.images.is_empty() => {
            Value::from(turn.text.clone())
        }
        _ => Value::from(parts(api, turn)),
    };
    json!({"role": role, "content": content})
}

fn object(value: Value) -> Map<String, Value> {
    match value {
        Value::Object(map) => map,
        _ => Map::new(),
    }
}

fn responses(options: &LlmOptions, turns: &[Turn]) -> Map<String, Value> {
    let input: Vec<Value> = turns
        .iter()
        .map(|t| message(LlmApi::OpenaiResponses, t))
        .collect();
    // `store` is true unless it is sent: the conversation would stay with them.
    let mut body = object(json!({
        "model": options.model,
        "input": input,
        "stream": true,
        "store": false,
    }));
    if !options.instructions.is_empty() {
        body.insert("instructions".into(), options.instructions.clone().into());
    }
    if let Some(max) = options.max_tokens {
        body.insert("max_output_tokens".into(), max.into());
    }
    let mut reasoning = Map::new();
    if let Some(effort) = &options.effort {
        reasoning.insert("effort".into(), effort.clone().into());
    }
    if options.show_reasoning {
        reasoning.insert("summary".into(), "auto".into());
    }
    if !reasoning.is_empty() {
        body.insert("reasoning".into(), reasoning.into());
    }
    body
}

fn chat(options: &LlmOptions, turns: &[Turn]) -> Map<String, Value> {
    let mut messages: Vec<Value> = Vec::new();
    if !options.instructions.is_empty() {
        messages.push(json!({"role": "system", "content": options.instructions}));
    }
    messages.extend(turns.iter().map(|t| message(LlmApi::OpenaiChat, t)));
    let mut body = object(json!({
        "model": options.model,
        "messages": messages,
        "stream": true,
        "stream_options": {"include_usage": true},
    }));
    if let Some(max) = options.max_tokens {
        // The old name is what compatible servers know.
        let name = match options.provider.as_str() {
            "openai" | "azure" => "max_completion_tokens",
            _ => "max_tokens",
        };
        body.insert(name.into(), max.into());
    }
    if let Some(effort) = &options.effort {
        body.insert("reasoning_effort".into(), effort.clone().into());
    }
    body
}

fn anthropic(options: &LlmOptions, turns: &[Turn]) -> Map<String, Value> {
    let messages: Vec<Value> = turns
        .iter()
        .map(|t| message(LlmApi::AnthropicMessages, t))
        .collect();
    let mut body = object(json!({
        "model": options.model,
        "max_tokens": options.max_tokens.unwrap_or(ANTHROPIC_MAX_TOKENS),
        "messages": messages,
        "stream": true,
    }));
    if !options.instructions.is_empty() {
        body.insert("system".into(), options.instructions.clone().into());
    }
    if let Some(effort) = &options.effort {
        body.insert("output_config".into(), json!({"effort": effort}));
    }
    // Older models refuse this, so it is off until asked for.
    if options.show_reasoning {
        body.insert(
            "thinking".into(),
            json!({"type": "adaptive", "display": "summarized"}),
        );
    }
    body
}

fn gemini(options: &LlmOptions, turns: &[Turn]) -> Map<String, Value> {
    let contents: Vec<Value> = turns.iter().map(|t| message(LlmApi::Gemini, t)).collect();
    let mut body = object(json!({"contents": contents}));
    if !options.instructions.is_empty() {
        body.insert(
            "systemInstruction".into(),
            json!({"parts": [{"text": options.instructions}]}),
        );
    }
    let mut config = Map::new();
    if let Some(temperature) = options.temperature {
        config.insert("temperature".into(), temperature.into());
    }
    if let Some(max) = options.max_tokens {
        config.insert("maxOutputTokens".into(), max.into());
    }
    let mut thinking = Map::new();
    if let Some(effort) = &options.effort {
        thinking.insert("thinkingLevel".into(), effort.to_uppercase().into());
    }
    if options.show_reasoning {
        thinking.insert("includeThoughts".into(), true.into());
    }
    if !thinking.is_empty() {
        config.insert("thinkingConfig".into(), thinking.into());
    }
    if !config.is_empty() {
        body.insert("generationConfig".into(), config.into());
    }
    body
}

/// What "Extra fields" may not change.
const KEPT: [&str; 5] = ["model", "stream", "messages", "input", "contents"];

fn merge(body: &mut Map<String, Value>, extra: &str) -> Result<(), Failure> {
    if extra.trim().is_empty() {
        return Ok(());
    }
    let extra: Map<String, Value> = serde_json::from_str(extra)
        .map_err(|_| Failure::Validation("Extra fields must be a JSON object.".to_owned()))?;
    for (name, value) in extra {
        if KEPT.contains(&name.as_str()) {
            continue;
        }
        if value.is_null() {
            body.shift_remove(&name);
        } else {
            body.insert(name, value);
        }
    }
    Ok(())
}

pub fn build(options: &LlmOptions, turns: &[Turn]) -> Result<Value, Failure> {
    let mut body = match options.api {
        LlmApi::OpenaiResponses => responses(options, turns),
        LlmApi::OpenaiChat => chat(options, turns),
        LlmApi::AnthropicMessages => anthropic(options, turns),
        LlmApi::Gemini => gemini(options, turns),
    };
    if options.api != LlmApi::Gemini
        && let Some(temperature) = options.temperature
    {
        body.insert("temperature".into(), temperature.into());
    }
    merge(&mut body, &options.extra)?;
    Ok(Value::Object(body))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn turns() -> Vec<Turn> {
        let turn = |role, text: &str| Turn {
            role,
            text: text.to_owned(),
            images: Vec::new(),
        };
        let mut first = turn(LlmRole::User, "What is {{this}}?");
        first.images.push(Image {
            media_type: "image/png".to_owned(),
            base64: "QUJD".to_owned(),
        });
        vec![first, turn(LlmRole::Assistant, "A cat.")]
    }

    fn options(api: LlmApi) -> LlmOptions {
        LlmOptions {
            provider: "openai".to_owned(),
            api,
            model: "m".to_owned(),
            instructions: "Be brief.".to_owned(),
            ..LlmOptions::default()
        }
    }

    fn built(options: &LlmOptions) -> Value {
        build(options, &turns()).unwrap()
    }

    #[test]
    fn responses_body() {
        assert_eq!(
            built(&options(LlmApi::OpenaiResponses)),
            json!({
                "model": "m",
                "input": [
                    {"role": "user", "content": [
                        {"type": "input_image", "image_url": "data:image/png;base64,QUJD"},
                        {"type": "input_text", "text": "What is {{this}}?"},
                    ]},
                    {"role": "assistant", "content": [{"type": "output_text", "text": "A cat."}]},
                ],
                "stream": true,
                "store": false,
                "instructions": "Be brief.",
            })
        );
    }

    #[test]
    fn chat_body() {
        assert_eq!(
            built(&options(LlmApi::OpenaiChat)),
            json!({
                "model": "m",
                "messages": [
                    {"role": "system", "content": "Be brief."},
                    {"role": "user", "content": [
                        {"type": "image_url", "image_url": {"url": "data:image/png;base64,QUJD"}},
                        {"type": "text", "text": "What is {{this}}?"},
                    ]},
                    {"role": "assistant", "content": "A cat."},
                ],
                "stream": true,
                "stream_options": {"include_usage": true},
            })
        );
    }

    #[test]
    fn anthropic_body() {
        assert_eq!(
            built(&options(LlmApi::AnthropicMessages)),
            json!({
                "model": "m",
                "max_tokens": 8192,
                "messages": [
                    {"role": "user", "content": [
                        {"type": "image", "source": {
                            "type": "base64", "media_type": "image/png", "data": "QUJD",
                        }},
                        {"type": "text", "text": "What is {{this}}?"},
                    ]},
                    {"role": "assistant", "content": "A cat."},
                ],
                "stream": true,
                "system": "Be brief.",
            })
        );
    }

    #[test]
    fn gemini_body() {
        assert_eq!(
            built(&options(LlmApi::Gemini)),
            json!({
                "contents": [
                    {"role": "user", "parts": [
                        {"inlineData": {"mimeType": "image/png", "data": "QUJD"}},
                        {"text": "What is {{this}}?"},
                    ]},
                    {"role": "model", "parts": [{"text": "A cat."}]},
                ],
                "systemInstruction": {"parts": [{"text": "Be brief."}]},
            })
        );
    }

    #[test]
    fn settings_are_sent_in_each_apis_words() {
        let set = |api| {
            let mut options = options(api);
            options.temperature = Some(0.5);
            options.max_tokens = Some(100);
            options.effort = Some("high".to_owned());
            options.show_reasoning = true;
            built(&options)
        };
        let body = set(LlmApi::OpenaiResponses);
        assert_eq!(body["max_output_tokens"], 100);
        assert_eq!(
            body["reasoning"],
            json!({"effort": "high", "summary": "auto"})
        );
        let body = set(LlmApi::OpenaiChat);
        assert_eq!(body["max_completion_tokens"], 100);
        assert_eq!(body["reasoning_effort"], "high");
        assert_eq!(body["temperature"], 0.5);
        let body = set(LlmApi::AnthropicMessages);
        assert_eq!(body["max_tokens"], 100);
        assert_eq!(body["output_config"], json!({"effort": "high"}));
        assert_eq!(body["thinking"]["type"], "adaptive");
        let body = set(LlmApi::Gemini);
        assert_eq!(
            body["generationConfig"],
            json!({
                "temperature": 0.5,
                "maxOutputTokens": 100,
                "thinkingConfig": {"thinkingLevel": "HIGH", "includeThoughts": true},
            })
        );
        let mut other = options(LlmApi::OpenaiChat);
        other.provider = "groq".to_owned();
        other.max_tokens = Some(7);
        assert_eq!(built(&other)["max_tokens"], 7);
    }

    #[test]
    fn extra_fields_add_and_remove_but_not_the_conversation() {
        let mut options = options(LlmApi::OpenaiChat);
        options.extra =
            r#"{"top_p":0.9,"stream_options":null,"stream":false,"messages":[],"model":"x"}"#
                .to_owned();
        let body = built(&options);
        assert_eq!(body["top_p"], 0.9);
        assert_eq!(body.get("stream_options"), None);
        assert_eq!(body["stream"], true);
        assert_eq!(body["model"], "m");
        assert_eq!(body["messages"].as_array().map(Vec::len), Some(3));
        options.extra = "[1]".to_owned();
        assert!(build(&options, &turns()).is_err());
    }
}
