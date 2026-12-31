//! Field paths a user picks in a message: `$`, `.name`, `["name"]` and `[0]`.

use serde_json::Value;

/// Paths offered for one message.
const SUGGESTION_LIMIT: usize = 40;
const SUGGESTION_DEPTH: usize = 5;

#[derive(Debug, Clone, PartialEq, Eq)]
enum Step {
    Key(String),
    Index(usize),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Path(Vec<Step>);

impl Path {
    /// `None` when the text is not a path.
    pub fn parse(text: &str) -> Option<Path> {
        let mut rest = text.trim().strip_prefix('$')?;
        let mut steps = Vec::new();
        while !rest.is_empty() {
            if let Some(after) = rest.strip_prefix('.') {
                let end = after.find(['.', '[']).unwrap_or(after.len());
                if end == 0 {
                    return None;
                }
                steps.push(Step::Key(after[..end].to_owned()));
                rest = &after[end..];
            } else if let Some(after) = rest.strip_prefix("[\"") {
                let end = after.find("\"]")?;
                steps.push(Step::Key(after[..end].to_owned()));
                rest = &after[end + 2..];
            } else {
                let after = rest.strip_prefix('[')?;
                let end = after.find(']')?;
                steps.push(Step::Index(after[..end].parse().ok()?));
                rest = &after[end + 1..];
            }
        }
        Some(Path(steps))
    }

    pub fn read<'a>(&self, value: &'a Value) -> Option<&'a Value> {
        self.0.iter().try_fold(value, |value, step| match step {
            Step::Key(key) => value.get(key),
            Step::Index(index) => value.get(index),
        })
    }
}

fn child(parent: &str, key: &str) -> String {
    let plain = !key.is_empty() && key.chars().all(|c| c.is_alphanumeric() || "_-".contains(c));
    if plain {
        format!("{parent}.{key}")
    } else {
        format!("{parent}[\"{key}\"]")
    }
}

/// The paths to the plain values in `value`, with what is there now.
pub fn leaves(value: &Value) -> Vec<(String, String)> {
    let mut found = Vec::new();
    walk(value, "$", 0, &mut found);
    found
}

fn walk(value: &Value, path: &str, depth: usize, found: &mut Vec<(String, String)>) {
    if found.len() >= SUGGESTION_LIMIT {
        return;
    }
    let mut push = |sample: String| {
        found.push((path.to_owned(), sample.chars().take(80).collect()));
    };
    match value {
        Value::Object(map) if depth < SUGGESTION_DEPTH => {
            for (key, value) in map {
                walk(value, &child(path, key), depth + 1, found);
            }
        }
        // The first item stands for the others.
        Value::Array(items) if depth < SUGGESTION_DEPTH => {
            if let Some(first) = items.first() {
                walk(first, &format!("{path}[0]"), depth + 1, found);
            }
        }
        Value::String(text) => push(text.clone()),
        Value::Number(_) | Value::Bool(_) => push(value.to_string()),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn paths_read_keys_and_indexes() {
        let value = json!({ "a": [{ "b c": "x" }] });
        let path = Path::parse("$.a[0][\"b c\"]").unwrap();
        assert_eq!(path.read(&value), Some(&json!("x")));
        assert_eq!(Path::parse("$").unwrap().read(&value), Some(&value));
        assert_eq!(Path::parse("$.a[1]").unwrap().read(&value), None);
        for bad in ["a.b", "$.", "$[x]", "$[\"a", "$a"] {
            assert_eq!(Path::parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn every_suggested_path_can_be_read_back() {
        let value = json!({ "body": { "txt": "Hi" }, "user name": "Ali", "n": [1, 2] });
        let found = leaves(&value);
        assert_eq!(found[0], ("$.body.txt".to_owned(), "Hi".to_owned()));
        assert_eq!(found[1].0, "$[\"user name\"]");
        assert_eq!(found[2].0, "$.n[0]");
        assert!(
            found
                .iter()
                .all(|(p, _)| Path::parse(p).unwrap().read(&value).is_some())
        );
    }
}
