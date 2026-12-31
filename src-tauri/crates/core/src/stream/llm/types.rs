//! The types of a chat that cross to the UI.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::stream::model::{StreamProblem, StreamUsage};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "llm.ts")]
pub enum LlmApi {
    OpenaiResponses,
    #[default]
    OpenaiChat,
    AnthropicMessages,
    Gemini,
}

/// What a request is made of, besides the address, key, headers and messages.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export, export_to = "llm.ts")]
pub struct LlmOptions {
    pub provider: String,
    pub api: LlmApi,
    pub model: String,
    pub instructions: String,
    /// `None`: not sent, as with the next two.
    pub temperature: Option<f64>,
    pub max_tokens: Option<u32>,
    pub effort: Option<String>,
    pub show_reasoning: bool,
    /// A JSON object merged into the body.
    pub extra: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "llm.ts")]
pub enum LlmRole {
    User,
    Assistant,
}

/// An image kept with a chat.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "llm.ts")]
pub struct LlmImage {
    pub id: String,
    pub name: String,
    /// `image/png`, `image/jpeg` or `image/webp`.
    pub media_type: String,
    pub size: u32,
    /// The app made it smaller.
    pub resized: bool,
}

/// One earlier message, or the new question.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "llm.ts")]
pub struct LlmTurn {
    pub role: LlmRole,
    pub text: String,
    #[serde(default)]
    pub images: Vec<LlmImage>,
}

/// Why an answer is over, as its server said it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "type", rename_all = "camelCase")]
#[ts(export, export_to = "llm.ts")]
pub enum LlmStop {
    Complete,
    /// Cut off at the output limit.
    Length,
    Refused {
        reason: String,
    },
    ToolCall,
    Other {
        reason: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "llm.ts")]
pub struct LlmModel {
    pub id: String,
    pub name: String,
    pub context_tokens: Option<u32>,
    pub output_tokens: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "llm.ts")]
pub struct LlmModelList {
    pub models: Vec<LlmModel>,
    /// Why there is no list.
    pub problem: Option<StreamProblem>,
}

/// How an answer came.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "llm.ts")]
pub struct LlmAnswerInfo {
    pub api: LlmApi,
    pub model: String,
    #[serde(default)]
    pub reasoning: String,
    #[serde(default)]
    pub usage: Option<StreamUsage>,
    #[serde(default)]
    pub stop: Option<LlmStop>,
    /// The format's end marker arrived.
    #[serde(default)]
    pub ended: bool,
    #[serde(default)]
    pub stopped_by_user: bool,
    #[serde(default)]
    pub error: Option<String>,
    #[serde(default)]
    pub first_text_ms: Option<u32>,
    #[serde(default)]
    pub total_ms: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "llm.ts")]
pub struct LlmMessage {
    pub id: String,
    pub role: LlmRole,
    pub text: String,
    #[serde(default)]
    pub images: Vec<LlmImage>,
    #[serde(default)]
    #[ts(optional)]
    pub answer: Option<LlmAnswerInfo>,
}

/// A conversation kept on this device. Never the key or the headers.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "llm.ts")]
pub struct LlmChat {
    pub v: u32,
    pub id: String,
    pub title: String,
    /// Milliseconds since 1970, as are the next.
    pub created_at: f64,
    pub updated_at: f64,
    pub messages: Vec<LlmMessage>,
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "llm.ts")]
pub struct LlmChatSummary {
    pub id: String,
    pub title: String,
    pub created_at: f64,
    pub updated_at: f64,
}
