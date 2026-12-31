//! The messages of one session, newest kept. Text arrives here already masked.

use std::collections::VecDeque;
use std::time::Instant;

use super::checks::{Arrivals, Checks};
use super::model::{
    StreamCheck, StreamCheckResult, StreamDirection, StreamField, StreamFormat, StreamMapping,
    StreamRow, StreamRowKind, StreamRows,
};
use super::path;
use super::project::Projector;
use super::socketio::packet;
use super::{MAX_LOG_BYTES, MAX_ROWS};

const EXTRACT_CHARS: usize = 200;
/// Messages looked at when suggesting paths, newest first.
const SUGGEST_FROM: usize = 50;
const SUGGESTIONS: usize = 40;
/// What some AI APIs send last. It ends the stream and is not data.
const END_MARKER: &str = "[DONE]";

fn elapsed_ms(since: Instant) -> u64 {
    u64::try_from(since.elapsed().as_millis()).unwrap_or(u64::MAX)
}

fn is_received(row: &StreamRow) -> bool {
    row.kind == StreamRowKind::Message && row.direction == StreamDirection::Received
}

/// A row to be added.
pub struct NewRow {
    pub kind: StreamRowKind,
    pub direction: StreamDirection,
    pub format: StreamFormat,
    pub participant: u8,
    /// Bytes on the wire, when `raw` is not the message itself.
    pub size: Option<u64>,
    pub event: Option<String>,
    pub event_id: Option<String>,
    pub retry_ms: Option<u32>,
    /// The text as it came, for the detail view and the search.
    pub raw: String,
    /// What the list shows.
    pub extract: String,
}

impl NewRow {
    /// A received text row with nothing in it yet.
    pub fn new(kind: StreamRowKind) -> NewRow {
        NewRow {
            kind,
            direction: StreamDirection::Received,
            format: StreamFormat::Text,
            participant: 0,
            size: None,
            event: None,
            event_id: None,
            retry_ms: None,
            raw: String::new(),
            extract: String::new(),
        }
    }
}

struct Entry {
    row: StreamRow,
    raw: String,
}

pub struct Log {
    began: Instant,
    entries: VecDeque<Entry>,
    bytes: usize,
    head: u64,
    received: u64,
    sent: u64,
    projector: Projector,
    framing: Framing,
    /// Socket.IO with recovery: the server marks its events with where they stand.
    offsets: bool,
    arrivals: Arrivals,
    checks: Checks,
}

/// How the content of a message sits in what is kept of it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Framing {
    /// It is the message.
    Plain,
    /// The `data` lines of an event-stream block.
    EventStream,
    /// The arguments of a Socket.IO packet.
    SocketIo,
}

/// One line, cut to what a list row can show.
fn one_line(text: &str) -> String {
    text.chars()
        .take(EXTRACT_CHARS)
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect()
}

/// The `data` lines of an event block, joined as a client would.
fn data_of(raw: &str) -> Option<String> {
    // A line of newline-delimited JSON is the data itself.
    if raw.starts_with(['{', '[']) {
        return Some(raw.to_owned());
    }
    let lines: Vec<&str> = raw
        .lines()
        .filter_map(|line| match line.strip_prefix("data") {
            Some("") => Some(""),
            Some(rest) => rest
                .strip_prefix(':')
                .map(|v| v.strip_prefix(' ').unwrap_or(v)),
            None => None,
        })
        .collect();
    (!lines.is_empty()).then(|| lines.join("\n"))
}

/// The message's data as a client would get it.
fn content(raw: &str, framing: Framing, offsets: bool) -> String {
    match framing {
        Framing::Plain => None,
        Framing::EventStream => data_of(raw),
        Framing::SocketIo => packet::content(raw, offsets),
    }
    .unwrap_or_else(|| raw.to_owned())
}

fn project(projector: &mut Projector, row: &mut StreamRow, raw: &str, framing: Framing) {
    let sent = row.direction == StreamDirection::Sent;
    row.item = match framing {
        _ if row.kind != StreamRowKind::Message => None,
        // What was asked of a model is not part of its answer.
        Framing::EventStream if sent => None,
        Framing::EventStream => data_of(raw)
            .and_then(|data| projector.item(row.event.as_deref().unwrap_or("message"), &data)),
        _ if row.format != StreamFormat::Text => None,
        Framing::Plain => projector.socket_item(sent, raw),
        Framing::SocketIo => {
            packet::first_argument(raw).and_then(|data| projector.socket_item(sent, &data))
        }
    };
}

impl Log {
    /// Events that arrive from now on end with a recovery mark.
    pub fn set_offsets(&mut self, offsets: bool) {
        self.offsets = offsets;
    }

    pub fn marks(&self) -> bool {
        self.offsets
    }

    fn marked(&self, row: &StreamRow) -> bool {
        self.offsets && row.direction == StreamDirection::Received
    }

    pub fn new(mapping: StreamMapping, framing: Framing) -> Log {
        Log {
            projector: Projector::new(mapping),
            began: Instant::now(),
            entries: VecDeque::new(),
            bytes: 0,
            head: 0,
            received: 0,
            sent: 0,
            framing,
            offsets: false,
            arrivals: Arrivals::default(),
            checks: Checks::default(),
        }
    }

    pub fn push(&mut self, new: NewRow) {
        self.head += 1;
        if new.kind == StreamRowKind::Message {
            match new.direction {
                StreamDirection::Received => self.received += 1,
                StreamDirection::Sent => self.sent += 1,
            }
        }
        let mut row = StreamRow {
            sequence: self.head,
            at_ms: elapsed_ms(self.began),
            direction: new.direction,
            kind: new.kind,
            format: new.format,
            participant: new.participant,
            event: new.event,
            event_id: new.event_id,
            retry_ms: new.retry_ms,
            size: new.size.unwrap_or(new.raw.len() as u64),
            extract: one_line(&new.extract),
            item: None,
        };
        project(&mut self.projector, &mut row, &new.raw, self.framing);
        if is_received(&row) {
            self.arrivals.add(row.at_ms);
            if self.checks.reads() {
                let content = content(&new.raw, self.framing, self.offsets);
                let marker = self.framing == Framing::EventStream && content == END_MARKER;
                self.checks.read(row.at_ms, &content, marker);
            }
        }
        self.bytes += new.raw.len();
        self.entries.push_back(Entry { row, raw: new.raw });
        // The newest row always stays, however large.
        while self.entries.len() > 1
            && (self.entries.len() > MAX_ROWS || self.bytes > MAX_LOG_BYTES)
        {
            if let Some(old) = self.entries.pop_front() {
                self.bytes -= old.raw.len();
            }
        }
    }

    /// The results of `checks`. Ones that differ from last time first read the kept messages.
    pub fn check(&mut self, checks: Vec<StreamCheck>, live: bool) -> Vec<StreamCheckResult> {
        if !self.checks.same(&checks) {
            let mut next = Checks::new(checks);
            if next.reads() {
                for Entry { row, raw } in &self.entries {
                    if !is_received(row) {
                        continue;
                    }
                    let content = content(raw, self.framing, self.offsets);
                    let marker = self.framing == Framing::EventStream && content == END_MARKER;
                    next.read(row.at_ms, &content, marker);
                }
            }
            self.checks = next;
        }
        // Once ended, the last row says when.
        let end = if live {
            elapsed_ms(self.began)
        } else {
            self.entries.back().map_or(0, |e| e.row.at_ms)
        };
        self.checks.results(&self.arrivals, end, live)
    }

    /// Reads every kept message again with other paths.
    pub fn set_mapping(&mut self, mapping: StreamMapping) {
        self.projector = Projector::new(mapping);
        for entry in &mut self.entries {
            project(
                &mut self.projector,
                &mut entry.row,
                &entry.raw,
                self.framing,
            );
        }
    }

    /// The paths found in the newest messages that are JSON.
    pub fn fields(&self) -> Vec<StreamField> {
        let mut fields: Vec<StreamField> = Vec::new();
        let messages = self
            .entries
            .iter()
            .rev()
            .filter(|e| e.row.kind == StreamRowKind::Message)
            .filter(|e| {
                self.framing != Framing::EventStream || e.row.direction == StreamDirection::Received
            })
            .take(SUGGEST_FROM);
        for entry in messages {
            let Ok(value) =
                serde_json::from_str(&content(&entry.raw, self.framing, self.marked(&entry.row)))
            else {
                continue;
            };
            for (path, sample) in path::leaves(&value) {
                if fields.len() < SUGGESTIONS && !fields.iter().any(|f| f.path == path) {
                    fields.push(StreamField { path, sample });
                }
            }
        }
        fields
    }

    pub fn head(&self) -> u64 {
        self.head
    }

    pub fn received(&self) -> u64 {
        self.received
    }

    pub fn sent(&self) -> u64 {
        self.sent
    }

    fn first(&self) -> u64 {
        self.entries
            .front()
            .map_or(self.head + 1, |e| e.row.sequence)
    }

    /// Where the row with `sequence` is, or would be.
    fn index_of(&self, sequence: u64) -> usize {
        usize::try_from(sequence.saturating_sub(self.first())).unwrap_or(usize::MAX)
    }

    pub fn rows(&self, after: u64, limit: usize) -> StreamRows {
        let rows = self
            .entries
            .iter()
            .skip(self.index_of(after.saturating_add(1)))
            .take(limit)
            .map(|e| e.row.clone())
            .collect();
        StreamRows {
            rows,
            first: self.first(),
            head: self.head,
        }
    }

    fn entry(&self, sequence: u64) -> Option<&Entry> {
        self.entries
            .get(self.index_of(sequence))
            .filter(|e| e.row.sequence == sequence)
    }

    /// The message as it came.
    pub fn raw(&self, sequence: u64) -> Option<String> {
        self.entry(sequence).map(|e| e.raw.clone())
    }

    /// Its data, laid out when it is JSON.
    pub fn pretty(&self, sequence: u64) -> Option<String> {
        let entry = self.entry(sequence)?;
        let data = content(&entry.raw, self.framing, self.marked(&entry.row));
        let json = serde_json::from_str::<serde_json::Value>(&data)
            .ok()
            .and_then(|value| serde_json::to_string_pretty(&value).ok());
        Some(json.unwrap_or(data))
    }

    /// Every kept row with its whole content, one JSON object per line. Secrets were
    /// masked before the rows were kept. `names` are the participants, in their order.
    pub fn export(&self, names: &[&str]) -> String {
        let mut lines = String::new();
        for Entry { row, raw } in &self.entries {
            let line = serde_json::json!({
                "sequence": row.sequence,
                "atMs": row.at_ms,
                "direction": row.direction,
                "kind": row.kind,
                "format": row.format,
                "participant": row.participant,
                "name": names.get(usize::from(row.participant)).filter(|n| !n.is_empty()),
                "event": row.event,
                "eventId": row.event_id,
                "retryMs": row.retry_ms,
                "size": row.size,
                // A row about the connection has only its sentence.
                "data": if raw.is_empty() { &row.extract } else { raw },
            });
            lines.push_str(&line.to_string());
            lines.push('\n');
        }
        lines
    }

    /// Sequence numbers of the rows that contain `text`, ignoring case.
    pub fn search(&self, text: &str) -> Vec<u64> {
        let needle = text.to_lowercase();
        if needle.is_empty() {
            return Vec::new();
        }
        self.entries
            .iter()
            .filter(|e| e.raw.to_lowercase().contains(&needle))
            .map(|e| e.row.sequence)
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::super::model::StreamCheckRule;
    use super::*;

    fn message(raw: &str) -> NewRow {
        NewRow {
            raw: raw.to_owned(),
            extract: raw.to_owned(),
            ..NewRow::new(StreamRowKind::Message)
        }
    }

    #[test]
    fn an_export_has_one_line_for_each_kept_row_with_its_whole_content() {
        let mut log = Log::new(StreamMapping::default(), Framing::Plain);
        log.push(message("{\"text\":\"two\nlines\"}"));
        log.push(NewRow {
            extract: "Reconnected".to_owned(),
            ..NewRow::new(StreamRowKind::Resume)
        });
        let export = log.export(&["Ali"]);
        let lines: Vec<serde_json::Value> = export
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect();
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0]["data"], "{\"text\":\"two\nlines\"}");
        assert_eq!(lines[0]["name"], "Ali");
        assert_eq!(lines[1]["data"], "Reconnected");
        assert_eq!(lines[1]["kind"], "resume");
    }

    #[test]
    fn the_oldest_rows_are_dropped_and_paging_starts_at_the_first_kept() {
        let mut log = Log::new(StreamMapping::default(), Framing::EventStream);
        for i in 0..MAX_ROWS + 3 {
            log.push(message(&format!("data: {i}")));
        }
        let page = log.rows(0, 2);
        assert_eq!((page.first, page.head), (4, MAX_ROWS as u64 + 3));
        assert_eq!(page.rows[0].sequence, 4);
        assert_eq!(log.rows(page.head - 1, 10).rows.len(), 1);
        assert_eq!(log.raw(3), None);
        assert_eq!(log.raw(4).as_deref(), Some("data: 3"));
        assert_eq!(log.received(), MAX_ROWS as u64 + 3);
    }

    #[test]
    fn large_messages_are_dropped_by_size_but_the_newest_stays() {
        let mut log = Log::new(StreamMapping::default(), Framing::EventStream);
        log.push(message(&"a".repeat(MAX_LOG_BYTES)));
        log.push(message(&"b".repeat(MAX_LOG_BYTES + 1)));
        let page = log.rows(0, 10);
        assert_eq!(page.rows.len(), 1);
        assert_eq!(page.first, 2);
        assert_eq!(page.rows[0].extract.len(), EXTRACT_CHARS);
    }

    #[test]
    fn checks_read_the_kept_rows_once_and_then_each_new_one() {
        let checks = || {
            vec![StreamCheck {
                id: "a".into(),
                rule: StreamCheckRule::Json,
            }]
        };
        let mut log = Log::new(StreamMapping::default(), Framing::EventStream);
        log.push(message("data: {}"));
        assert_eq!(log.check(checks(), true)[0].note, "1 checked");
        log.push(message("data: nope"));
        log.push(message("data: [DONE]"));
        assert_eq!(log.check(checks(), true)[0].note, "1 of 2 are not JSON");
    }

    #[test]
    fn pretty_lays_out_json_data_and_search_reads_past_the_extract() {
        let mut log = Log::new(StreamMapping::default(), Framing::EventStream);
        log.push(message("event: a\ndata: {\"a\":\ndata: 1}"));
        log.push(message(&format!("data: {}Needle", "x".repeat(500))));
        assert_eq!(log.pretty(1).as_deref(), Some("{\n  \"a\": 1\n}"));
        assert_eq!(log.search("needle"), [2]);
        assert_eq!(log.search(""), Vec::<u64>::new());
    }
}
