//! What an API says when it refuses.

use serde_json::Value;

const MAX_CHARS: usize = 600;

/// The message of `{"error":{"message":…}}`, of Gemini's list form, or of
/// `{"message":…}`.
pub fn provider_message(body: &str) -> Option<String> {
    let value: Value = serde_json::from_str(body).ok()?;
    let value = value.get(0).unwrap_or(&value);
    let message = value
        .pointer("/error/message")
        .or_else(|| value.get("message"))
        .or_else(|| value.get("error"))
        .and_then(Value::as_str)?
        .trim();
    (!message.is_empty()).then(|| message.chars().take(MAX_CHARS).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_common_shapes() {
        for body in [
            r#"{"type":"error","error":{"type":"x","message":"No."}}"#,
            r#"[{"error":{"code":400,"message":"No."}}]"#,
            r#"{"message":"No."}"#,
            r#"{"error":"No."}"#,
        ] {
            assert_eq!(provider_message(body).as_deref(), Some("No."), "{body}");
        }
        for body in ["<html>", "{}", r#"{"error":{}}"#] {
            assert_eq!(provider_message(body), None, "{body}");
        }
    }
}
