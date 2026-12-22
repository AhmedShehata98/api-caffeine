//! Decides how a response body is shown and pretty-prints JSON and XML.
//! Port of `response_body_formatter.dart`; fixtures: `migration/fixtures/formatting.json`.

use crate::json_format::{looks_like_json, pretty_print_json, with_stack_for};
use crate::request::is_dart_space;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResponseSource {
    Json,
    Xml,
    Html,
}

pub type Headers = [(String, Vec<String>)];

/// The media type of the first `Content-Type` value, lower case, without parameters.
fn media_type(headers: &Headers) -> Option<String> {
    headers
        .iter()
        .filter(|(k, _)| k.eq_ignore_ascii_case("content-type"))
        .flat_map(|(_, values)| values.iter())
        .next()
        .map(|v| {
            v.split(';')
                .next()
                .unwrap_or("")
                .trim_matches(is_dart_space)
                .to_lowercase()
        })
}

pub fn response_source(headers: &Headers, body: &str) -> Option<ResponseSource> {
    let kind = media_type(headers);
    let kind = kind.as_deref();
    match kind {
        Some("application/json" | "text/json") => return Some(ResponseSource::Json),
        Some(k) if k.ends_with("+json") => return Some(ResponseSource::Json),
        Some("application/xml" | "text/xml") => return Some(ResponseSource::Xml),
        Some(k) if k.ends_with("+xml") => return Some(ResponseSource::Xml),
        Some("text/html") => return Some(ResponseSource::Html),
        _ => {}
    }
    (matches!(kind, None | Some("" | "text/plain")) && looks_like_json(body))
        .then_some(ResponseSource::Json)
}

/// The text to show instead of the raw body, or `None` to show the body as it is.
pub fn format_response_body(headers: &Headers, body: &str) -> Option<String> {
    match response_source(headers, body)? {
        ResponseSource::Json => pretty_print_json(body),
        ResponseSource::Xml => with_stack_for(body, || format_xml(body)),
        ResponseSource::Html => (!body.is_empty()).then(|| body.to_owned()),
    }
}

// ---- XML -----------------------------------------------------------------------------

#[derive(Debug)]
enum Node {
    Element(Element),
    Text(String),
    CData(String),
    Comment(String),
    Pi(String),
}

#[derive(Debug)]
struct Element {
    name: String,
    attributes: Vec<(String, String, char)>,
    children: Vec<Node>,
    /// Written `<a/>` in the source, so written the same way.
    self_closing: bool,
}

/// Longest nesting we format; deeper text is shown as it is.
const MAX_XML_DEPTH: usize = 3000;

struct XmlParser<'a> {
    text: &'a str,
    at: usize,
}

fn is_name_start(c: char) -> bool {
    c.is_alphabetic() || c == '_' || c == ':'
}

fn is_name_char(c: char) -> bool {
    is_name_start(c)
        || c.is_ascii_digit()
        || c == '-'
        || c == '.'
        || c == '\u{B7}'
        || c.is_numeric()
}

fn is_xml_space(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\n' | '\r')
}

impl<'a> XmlParser<'a> {
    fn rest(&self) -> &'a str {
        &self.text[self.at..]
    }

    fn starts_with(&self, s: &str) -> bool {
        self.rest().starts_with(s)
    }

    fn skip_space(&mut self) {
        let trimmed = self.rest().trim_start_matches(is_xml_space);
        self.at = self.text.len() - trimmed.len();
    }

    /// Takes everything up to `end` and returns it, moving past `end`.
    fn until(&mut self, end: &str) -> Option<&'a str> {
        let rest = self.rest();
        let i = rest.find(end)?;
        self.at += i + end.len();
        Some(&rest[..i])
    }

    fn name(&mut self) -> Option<String> {
        let rest = self.rest();
        let mut chars = rest.char_indices();
        let (_, first) = chars.next()?;
        if !is_name_start(first) {
            return None;
        }
        let end = chars
            .find(|(_, c)| !is_name_char(*c))
            .map_or(rest.len(), |(i, _)| i);
        self.at += end;
        Some(rest[..end].to_owned())
    }

    fn doctype(&mut self) -> Option<String> {
        let start = self.at;
        let mut depth = 0i32;
        for (i, c) in self.rest().char_indices() {
            match c {
                '[' => depth += 1,
                ']' => depth -= 1,
                '>' if depth <= 0 => {
                    self.at += i + 1;
                    return Some(self.text[start..self.at].to_owned());
                }
                _ => {}
            }
        }
        None
    }

    fn element(&mut self, depth: usize) -> Option<Element> {
        if depth > MAX_XML_DEPTH {
            return None;
        }
        self.at += 1; // '<'
        let name = self.name()?;
        let mut attributes = Vec::new();
        loop {
            let before = self.at;
            self.skip_space();
            if self.starts_with("/>") {
                self.at += 2;
                return Some(Element {
                    name,
                    attributes,
                    children: Vec::new(),
                    self_closing: true,
                });
            }
            if self.starts_with(">") {
                self.at += 1;
                break;
            }
            if self.at == before {
                return None; // attributes need a space before them
            }
            let key = self.name()?;
            self.skip_space();
            if !self.starts_with("=") {
                return None;
            }
            self.at += 1;
            self.skip_space();
            let quote = self
                .rest()
                .chars()
                .next()
                .filter(|c| matches!(c, '"' | '\''))?;
            self.at += 1;
            let raw = self.until(&quote.to_string())?;
            if raw.contains('<') {
                return None;
            }
            attributes.push((key, decode_entities(raw), quote));
        }
        let mut children = Vec::new();
        loop {
            if self.starts_with("</") {
                self.at += 2;
                let closing = self.name()?;
                self.skip_space();
                if closing != name || !self.starts_with(">") {
                    return None;
                }
                self.at += 1;
                return Some(Element {
                    name,
                    attributes,
                    children,
                    self_closing: false,
                });
            }
            if self.starts_with("<!--") {
                self.at += 4;
                children.push(Node::Comment(self.until("-->")?.to_owned()));
            } else if self.starts_with("<![CDATA[") {
                self.at += 9;
                children.push(Node::CData(self.until("]]>")?.to_owned()));
            } else if self.starts_with("<?") {
                self.at += 2;
                children.push(Node::Pi(self.until("?>")?.to_owned()));
            } else if self.starts_with("<") {
                children.push(Node::Element(self.element(depth + 1)?));
            } else if self.at >= self.text.len() {
                return None;
            } else {
                let rest = self.rest();
                let end = rest.find('<').unwrap_or(rest.len());
                self.at += end;
                children.push(Node::Text(decode_entities(&rest[..end])));
            }
        }
    }
}

/// `&lt;` `&gt;` `&amp;` `&quot;` `&apos;` and numeric references. Anything else stays as written.
fn decode_entities(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        let after = &rest[i + 1..];
        let decoded = after.find(';').filter(|end| *end <= 10).and_then(|end| {
            let entity = &after[..end];
            let c = match entity {
                "lt" => Some('<'),
                "gt" => Some('>'),
                "amp" => Some('&'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                _ => entity
                    .strip_prefix("#x")
                    .and_then(|h| u32::from_str_radix(h, 16).ok())
                    .or_else(|| entity.strip_prefix('#').and_then(|d| d.parse().ok()))
                    .and_then(char::from_u32),
            }?;
            Some((c, end))
        });
        match decoded {
            Some((c, end)) => {
                out.push(c);
                rest = &after[end + 1..];
            }
            None => {
                out.push('&');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

fn encode_text(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;")
}

fn encode_attribute(s: &str, quote: char) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '\n' => out.push_str("&#xA;"),
            '\r' => out.push_str("&#xD;"),
            '\t' => out.push_str("&#x9;"),
            '"' if quote == '"' => out.push_str("&quot;"),
            '\'' if quote == '\'' => out.push_str("&apos;"),
            c => out.push(c),
        }
    }
    out
}

fn open_tag(e: &Element, close: &str) -> String {
    let mut out = format!("<{}", e.name);
    for (k, v, quote) in &e.attributes {
        out.push_str(&format!(
            " {k}={quote}{}{quote}",
            encode_attribute(v, *quote)
        ));
    }
    out.push_str(close);
    out
}

fn keeps_whitespace(e: &Element) -> bool {
    if e.attributes
        .iter()
        .any(|(k, v, _)| k == "xml:space" && v == "preserve")
    {
        return true;
    }
    let has_elements = e.children.iter().any(|c| matches!(c, Node::Element(_)));
    e.children.iter().any(|c| match c {
        Node::CData(_) => true,
        Node::Text(t) => !has_elements || !t.trim_matches(is_dart_space).is_empty(),
        _ => false,
    })
}

fn write_verbatim(out: &mut String, node: &Node) {
    match node {
        Node::Text(t) => out.push_str(&encode_text(t)),
        Node::CData(t) => out.push_str(&format!("<![CDATA[{t}]]>")),
        Node::Comment(t) => out.push_str(&format!("<!--{t}-->")),
        Node::Pi(t) => out.push_str(&format!("<?{t}?>")),
        Node::Element(e) if e.self_closing => out.push_str(&open_tag(e, "/>")),
        Node::Element(e) => {
            out.push_str(&open_tag(e, ">"));
            e.children.iter().for_each(|c| write_verbatim(out, c));
            out.push_str(&format!("</{}>", e.name));
        }
    }
}

fn write_pretty(out: &mut String, node: &Node, level: usize) {
    let indent = "  ".repeat(level);
    match node {
        Node::Element(e) if e.self_closing => {
            out.push_str(&format!("{indent}{}", open_tag(e, "/>")))
        }
        Node::Element(e) if keeps_whitespace(e) => {
            out.push_str(&indent);
            write_verbatim(out, node);
        }
        Node::Element(e) => {
            out.push_str(&format!("{indent}{}", open_tag(e, ">")));
            let shown: Vec<&Node> = e
                .children
                .iter()
                .filter(|c| !matches!(c, Node::Text(_)))
                .collect();
            for child in shown {
                out.push('\n');
                write_pretty(out, child, level + 1);
            }
            if !e.children.is_empty() {
                out.push('\n');
                out.push_str(&indent);
            }
            out.push_str(&format!("</{}>", e.name));
        }
        other => {
            out.push_str(&indent);
            write_verbatim(out, other);
        }
    }
}

fn format_xml(body: &str) -> Option<String> {
    let mut parser = XmlParser { text: body, at: 0 };
    let mut parts: Vec<String> = Vec::new();
    let mut roots = 0;
    loop {
        parser.skip_space();
        if parser.at >= body.len() {
            break;
        }
        if parser.starts_with("<?") {
            let start = parser.at;
            parser.at += 2;
            parser.until("?>")?;
            parts.push(body[start..parser.at].to_owned());
        } else if parser.starts_with("<!--") {
            let start = parser.at;
            parser.at += 4;
            parser.until("-->")?;
            parts.push(body[start..parser.at].to_owned());
        } else if parser.starts_with("<!DOCTYPE") {
            if roots > 0 {
                return None;
            }
            parts.push(parser.doctype()?);
        } else if parser.starts_with("<") && !parser.starts_with("</") {
            if roots > 0 {
                return None;
            }
            roots += 1;
            let element = parser.element(0)?;
            let mut text = String::new();
            write_pretty(&mut text, &Node::Element(element), 0);
            parts.push(text);
        } else {
            return None;
        }
    }
    (roots == 1).then(|| parts.join("\n"))
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;

    fn headers(v: &Value) -> Vec<(String, Vec<String>)> {
        v.as_object()
            .unwrap()
            .iter()
            .map(|(k, v)| {
                (
                    k.clone(),
                    v.as_array()
                        .unwrap()
                        .iter()
                        .map(|s| s.as_str().unwrap().to_owned())
                        .collect(),
                )
            })
            .collect()
    }

    #[test]
    fn format_body_matches_dart() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../../migration/fixtures/formatting.json");
        let fixture: Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        let cases = fixture["formatBody"].as_array().unwrap();
        assert!(cases.len() > 60);
        for case in cases {
            let body = case["body"].as_str().unwrap();
            let h = headers(&case["headers"]);
            let label = format!("{} {body:?}", case["headers"]);
            let source = response_source(&h, body).map(|s| format!("{s:?}").to_lowercase());
            assert_eq!(source.as_deref(), case["source"].as_str(), "{label}");
            assert_eq!(
                format_response_body(&h, body).as_deref(),
                case["pretty"].as_str(),
                "{label}"
            );
        }
    }
}
