//! Server-sent events. Ports `mcp_sse_parser.dart`: only completed blocks are
//! published, so a partial event never changes a cursor.

use super::stdio::MAX_FRAME_BYTES;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SseEvent {
    pub data: Option<String>,
    pub id: Option<String>,
    pub retry_ms: Option<u32>,
    pub kind: String,
}

/// An event over the limit, or text that is not UTF-8.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Malformed;

pub struct SseParser {
    limit: usize,
    line: Vec<u8>,
    data: Vec<String>,
    size: usize,
    skip_line_feed: bool,
    first_line: bool,
    id: Option<String>,
    retry_ms: Option<u32>,
    kind: Option<String>,
}

impl Default for SseParser {
    fn default() -> SseParser {
        SseParser::new(MAX_FRAME_BYTES)
    }
}

/// The value after `name:`, without one leading space. A bare `name` is empty.
fn field<'a>(line: &'a str, name: &str) -> Option<&'a str> {
    let rest = line.strip_prefix(name)?;
    if rest.is_empty() {
        return Some("");
    }
    let value = rest.strip_prefix(':')?;
    Some(value.strip_prefix(' ').unwrap_or(value))
}

impl SseParser {
    pub fn new(limit: usize) -> SseParser {
        SseParser {
            limit,
            line: Vec::new(),
            data: Vec::new(),
            size: 0,
            skip_line_feed: false,
            first_line: true,
            id: None,
            retry_ms: None,
            kind: None,
        }
    }

    /// Consumes `input` up to the next completed event.
    pub fn next(&mut self, input: &mut &[u8]) -> Result<Option<SseEvent>, Malformed> {
        while let Some((&byte, rest)) = input.split_first() {
            *input = rest;
            if std::mem::take(&mut self.skip_line_feed) && byte == b'\n' {
                continue;
            }
            self.size += 1;
            if self.size > self.limit {
                return Err(Malformed);
            }
            if byte != b'\n' && byte != b'\r' {
                self.line.push(byte);
                continue;
            }
            self.skip_line_feed = byte == b'\r';
            if let Some(event) = self.end_line()? {
                return Ok(Some(event));
            }
        }
        Ok(None)
    }

    /// True when the stream ended in the middle of an event.
    pub fn incomplete(&self) -> bool {
        !self.line.is_empty()
            || !self.data.is_empty()
            || self.id.is_some()
            || self.retry_ms.is_some()
    }

    fn end_line(&mut self) -> Result<Option<SseEvent>, Malformed> {
        let text = String::from_utf8(std::mem::take(&mut self.line)).map_err(|_| Malformed)?;
        let mut text = text.as_str();
        if std::mem::take(&mut self.first_line) {
            text = text.strip_prefix('\u{feff}').unwrap_or(text);
        }
        if text.is_empty() {
            let publish = !self.data.is_empty() || self.id.is_some() || self.retry_ms.is_some();
            let event = publish.then(|| SseEvent {
                data: (!self.data.is_empty()).then(|| self.data.join("\n")),
                id: self.id.take(),
                retry_ms: self.retry_ms.take(),
                kind: self.kind.clone().unwrap_or_else(|| "message".into()),
            });
            self.data.clear();
            self.kind = None;
            self.size = 0;
            return Ok(event);
        }
        if let Some(value) = field(text, "data") {
            self.data.push(value.to_owned());
        } else if let Some(value) = field(text, "id") {
            if !value.contains('\0') {
                self.id = Some(value.to_owned());
            }
        } else if let Some(value) = field(text, "retry") {
            // Unlike the others, a bare `retry` means nothing.
            if !value.is_empty() && value.bytes().all(|b| b.is_ascii_digit()) {
                let delay = value.parse::<u64>().unwrap_or(u64::MAX);
                self.retry_ms = Some(delay.min(0x7fff_ffff) as u32);
            }
        } else if let Some(value) = field(text, "event") {
            self.kind = (!value.is_empty()).then(|| value.to_owned());
        }
        Ok(None)
    }
}
