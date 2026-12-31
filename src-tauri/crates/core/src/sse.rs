//! Server-sent events. Ports `mcp_sse_parser.dart`: only completed blocks are
//! published, so a partial event never changes a cursor.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SseEvent {
    pub data: Option<String>,
    pub id: Option<String>,
    pub retry_ms: Option<u32>,
    pub kind: String,
}

/// What a recording parser reports. A comment arrives as soon as its line ends,
/// so a keep-alive is seen at once.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SseItem {
    Comment(String),
    /// A completed block with its lines as they came.
    Event {
        event: SseEvent,
        raw: String,
    },
}

/// The lines of the block being read.
#[derive(Default)]
struct Recording {
    raw: String,
    has_field: bool,
}

/// An event over the limit, or (in a strict parser) text that is not UTF-8.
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
    recording: Option<Recording>,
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
    /// A strict parser, as a protocol needs: events only, and bad text ends the stream.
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
            recording: None,
        }
    }

    /// A parser for showing a stream as it came: comments and the text of every block
    /// are reported, and bytes that are not UTF-8 are replaced.
    pub fn recording(limit: usize) -> SseParser {
        SseParser {
            recording: Some(Recording::default()),
            ..SseParser::new(limit)
        }
    }

    /// Consumes `input` up to the next completed event.
    pub fn next(&mut self, input: &mut &[u8]) -> Result<Option<SseEvent>, Malformed> {
        while let Some(item) = self.next_item(input)? {
            if let SseItem::Event { event, .. } = item {
                return Ok(Some(event));
            }
        }
        Ok(None)
    }

    /// Consumes `input` up to the next completed event or, when recording, comment.
    pub fn next_item(&mut self, input: &mut &[u8]) -> Result<Option<SseItem>, Malformed> {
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
            if let Some(item) = self.end_line()? {
                return Ok(Some(item));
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

    fn end_line(&mut self) -> Result<Option<SseItem>, Malformed> {
        let bytes = std::mem::take(&mut self.line);
        let text = match String::from_utf8(bytes) {
            Ok(text) => text,
            Err(error) if self.recording.is_some() => {
                String::from_utf8_lossy(error.as_bytes()).into_owned()
            }
            Err(_) => return Err(Malformed),
        };
        let mut text = text.as_str();
        if std::mem::take(&mut self.first_line) {
            text = text.strip_prefix('\u{feff}').unwrap_or(text);
        }
        if text.is_empty() {
            let block = self.recording.as_mut().map(std::mem::take);
            // A recording also reports blocks a client would not act on.
            let publish = !self.data.is_empty()
                || self.id.is_some()
                || self.retry_ms.is_some()
                || block.as_ref().is_some_and(|block| block.has_field);
            let event = publish.then(|| SseEvent {
                data: (!self.data.is_empty()).then(|| self.data.join("\n")),
                id: self.id.take(),
                retry_ms: self.retry_ms.take(),
                kind: self.kind.clone().unwrap_or_else(|| "message".into()),
            });
            self.data.clear();
            self.kind = None;
            self.size = 0;
            return Ok(event.map(|event| SseItem::Event {
                event,
                raw: block.map(|block| block.raw).unwrap_or_default(),
            }));
        }
        if let Some(recording) = &mut self.recording {
            let comment = text.strip_prefix(':');
            // Keep-alives before a block must not add up to the size limit.
            if comment.is_some() && !recording.has_field {
                recording.raw.clear();
                self.size = 0;
            }
            if !recording.raw.is_empty() {
                recording.raw.push('\n');
            }
            recording.raw.push_str(text);
            if let Some(comment) = comment {
                let comment = comment.strip_prefix(' ').unwrap_or(comment);
                return Ok(Some(SseItem::Comment(comment.to_owned())));
            }
            recording.has_field = true;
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

/// Newline-delimited JSON: every line that holds something is one message.
pub struct LineParser {
    limit: usize,
    line: Vec<u8>,
}

impl LineParser {
    pub fn new(limit: usize) -> LineParser {
        LineParser {
            limit,
            line: Vec::new(),
        }
    }

    /// Consumes `input` up to the next completed line, reported as a `message` event.
    pub fn next_item(&mut self, input: &mut &[u8]) -> Result<Option<SseItem>, Malformed> {
        while let Some((&byte, rest)) = input.split_first() {
            *input = rest;
            if byte == b'\n' {
                if let Some(item) = self.finish() {
                    return Ok(Some(item));
                }
                continue;
            }
            if self.line.len() == self.limit {
                return Err(Malformed);
            }
            self.line.push(byte);
        }
        Ok(None)
    }

    /// The line the stream ended on without closing it.
    pub fn finish(&mut self) -> Option<SseItem> {
        let bytes = std::mem::take(&mut self.line);
        let text = String::from_utf8_lossy(&bytes);
        let text = text.trim_end_matches('\r');
        (!text.trim().is_empty()).then(|| SseItem::Event {
            event: SseEvent {
                data: Some(text.to_owned()),
                id: None,
                retry_ms: None,
                kind: "message".into(),
            },
            raw: text.to_owned(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_line_of_json_is_a_message() {
        let mut parser = LineParser::new(16);
        let mut lines = Vec::new();
        for chunk in [&b"{\"a\":1}\r\n\n{\"b\""[..], b":2}\n{}"] {
            let mut input = chunk;
            while let Some(SseItem::Event { raw, .. }) = parser.next_item(&mut input).unwrap() {
                lines.push(raw);
            }
        }
        assert_eq!(lines, [r#"{"a":1}"#, r#"{"b":2}"#]);
        assert!(matches!(parser.finish(), Some(SseItem::Event { raw, .. }) if raw == "{}"));
        let mut long = &[b'x'; 17][..];
        assert_eq!(parser.next_item(&mut long), Err(Malformed));
    }

    fn items(mut parser: SseParser, text: &[u8]) -> Vec<SseItem> {
        let mut input = text;
        let mut out = Vec::new();
        while let Some(item) = parser.next_item(&mut input).unwrap() {
            out.push(item);
        }
        out
    }

    fn raw(item: &SseItem) -> &str {
        match item {
            SseItem::Comment(text) => text,
            SseItem::Event { raw, .. } => raw,
        }
    }

    #[test]
    fn a_recording_keeps_comments_and_the_text_of_each_block() {
        let text = b": hi\nid: 7\nevent: a\ndata: 1\ndata: 2\n\nevent: empty\n\n: ping\n";
        let got = items(SseParser::recording(1024), text);
        let got: Vec<&str> = got.iter().map(raw).collect();
        assert_eq!(
            got,
            [
                "hi",
                ": hi\nid: 7\nevent: a\ndata: 1\ndata: 2",
                "event: empty",
                "ping"
            ]
        );
    }

    #[test]
    fn a_recording_replaces_bytes_that_are_not_utf8() {
        let got = items(SseParser::recording(1024), b"data: a\xff\n\n");
        assert_eq!(raw(&got[0]), "data: a\u{fffd}");
        assert!(
            SseParser::new(1024)
                .next(&mut &b"data: a\xff\n\n"[..])
                .is_err()
        );
    }

    #[test]
    fn keep_alives_do_not_fill_the_limit() {
        let text = ": ping\n".repeat(100);
        assert_eq!(items(SseParser::recording(32), text.as_bytes()).len(), 100);
        let mut parser = SseParser::recording(8);
        assert!(parser.next_item(&mut &b"data: too long\n\n"[..]).is_err());
    }
}
