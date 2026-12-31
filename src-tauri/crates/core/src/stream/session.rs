//! One connection from the first attempt to its end: connect, read, reconnect.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use reqwest::header::HeaderValue;
use reqwest::{Client, Response};
use tokio::sync::Notify;
use tokio::time::Instant;
use tokio_util::sync::CancellationToken;

use super::MAX_MESSAGE_BYTES;
use super::llm::types::LlmApi;
use super::llm::{Reader, provider_message};
use super::log::{Log, NewRow};
use super::model::{
    StreamClosedBy, StreamDirection, StreamEvent, StreamPeer, StreamProblem, StreamRowKind,
    StreamStatus,
};
use super::prepare::Prepared;
use super::problem;
use super::sse_client::{self, Attempt, Opened};
use crate::http::{NetworkSettings, build_client};
use crate::mcp::sanitizer::Sanitizer;
use crate::request::PreparedRequest;
use crate::sse::{LineParser, Malformed, SseItem, SseParser};

/// Where events go. Called from the session's task.
pub type Events = Arc<dyn Fn(StreamEvent) + Send + Sync>;

/// How a stream is cut into messages.
enum Parser {
    Events(SseParser),
    Lines(LineParser),
}

impl Parser {
    fn next_item(&mut self, input: &mut &[u8]) -> Result<Option<SseItem>, Malformed> {
        match self {
            Parser::Events(parser) => parser.next_item(input),
            Parser::Lines(parser) => parser.next_item(input),
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Timing {
    /// Before reconnecting, when the server has not said with `retry`.
    pub retry_default: Duration,
    /// Never sooner than this, whatever the server says.
    pub retry_floor: Duration,
    /// A WebSocket waits twice as long after each failed attempt, up to this.
    pub retry_cap: Duration,
    /// How long a WebSocket waits for the answer to its close.
    pub close_wait: Duration,
    /// The shortest time between two ticks.
    pub tick: Duration,
}

impl Default for Timing {
    fn default() -> Timing {
        Timing {
            retry_default: Duration::from_secs(3),
            retry_floor: Duration::from_millis(500),
            retry_cap: Duration::from_secs(30),
            close_wait: Duration::from_secs(5),
            tick: Duration::from_millis(50),
        }
    }
}

pub fn lock(log: &Mutex<Log>) -> MutexGuard<'_, Log> {
    // A panic while holding it leaves plain data; keep going.
    log.lock().unwrap_or_else(|e| e.into_inner())
}

/// How reading a live stream stopped.
enum End {
    Cancelled,
    Finished,
    Broken,
    TooLarge,
    /// Cut by the user, to see it resume.
    Dropped,
}

pub struct Session {
    number: u64,
    participant: u8,
    pub(super) log: Arc<Mutex<Log>>,
    pub(super) cancel: CancellationToken,
    running: Arc<AtomicBool>,
    events: Events,
    pub(super) timing: Timing,
    pub(super) sanitizer: Sanitizer,
    pub(super) dirty: bool,
    pub(super) ticked: Instant,
    last_event_id: Option<String>,
    retry_ms: Option<u32>,
    dropped: Arc<Notify>,
    /// Set for a question to a model.
    answering: Option<Answering>,
}

struct Answering {
    reader: Reader,
    api: LlmApi,
    asked: Instant,
    /// The body that was sent, images left out, for the log.
    sent: String,
}

pub struct Start {
    pub number: u64,
    pub log: Arc<Mutex<Log>>,
    pub cancel: CancellationToken,
    pub participant: u8,
    /// Cleared when the session has ended.
    pub running: Arc<AtomicBool>,
    pub events: Events,
    pub timing: Timing,
    /// Told when an event stream is to be cut.
    pub dropped: Arc<Notify>,
}

/// The request again, asking the server to resume after `last_event_id`.
fn resuming(request: &PreparedRequest, last_event_id: Option<&str>) -> PreparedRequest {
    let mut request = request.clone();
    if let Some(id) = last_event_id.filter(|id| !id.is_empty())
        && HeaderValue::from_str(id).is_ok()
    {
        request
            .headers
            .retain(|(k, _)| !k.eq_ignore_ascii_case("last-event-id"));
        request
            .headers
            .push(("Last-Event-ID".to_owned(), id.to_owned()));
    }
    request
}

impl Session {
    pub fn new(start: Start) -> Session {
        Session {
            number: start.number,
            participant: start.participant,
            log: start.log,
            cancel: start.cancel,
            running: start.running,
            events: start.events,
            timing: start.timing,
            sanitizer: Sanitizer::default(),
            dirty: false,
            ticked: Instant::now(),
            last_event_id: None,
            retry_ms: None,
            dropped: start.dropped,
            answering: None,
        }
    }

    /// Reads what arrives as a model's answer to `sent`. Such a session never
    /// reconnects: that would ask, and charge, twice.
    pub fn answering(mut self, api: LlmApi, sent: String) -> Session {
        self.answering = Some(Answering {
            reader: Reader::new(api),
            api,
            asked: Instant::now(),
            sent,
        });
        self
    }

    fn pass_answer(&mut self) {
        let Some(part) = self.answering.as_mut().and_then(|a| a.reader.take()) else {
            return;
        };
        (self.events)(StreamEvent::Answer {
            session: self.number,
            text: part.text,
            reasoning: part.reasoning,
            usage: part.usage,
            stop: part.stop,
            error: part.error,
            ended: part.ended,
            first_text_ms: part.first_text_ms,
        });
    }

    /// The end marker came. Gemini has none, so its stream is read until it closes.
    fn answered(&self) -> bool {
        self.answering
            .as_ref()
            .is_some_and(|a| a.api != LlmApi::Gemini && a.reader.ended())
    }

    pub(super) fn tick(&mut self) {
        self.pass_answer();
        self.dirty = false;
        self.ticked = Instant::now();
        let (head, sent, received) = {
            let log = lock(&self.log);
            (log.head(), log.sent(), log.received())
        };
        (self.events)(StreamEvent::Tick {
            session: self.number,
            head,
            sent,
            received,
        });
    }

    /// Everything recorded is announced before the state changes.
    pub(super) fn status(&mut self, status: StreamStatus) {
        if self.dirty {
            self.tick();
        }
        (self.events)(StreamEvent::Status {
            session: self.number,
            participant: self.participant,
            status,
        });
    }

    pub(super) fn push(&mut self, mut row: NewRow) {
        row.participant = self.participant;
        lock(&self.log).push(row);
        self.dirty = true;
    }

    /// A row of one data channel.
    pub(super) fn push_to(&mut self, channel: u8, mut row: NewRow) {
        row.participant = channel;
        lock(&self.log).push(row);
        self.dirty = true;
    }

    pub(super) fn peer(&mut self, peer: StreamPeer) {
        if self.dirty {
            self.tick();
        }
        (self.events)(StreamEvent::Peer {
            session: self.number,
            peer,
        });
    }

    /// A row about the connection itself.
    pub(super) fn note(&mut self, kind: StreamRowKind, extract: &str, retry_ms: Option<u32>) {
        let event_id = (kind == StreamRowKind::Resume)
            .then_some(self.last_event_id.as_deref())
            .flatten()
            .map(|id| self.sanitizer.known(id));
        self.push(NewRow {
            event_id,
            retry_ms,
            extract: extract.to_owned(),
            ..NewRow::new(kind)
        });
    }

    fn record(&mut self, item: SseItem) {
        match item {
            SseItem::Comment(text) => {
                let text = self.sanitizer.known(&text);
                self.push(NewRow {
                    extract: text.clone(),
                    raw: text,
                    ..NewRow::new(StreamRowKind::Comment)
                });
            }
            SseItem::Event { event, raw } => {
                if let Some(id) = &event.id {
                    self.last_event_id = Some(id.clone());
                }
                self.retry_ms = event.retry_ms.or(self.retry_ms);
                let raw = self.sanitizer.known(&raw);
                let extract = match &event.data {
                    Some(data) => self.sanitizer.known(data),
                    None => raw.clone(),
                };
                if let Some(answering) = &mut self.answering
                    && event.data.is_some()
                {
                    let ms = u32::try_from(answering.asked.elapsed().as_millis());
                    let json = serde_json::from_str(&extract).ok();
                    answering
                        .reader
                        .add(&extract, json.as_ref(), ms.unwrap_or(u32::MAX));
                }
                let row = NewRow {
                    event: Some(self.sanitizer.known(&event.kind)),
                    event_id: event.id.map(|id| self.sanitizer.known(&id)),
                    retry_ms: event.retry_ms,
                    raw,
                    extract,
                    ..NewRow::new(StreamRowKind::Message)
                };
                self.push(row);
            }
        }
    }

    async fn read(&mut self, mut response: Response, lines: bool) -> End {
        let mut parser = if lines {
            Parser::Lines(LineParser::new(MAX_MESSAGE_BYTES))
        } else {
            Parser::Events(SseParser::recording(MAX_MESSAGE_BYTES))
        };
        // Registered now, so a drop asked while a chunk is being read is not missed.
        let dropped = Arc::clone(&self.dropped);
        let dropped = dropped.notified();
        tokio::pin!(dropped);
        dropped.as_mut().enable();
        loop {
            let due = self.ticked + self.timing.tick;
            tokio::select! {
                biased;
                () = self.cancel.cancelled() => return End::Cancelled,
                () = &mut dropped => return End::Dropped,
                chunk = response.chunk() => match chunk {
                    Ok(Some(chunk)) => {
                        let mut input = &chunk[..];
                        loop {
                            match parser.next_item(&mut input) {
                                Ok(Some(item)) => {
                                    self.record(item);
                                    if self.answered() {
                                        return End::Finished;
                                    }
                                }
                                Ok(None) => break,
                                Err(_) => return End::TooLarge,
                            }
                        }
                        // A stream that never pauses must still be announced.
                        if self.dirty && Instant::now() >= self.ticked + self.timing.tick {
                            self.tick();
                        }
                    }
                    Ok(None) => {
                        if let Parser::Lines(lines) = &mut parser
                            && let Some(item) = lines.finish()
                        {
                            self.record(item);
                        }
                        return End::Finished;
                    }
                    Err(_) => return End::Broken,
                },
                () = tokio::time::sleep_until(due), if self.dirty => self.tick(),
            }
        }
    }

    /// Runs until the connection ends for good.
    async fn follow(
        &mut self,
        client: &Client,
        prepared: &Prepared,
        settings: &NetworkSettings,
        reconnect: bool,
    ) -> StreamStatus {
        let closed = |by| StreamStatus::Closed {
            by,
            code: None,
            reason: String::new(),
        };
        let mut was_live = false;
        let mut attempt = 0;
        // Cut by the user and not yet back.
        let mut resuming_drop = false;
        loop {
            let request = resuming(&prepared.request, self.last_event_id.as_deref());
            let one = Attempt {
                client,
                request: &request,
                follow_redirects: settings.follow_redirects,
                timeout: settings.timeout,
                proxy: settings
                    .proxy_url
                    .as_deref()
                    .is_some_and(|p| !p.trim().is_empty()),
            };
            let cancel = self.cancel.clone();
            let opened = tokio::select! {
                biased;
                () = cancel.cancelled() => return closed(StreamClosedBy::User),
                opened = sse_client::open(one, &mut self.sanitizer) => opened,
            };
            let problem: StreamProblem = match opened {
                Ok(Opened::Stop) => return closed(StreamClosedBy::ServerAskedToStop),
                Ok(Opened::Stream(response, handshake, lines)) => {
                    if was_live {
                        self.note(StreamRowKind::Resume, "Reconnected", None);
                    }
                    was_live = true;
                    attempt = 0;
                    resuming_drop = false;
                    self.status(StreamStatus::Live {
                        handshake,
                        unresponsive: false,
                    });
                    match self.read(response, lines).await {
                        End::Cancelled => return closed(StreamClosedBy::User),
                        End::TooLarge => {
                            return StreamStatus::Lost {
                                problem: problem::too_large(MAX_MESSAGE_BYTES),
                            };
                        }
                        End::Finished if !reconnect => return closed(StreamClosedBy::Server),
                        End::Broken if !reconnect => {
                            return StreamStatus::Lost {
                                problem: problem::lost(),
                            };
                        }
                        End::Finished => problem::ended(),
                        End::Broken => problem::lost(),
                        // Resumed once even when reconnecting is off: that is the test.
                        End::Dropped if self.answering.is_some() => {
                            return closed(StreamClosedBy::User);
                        }
                        End::Dropped => {
                            resuming_drop = true;
                            problem::lost()
                        }
                    }
                }
                // Never live, or the server answered with something else than a stream.
                Err(mut problem) if !was_live || problem.reply.is_some() => {
                    // A model API says why in its own words.
                    if self.answering.is_some()
                        && let Some(said) = problem
                            .reply
                            .as_ref()
                            .and_then(|reply| provider_message(&reply.body))
                    {
                        problem.message = said;
                    }
                    return StreamStatus::Failed { problem };
                }
                Err(problem) if resuming_drop && !reconnect => {
                    return StreamStatus::Lost { problem };
                }
                Err(problem) => problem,
            };

            attempt += 1;
            let delay = self
                .retry_ms
                .map_or(self.timing.retry_default, |ms| {
                    Duration::from_millis(ms.into())
                })
                .max(self.timing.retry_floor);
            let delay_ms = u32::try_from(delay.as_millis()).unwrap_or(u32::MAX);
            if attempt == 1 {
                let why = if resuming_drop {
                    "Dropped by you"
                } else {
                    &problem.message
                };
                self.note(StreamRowKind::Drop, why, None);
            }
            self.note(StreamRowKind::Wait, "Waiting to reconnect", Some(delay_ms));
            self.status(StreamStatus::Reconnecting {
                attempt,
                delay_ms,
                problem,
            });
            let cancel = self.cancel.clone();
            tokio::select! {
                biased;
                () = cancel.cancelled() => return closed(StreamClosedBy::User),
                () = tokio::time::sleep(delay) => {}
            }
        }
    }

    pub async fn run(
        mut self,
        prepared: Result<Prepared, StreamProblem>,
        settings: NetworkSettings,
        reconnect: bool,
    ) {
        self.status(StreamStatus::Connecting);
        let end = match prepared {
            Err(problem) => StreamStatus::Failed { problem },
            Ok(prepared) => {
                self.sanitizer.add_secrets(&prepared.secrets);
                if let Some(answering) = &mut self.answering {
                    answering.asked = Instant::now();
                    let sent = self.sanitizer.known(&answering.sent);
                    self.push(NewRow {
                        direction: StreamDirection::Sent,
                        extract: sent.clone(),
                        raw: sent,
                        ..NewRow::new(StreamRowKind::Message)
                    });
                }
                match build_client(&settings, None) {
                    Ok(client) => self.follow(&client, &prepared, &settings, reconnect).await,
                    Err(failure) => StreamStatus::Failed {
                        problem: problem::problem(
                            super::model::StreamProblemReason::Proxy,
                            failure.message(),
                        ),
                    },
                }
            }
        };
        self.finish(end);
    }

    /// The last status of the session.
    pub(super) fn finish(&mut self, end: StreamStatus) {
        // Before the event, so a new connection made on hearing it is counted right.
        self.running.store(false, Ordering::SeqCst);
        self.status(end);
    }
}
