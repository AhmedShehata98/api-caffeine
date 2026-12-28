//! `{{variable}}` expansion. Port of `VariableResolver`
//! (`flutter/lib/modules/environments/services/variable_resolver.dart`).
//!
//! Dart's `RegExp` follows JavaScript rules, where `\s` differs from Rust's
//! Unicode whitespace (JS adds U+FEFF and leaves out U+0085), so the class is
//! spelled out to give the same matches.

use std::collections::HashMap;
use std::sync::LazyLock;

use regex::Regex;

const JS_WHITESPACE: &str = r"\t\n\x0B\x0C\r \u{A0}\u{1680}\u{2000}-\u{200A}\u{2028}\u{2029}\u{202F}\u{205F}\u{3000}\u{FEFF}";

static VARIABLE: LazyLock<Regex> = LazyLock::new(|| {
    let ws = JS_WHITESPACE;
    Regex::new(&format!(r"\{{\{{[{ws}]*([^{{}}{ws}]+)[{ws}]*\}}\}}"))
        .expect("variable pattern is valid")
});

/// Text after expansion, and the names that had no value (in first-seen order).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Resolved {
    pub text: String,
    pub unresolved: Vec<String>,
}

pub struct VariableResolver<'a> {
    values: &'a HashMap<String, String>,
}

impl<'a> VariableResolver<'a> {
    pub fn new(values: &'a HashMap<String, String>) -> Self {
        Self { values }
    }

    pub fn resolve(&self, input: &str) -> Resolved {
        let mut unresolved = Vec::new();
        let text = self.expand(input, &mut Vec::new(), &mut unresolved);
        Resolved { text, unresolved }
    }

    pub fn apply(&self, input: &str) -> String {
        self.resolve(input).text
    }

    /// Like [`Self::apply`] for JSON text: a value put inside a string is escaped, so a
    /// quote or a backslash in it cannot break the JSON. Outside a string it goes in as
    /// it is (`{"count": {{count}}}`).
    pub fn apply_json(&self, input: &str) -> String {
        let mut out = String::with_capacity(input.len());
        let (mut last, mut in_string, mut escaped) = (0, false, false);
        for found in VARIABLE.find_iter(input) {
            let before = &input[last..found.start()];
            for c in before.chars() {
                match c {
                    _ if escaped => escaped = false,
                    '\\' if in_string => escaped = true,
                    '"' => in_string = !in_string,
                    _ => {}
                }
            }
            out.push_str(before);
            last = found.end();
            let value = self.apply(found.as_str());
            if in_string && value != found.as_str() {
                let quoted = serde_json::Value::from(value).to_string();
                out.push_str(&quoted[1..quoted.len() - 1]);
            } else {
                out.push_str(&value);
            }
        }
        out.push_str(&input[last..]);
        out
    }

    fn expand(&self, input: &str, stack: &mut Vec<String>, unresolved: &mut Vec<String>) -> String {
        let mut out = String::with_capacity(input.len());
        let mut last = 0;
        for caps in VARIABLE.captures_iter(input) {
            let whole = caps.get(0).expect("group 0 always matches");
            out.push_str(&input[last..whole.start()]);
            last = whole.end();
            let name = &caps[1];
            match self.values.get(name) {
                Some(value) if !stack.iter().any(|s| s == name) => {
                    stack.push(name.to_owned());
                    out.push_str(&self.expand(value, stack, unresolved));
                    stack.pop();
                }
                _ => {
                    if !unresolved.iter().any(|u| u == name) {
                        unresolved.push(name.to_owned());
                    }
                    out.push_str(whole.as_str());
                }
            }
        }
        out.push_str(&input[last..]);
        out
    }
}

/// Every distinct variable name in `input`, in order of first appearance.
pub fn names_in(input: &str) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    for caps in VARIABLE.captures_iter(input) {
        let name = caps[1].to_owned();
        if !names.contains(&name) {
            names.push(name);
        }
    }
    names
}

#[cfg(test)]
mod tests {
    use super::*;

    fn values(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect()
    }

    /// `resolver` in `migration/fixtures/workspace.json`, written by the Dart code.
    #[test]
    fn matches_the_dart_resolver() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../migration/fixtures/workspace.json");
        let fixture: serde_json::Value =
            serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        let cases = fixture["resolver"].as_array().unwrap();
        assert!(cases.len() >= 10);
        for case in cases {
            let map: HashMap<String, String> = case["values"]
                .as_object()
                .unwrap()
                .iter()
                .map(|(k, v)| (k.clone(), v.as_str().unwrap().to_owned()))
                .collect();
            let input = case["input"].as_str().unwrap();
            let resolved = VariableResolver::new(&map).resolve(input);
            assert_eq!(
                resolved.text,
                case["text"].as_str().unwrap(),
                "text for {input:?}"
            );
            let expected: Vec<String> = case["unresolved"]
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v.as_str().unwrap().to_owned())
                .collect();
            assert_eq!(resolved.unresolved, expected, "unresolved for {input:?}");
            let names: Vec<String> = case["names"]
                .as_array()
                .unwrap()
                .iter()
                .map(|v| v.as_str().unwrap().to_owned())
                .collect();
            assert_eq!(names_in(input), names, "names for {input:?}");
        }
    }

    #[test]
    fn json_strings_are_escaped_and_other_places_are_not() {
        let map = values(&[("q", "a\"b\\c"), ("n", "7"), ("o", "{\"x\":1}")]);
        let resolver = VariableResolver::new(&map);
        assert_eq!(
            resolver.apply_json(r#"{"s": "{{q}}", "n": {{n}}, "o": {{o}}}"#),
            r#"{"s": "a\"b\\c", "n": 7, "o": {"x":1}}"#
        );
        // An escaped quote does not end the string; an unknown name stays.
        assert_eq!(
            resolver.apply_json(r#"{"s": "\"{{q}} {{gone}}"}"#),
            r#"{"s": "\"a\"b\\c {{gone}}"}"#
        );
    }

    #[test]
    fn dollar_signs_in_values_are_not_replacement_patterns() {
        let map = values(&[("a", "$1 $0 ${x}")]);
        assert_eq!(VariableResolver::new(&map).apply("{{a}}"), "$1 $0 ${x}");
    }

    #[test]
    fn a_byte_order_mark_counts_as_whitespace_like_in_dart() {
        let map = values(&[("a", "1")]);
        assert_eq!(
            VariableResolver::new(&map).apply("{{\u{FEFF}a\u{FEFF}}}"),
            "1"
        );
        // U+0085 is Unicode whitespace for Rust but not for Dart, so it is part of the name.
        assert_eq!(
            VariableResolver::new(&map).apply("{{\u{85}a}}"),
            "{{\u{85}a}}"
        );
    }
}
