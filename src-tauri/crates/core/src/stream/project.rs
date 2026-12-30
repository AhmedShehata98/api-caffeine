//! A message and the connection's mapping into what a preview draws.

use serde_json::Value;

use super::llm;
use super::model::{StreamMapping, StreamPoint, StreamPreview, StreamPreviewItem};
use super::path::{Path, leaves};

/// The most text one preview item carries; the message itself keeps all of it.
const MAX_TEXT: usize = 64 * 1024;
const MAX_POINTS: usize = 12;
/// A notification is a card of a few lines, redrawn as others arrive.
const MAX_TITLE: usize = 200;
const MAX_NOTICE: usize = 600;

const CHAT_TEXT: [&str; 4] = ["text", "message", "body", "content"];
const CHAT_SENDER: [&str; 5] = ["from", "sender", "user", "author", "name"];
/// An echo's own ID goes before the server's.
const CHAT_ID: [&str; 4] = ["clientId", "client_id", "cid", "id"];
/// What the chat sends when the user has not written a template.
const CHAT_SEND: &str = r#"{"type":"message","text":"{{text}}","id":"{{$id}}"}"#;

#[derive(Default)]
pub struct Projector {
    mapping: StreamMapping,
    /// Settled by the first message that fits one, when the user has not chosen.
    found: Option<StreamPreview>,
}

fn cut(mut text: String, max: usize) -> String {
    if text.len() > max {
        let mut end = max;
        while !text.is_char_boundary(end) {
            end -= 1;
        }
        text.truncate(end);
        text.push_str(" … (cut; the whole message is in Raw)");
    }
    text
}

/// A string as it is; other plain values as JSON writes them.
fn shown(value: &Value) -> Option<String> {
    match value {
        Value::String(text) => Some(text.clone()),
        Value::Number(_) | Value::Bool(_) => Some(value.to_string()),
        _ => None,
    }
}

/// The value at the user's path, else at the first usual name that has one.
fn field(json: Option<&Value>, chosen: &str, usual: &[&str]) -> Option<String> {
    let json = json?;
    if !chosen.trim().is_empty() {
        return Path::parse(chosen)?.read(json).and_then(shown);
    }
    usual.iter().find_map(|name| json.get(name).and_then(shown))
}

fn numbers(json: &Value, chosen: &[String]) -> Vec<StreamPoint> {
    let point = |name: &str, value: &Value| {
        value.as_f64().map(|value| StreamPoint {
            name: name.to_owned(),
            value,
        })
    };
    let chosen: Vec<&String> = chosen.iter().filter(|p| !p.trim().is_empty()).collect();
    let found: Vec<StreamPoint> = if !chosen.is_empty() {
        chosen
            .iter()
            .filter_map(|text| {
                let value = Path::parse(text)?.read(json)?;
                point(text.trim().trim_start_matches("$."), value)
            })
            .collect()
    } else if let Value::Object(map) = json {
        map.iter()
            .filter_map(|(name, value)| point(name, value))
            .collect()
    } else {
        point("value", json).into_iter().collect()
    };
    found.into_iter().take(MAX_POINTS).collect()
}

fn is_typing(json: Option<&Value>) -> bool {
    json.and_then(|j| j.get("type"))
        .and_then(Value::as_str)
        .is_some_and(|kind| kind == "typing")
}

/// Whether the message passes a `path = value` rule. An empty rule passes all.
fn passes(json: Option<&Value>, rule: &str) -> bool {
    let Some((path, wanted)) = rule.split_once('=') else {
        return rule.trim().is_empty();
    };
    Path::parse(path)
        .zip(json)
        .and_then(|(path, json)| path.read(json).and_then(shown))
        .is_some_and(|found| found == wanted.trim())
}

/// An object of which most fields are numbers, or a number.
fn looks_measured(json: &Value) -> bool {
    match json {
        Value::Number(_) => true,
        Value::Object(map) => {
            !map.is_empty() && map.values().filter(|v| v.is_number()).count() * 2 > map.len()
        }
        _ => false,
    }
}

impl Projector {
    pub fn new(mapping: StreamMapping) -> Projector {
        Projector {
            mapping,
            found: None,
        }
    }

    /// `event` is the message's type and `data` its joined `data` lines.
    pub fn item(&mut self, event: &str, data: &str) -> Option<StreamPreviewItem> {
        let json = serde_json::from_str::<Value>(data).ok();
        let kind = match self.mapping.preview.or(self.found) {
            Some(kind) => kind,
            None => {
                let kind = if llm::read(data, json.as_ref()).is_some() {
                    StreamPreview::Answer
                } else if json.as_ref().is_some_and(looks_measured) {
                    StreamPreview::Values
                } else {
                    StreamPreview::Notices
                };
                self.found = Some(kind);
                kind
            }
        };
        match kind {
            StreamPreview::Answer => self.answer(data, json.as_ref()),
            StreamPreview::Notices => self.notice(event, data, json.as_ref()),
            StreamPreview::Values => self.values(json.as_ref()),
            StreamPreview::Chat => None,
        }
    }

    /// A message of a WebSocket, either way.
    pub fn socket_item(&mut self, sent: bool, data: &str) -> Option<StreamPreviewItem> {
        let json = serde_json::from_str::<Value>(data).ok();
        let kind = match self.mapping.preview.or(self.found) {
            Some(kind) => kind,
            // Settled by what the server says, not by what was sent to it.
            None if sent => return self.own_chat(data, json.as_ref()),
            None => {
                // Plain text is a bubble, and says nothing about what follows.
                let Some(value) = json.as_ref() else {
                    return self.chat(data, None);
                };
                let kind = if looks_measured(value) {
                    StreamPreview::Values
                } else if is_typing(Some(value)) || field(Some(value), "", &CHAT_TEXT).is_some() {
                    StreamPreview::Chat
                } else {
                    return None;
                };
                self.found = Some(kind);
                kind
            }
        };
        match kind {
            StreamPreview::Chat if sent => self.own_chat(data, json.as_ref()),
            StreamPreview::Chat => self.chat(data, json.as_ref()),
            StreamPreview::Values if !sent => self.values(json.as_ref()),
            _ => None,
        }
    }

    fn values(&self, json: Option<&Value>) -> Option<StreamPreviewItem> {
        let points = numbers(json?, &self.mapping.values);
        (!points.is_empty()).then_some(StreamPreviewItem::Values { points })
    }

    fn chat(&self, data: &str, json: Option<&Value>) -> Option<StreamPreviewItem> {
        let sender = field(json, &self.mapping.sender, &CHAT_SENDER).map(|s| cut(s, MAX_TITLE));
        if is_typing(json) {
            return Some(StreamPreviewItem::Typing { sender });
        }
        if !passes(json, &self.mapping.when) {
            return None;
        }
        // Text that is not JSON is the message itself.
        let text = match json {
            Some(_) => field(json, &self.mapping.text, &CHAT_TEXT)?,
            None => data.to_owned(),
        };
        Some(StreamPreviewItem::Chat {
            text: cut(text, MAX_TEXT),
            sender,
            id: field(json, "", &CHAT_ID),
        })
    }

    /// What was sent, read back through the template it was written with.
    fn own_chat(&self, data: &str, json: Option<&Value>) -> Option<StreamPreviewItem> {
        if is_typing(json) {
            return None;
        }
        let template = match self.mapping.send.trim() {
            "" => CHAT_SEND,
            chosen => chosen,
        };
        let places = serde_json::from_str::<Value>(template)
            .map(|template| leaves(&template))
            .unwrap_or_default();
        let at = |placeholder: &str| {
            let (path, _) = places.iter().find(|(_, sample)| sample == placeholder)?;
            Path::parse(path)?.read(json?).and_then(shown)
        };
        let text = match json {
            Some(_) => at("{{text}}").or_else(|| field(json, &self.mapping.text, &CHAT_TEXT))?,
            None => data.to_owned(),
        };
        Some(StreamPreviewItem::Chat {
            text: cut(text, MAX_TEXT),
            sender: None,
            id: at("{{$id}}").or_else(|| field(json, "", &["id", "clientId", "cid"])),
        })
    }

    fn answer(&self, data: &str, json: Option<&Value>) -> Option<StreamPreviewItem> {
        let delta = if self.mapping.text.trim().is_empty() {
            llm::read(data, json)?
        } else if data.trim() == "[DONE]" {
            llm::Delta {
                end: true,
                ..llm::Delta::default()
            }
        } else {
            llm::Delta {
                text: field(json, &self.mapping.text, &[])?,
                ..llm::Delta::default()
            }
        };
        Some(StreamPreviewItem::Answer {
            text: cut(delta.text, MAX_TEXT),
            reasoning: cut(delta.reasoning, MAX_TEXT),
            usage: delta.usage,
            end: delta.end,
        })
    }

    fn notice(&self, event: &str, data: &str, json: Option<&Value>) -> Option<StreamPreviewItem> {
        let title = field(json, &self.mapping.title, &["title", "subject", "name"]);
        let text = field(json, &self.mapping.text, &["text", "message", "body"]);
        // A path the user chose that finds nothing is a message that does not fit.
        if (title.is_none() && !self.mapping.title.trim().is_empty())
            || (text.is_none() && !self.mapping.text.trim().is_empty())
        {
            return None;
        }
        Some(StreamPreviewItem::Notice {
            title: cut(title.unwrap_or_else(|| event.to_owned()), MAX_TITLE),
            text: cut(text.unwrap_or_else(|| data.to_owned()), MAX_NOTICE),
            level: field(json, &self.mapping.level, &["level", "severity"]),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn projector(preview: Option<StreamPreview>, text: &str) -> Projector {
        Projector::new(StreamMapping {
            preview,
            text: text.to_owned(),
            ..StreamMapping::default()
        })
    }

    #[test]
    fn the_first_message_settles_which_preview_is_built() {
        let mut values = Projector::default();
        let item = values.item("message", r#"{"cpu":41,"memory":60}"#).unwrap();
        assert!(matches!(item, StreamPreviewItem::Values { ref points } if points.len() == 2));
        assert_eq!(values.item("message", "not json"), None);

        let mut notices = Projector::default();
        let item = notices.item("order", r#"{"title":"New","text":"Two"}"#);
        assert_eq!(
            item,
            Some(StreamPreviewItem::Notice {
                title: "New".into(),
                text: "Two".into(),
                level: None
            })
        );
    }

    #[test]
    fn a_chosen_path_replaces_the_usual_fields() {
        let mut answer = projector(Some(StreamPreview::Answer), "$.body.txt");
        let item = answer.item("message", r#"{"body":{"txt":"Hi"}}"#);
        assert!(matches!(item, Some(StreamPreviewItem::Answer { ref text, .. }) if text == "Hi"));
        assert_eq!(answer.item("message", r#"{"other":1}"#), None);
        let done = answer.item("message", "[DONE]");
        assert!(matches!(
            done,
            Some(StreamPreviewItem::Answer { end: true, .. })
        ));
    }

    #[test]
    fn long_text_is_cut_between_characters() {
        let mut notices = projector(Some(StreamPreview::Notices), "");
        let item = notices.item("message", &"é".repeat(MAX_TEXT));
        let Some(StreamPreviewItem::Notice { text, .. }) = item else {
            panic!("expected a notice");
        };
        assert!(text.len() < MAX_NOTICE + 64 && text.ends_with("in Raw)"));
    }

    #[test]
    fn a_socket_message_becomes_a_bubble_or_a_typing_notice() {
        let mut chat = Projector::default();
        // What was sent is a bubble, but settles nothing.
        assert!(chat.socket_item(true, r#"{"text":"Hi"}"#).is_some());
        assert_eq!(chat.socket_item(true, r#"{"type":"subscribe"}"#), None);
        let item = chat.socket_item(
            false,
            r#"{"from":"Sara","text":"Yo","id":"m1","clientId":"a"}"#,
        );
        assert_eq!(
            item,
            Some(StreamPreviewItem::Chat {
                text: "Yo".into(),
                sender: Some("Sara".into()),
                id: Some("a".into()),
            })
        );
        assert_eq!(
            chat.socket_item(false, r#"{"type":"typing","from":"Sara"}"#),
            Some(StreamPreviewItem::Typing {
                sender: Some("Sara".into())
            })
        );
        assert_eq!(chat.socket_item(true, r#"{"type":"typing"}"#), None);
        assert!(matches!(
            chat.socket_item(false, "<b>plain</b>"),
            Some(StreamPreviewItem::Chat { ref text, .. }) if text == "<b>plain</b>"
        ));
    }

    #[test]
    fn what_was_sent_is_read_through_the_template_and_a_rule_filters() {
        let mut chat = Projector::new(StreamMapping {
            preview: Some(StreamPreview::Chat),
            send: r#"{"say":{"words":"{{text}}"},"ref":"{{$id}}"}"#.into(),
            when: "$.kind = chat".into(),
            ..StreamMapping::default()
        });
        assert_eq!(
            chat.socket_item(true, r#"{"say":{"words":"Hello"},"ref":"r1"}"#),
            Some(StreamPreviewItem::Chat {
                text: "Hello".into(),
                sender: None,
                id: Some("r1".into()),
            })
        );
        assert_eq!(
            chat.socket_item(false, r#"{"kind":"audit","text":"no"}"#),
            None
        );
        assert!(
            chat.socket_item(false, r#"{"kind":"chat","text":"yes"}"#)
                .is_some()
        );
    }

    #[test]
    fn numbers_from_a_socket_are_values() {
        let mut values = Projector::default();
        let item = values.socket_item(false, r#"{"coffee":4.2,"sugar":1.1}"#);
        assert!(
            matches!(item, Some(StreamPreviewItem::Values { ref points }) if points.len() == 2)
        );
        assert_eq!(values.socket_item(true, r#"{"a":1}"#), None);
    }
}
