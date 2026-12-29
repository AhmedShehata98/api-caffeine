//! A message and the connection's mapping into what a preview draws.

use serde_json::Value;

use super::llm;
use super::model::{StreamMapping, StreamPoint, StreamPreview, StreamPreviewItem};
use super::path::Path;

/// The most text one preview item carries; the message itself keeps all of it.
const MAX_TEXT: usize = 64 * 1024;
const MAX_POINTS: usize = 12;
/// A notification is a card of a few lines, redrawn as others arrive.
const MAX_TITLE: usize = 200;
const MAX_NOTICE: usize = 600;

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
            StreamPreview::Values => {
                let points = numbers(json.as_ref()?, &self.mapping.values);
                (!points.is_empty()).then_some(StreamPreviewItem::Values { points })
            }
        }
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
}
