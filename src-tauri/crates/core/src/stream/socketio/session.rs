//! A Socket.IO session: join the namespace, pass events both ways, keep the pings
//! answered and reconnect.

use std::collections::BTreeMap;
use std::time::{Duration, Instant};

use serde_json::Value;
use tokio::sync::mpsc;
use url::Url;

use super::super::log::NewRow;
use super::super::model::{
    SocketIoTransport, StreamClosedBy, StreamDirection, StreamFormat, StreamHandshake,
    StreamProblem, StreamProblemReason as Reason, StreamRowKind, StreamStatus,
};
use super::super::prepare::Prepared;
use super::super::problem;
use super::super::session::Session;
use super::super::ws_client::{
    Command, Outgoing, WebSocketRun, by_user, close_text, closed, connect_problem, hex, set,
};
use super::packet::{self, Engine, Kind, Packet};
use super::transport::{self, Frame, Link, OpenError, Request};
use crate::failure::Failure;
use crate::http::NetworkSettings;

/// What a Socket.IO connection asks for, with its variables filled in.
#[derive(Clone)]
pub struct SocketIoRun {
    /// Starts with `/`.
    pub namespace: String,
    pub path: String,
    pub transport: SocketIoTransport,
    pub auth: Option<Value>,
    pub ack_timeout: Duration,
}

/// Our events that still wait for their answer.
#[derive(Default)]
struct Acks {
    next: u64,
    waiting: BTreeMap<u64, (String, Instant)>,
}

enum End {
    /// Closed or dropped by the user.
    User,
    /// The server took us out of the namespace, or closed the socket.
    Server(String),
    Cancelled,
    Lost,
    Failed(StreamProblem),
}

/// A joined namespace.
struct Joined {
    link: Link,
    ping_wait: Duration,
    handshake: StreamHandshake,
}

enum JoinError {
    Cancelled,
    Problem(StreamProblem),
}

fn waited(since: Instant) -> u128 {
    since.elapsed().as_millis()
}

fn refusal(namespace: &str, data: Option<&Value>) -> StreamProblem {
    let said = data
        .and_then(|d| d["message"].as_str())
        .unwrap_or("no reason given");
    problem::problem(
        Reason::NamespaceRefused,
        format!("The connection worked, but the server refused the namespace {namespace}: {said}."),
    )
}

impl Session {
    /// A packet as a row: its arguments in the list, the packet itself in the detail.
    fn record_packet(
        &mut self,
        kind: StreamRowKind,
        direction: StreamDirection,
        text: &str,
        event: Option<&str>,
        id: Option<u64>,
    ) {
        let raw = self.sanitizer.known(text);
        let extract = packet::content(&raw).unwrap_or_else(|| raw.clone());
        let event = event.map(|name| self.sanitizer.known(name));
        self.push(NewRow {
            direction,
            event,
            event_id: id.map(|id| id.to_string()),
            size: Some(text.len() as u64),
            raw,
            extract,
            ..NewRow::new(kind)
        });
    }

    fn record_binary(&mut self, data: &[u8]) {
        let raw = hex(data, &self.sanitizer);
        self.push(NewRow {
            format: StreamFormat::Binary,
            size: Some(data.len() as u64),
            extract: raw.clone(),
            raw,
            ..NewRow::new(StreamRowKind::Message)
        });
    }

    async fn emit(
        &mut self,
        link: &mut Link,
        namespace: &str,
        acks: &mut Acks,
        message: &Outgoing,
    ) -> Result<(), Failure> {
        let Outgoing::Event { name, args, ack } = message else {
            return Err(Failure::Validation(
                "A Socket.IO connection sends events, with a name.".into(),
            ));
        };
        let mut data = vec![Value::from(name.as_str())];
        data.extend(args.iter().cloned());
        let mut packet = Packet::new(Kind::Event, namespace, Some(Value::Array(data)));
        if *ack {
            packet.id = Some(acks.next);
        }
        let text = packet.encode();
        link.send(text.clone()).await?;
        if let Some(id) = packet.id {
            acks.next += 1;
            acks.waiting.insert(id, (name.clone(), Instant::now()));
        }
        self.record_packet(
            StreamRowKind::Message,
            StreamDirection::Sent,
            &text,
            Some(name),
            packet.id,
        );
        Ok(())
    }

    /// An answer to one of our events.
    fn acknowledged(&mut self, text: &str, id: u64, acks: &mut Acks) {
        let Some((name, sent)) = acks.waiting.remove(&id) else {
            return;
        };
        let raw = self.sanitizer.known(text);
        let said = packet::content(&raw).unwrap_or_default();
        let name = self.sanitizer.known(&name);
        self.push(NewRow {
            event: Some(name),
            event_id: Some(id.to_string()),
            size: Some(text.len() as u64),
            extract: format!("Acknowledged after {} ms {said}", waited(sent)),
            raw,
            ..NewRow::new(StreamRowKind::Ack)
        });
    }

    fn give_up_acks(&mut self, acks: &mut Acks, timeout: Duration) {
        let late: Vec<u64> = acks
            .waiting
            .iter()
            .filter(|(_, (_, sent))| sent.elapsed() >= timeout)
            .map(|(id, _)| *id)
            .collect();
        for id in late {
            if let Some((name, _)) = acks.waiting.remove(&id) {
                let name = self.sanitizer.known(&name);
                self.push(NewRow {
                    event: Some(name),
                    event_id: Some(id.to_string()),
                    extract: "No acknowledgement".to_owned(),
                    ..NewRow::new(StreamRowKind::NoAck)
                });
            }
        }
    }

    /// Opens the session and joins the namespace, all within the connect timeout.
    async fn join(
        &mut self,
        request: &Request,
        options: &SocketIoRun,
        settings: &NetworkSettings,
    ) -> Result<Joined, JoinError> {
        let began = Instant::now();
        let cancel = self.cancel.clone();
        let proxy = settings
            .proxy_url
            .as_deref()
            .is_some_and(|p| !p.trim().is_empty());
        let opening = transport::open(request, options.transport, settings, cancel.clone());
        let session = tokio::select! {
            biased;
            () = cancel.cancelled() => return Err(JoinError::Cancelled),
            session = tokio::time::timeout(settings.timeout, opening) => session.map_err(|_| {
                JoinError::Problem(problem::network(crate::http::NetworkProblem::TimedOut, proxy))
            })?,
        };
        let transport::Session {
            mut link,
            opened,
            handshake: shown,
            steps,
        } = session.map_err(|error| match error {
            OpenError::Socket(error) => connect_problem(error, proxy, &mut self.sanitizer)
                .map_or(JoinError::Cancelled, JoinError::Problem),
            OpenError::Problem(problem) => JoinError::Problem(problem),
            OpenError::Refused(mut reply) => {
                reply.body = self.sanitizer.known(&reply.body);
                JoinError::Problem(problem::refused(reply))
            }
        })?;
        let handshake = self.handshake(shown, &request.url, began.elapsed());
        for step in steps {
            self.note(StreamRowKind::Open, step, None);
        }

        let namespace = &options.namespace;
        let connect = Packet::new(Kind::Connect, namespace, options.auth.clone()).encode();
        link.send(connect)
            .await
            .map_err(|_| JoinError::Problem(problem::lost()))?;
        let answer = async {
            loop {
                let frame = link.next().await.ok_or(JoinError::Cancelled)?;
                let Frame::Packet(text) = frame else {
                    return Err(JoinError::Problem(problem::lost()));
                };
                match packet::engine(&text) {
                    Some(Engine::Ping(data)) => {
                        let _ = link.send(format!("3{data}")).await;
                    }
                    Some(Engine::Message(message)) => {
                        let Some(packet) = Packet::parse(message) else {
                            continue;
                        };
                        // A version 2 server joins `/` unasked, without saying who we are.
                        if packet.kind == Kind::Connect && packet.data.is_none() {
                            return Err(JoinError::Problem(transport::old_version()));
                        }
                        if packet.namespace != *namespace {
                            continue;
                        }
                        match packet.kind {
                            Kind::Connect => return Ok(()),
                            Kind::ConnectError => {
                                return Err(JoinError::Problem(refusal(
                                    namespace,
                                    packet.data.as_ref(),
                                )));
                            }
                            _ => {}
                        }
                    }
                    Some(Engine::Close) => return Err(JoinError::Problem(problem::lost())),
                    _ => {}
                }
            }
        };
        tokio::time::timeout(settings.timeout, answer)
            .await
            .map_err(|_| {
                JoinError::Problem(problem::network(
                    crate::http::NetworkProblem::TimedOut,
                    proxy,
                ))
            })??;
        Ok(Joined {
            link,
            ping_wait: Duration::from_millis(opened.ping_interval + opened.ping_timeout),
            handshake,
        })
    }

    /// Passes events both ways until the connection is over.
    async fn exchange(
        &mut self,
        joined: Joined,
        commands: &mut mpsc::UnboundedReceiver<Command>,
        run: &WebSocketRun,
        options: &SocketIoRun,
    ) -> End {
        let Joined {
            mut link,
            ping_wait,
            handshake,
        } = joined;
        let namespace = options.namespace.as_str();
        let mut acks = Acks::default();
        self.status(StreamStatus::Live {
            handshake,
            unresponsive: false,
        });
        for message in &run.on_connect {
            // A connection that fails here is reported by the reading side.
            if self
                .emit(&mut link, namespace, &mut acks, message)
                .await
                .is_err()
            {
                break;
            }
        }
        let mut heard = tokio::time::Instant::now();
        loop {
            let due = self.ticked + self.timing.tick;
            let answer_by = acks
                .waiting
                .values()
                .map(|(_, sent)| *sent + options.ack_timeout)
                .min();
            tokio::select! {
                biased;
                () = self.cancel.cancelled() => return End::Cancelled,
                Some(command) = commands.recv() => match command {
                    Command::Send { message, secrets, done } => {
                        self.sanitizer.add_secrets(&secrets);
                        let sent = self.emit(&mut link, namespace, &mut acks, &message).await;
                        let _ = done.send(sent);
                    }
                    Command::Close { done, .. } => {
                        let leave = Packet::new(Kind::Disconnect, namespace, None).encode();
                        let _ = link.send(leave).await;
                        link.close().await;
                        self.record_close(StreamDirection::Sent, "Disconnected".to_owned());
                        let _ = done.send(Ok(()));
                        return End::User;
                    }
                    Command::Mask(secrets) => self.sanitizer.add_secrets(&secrets),
                    Command::Drop => {
                        self.record_close(
                            StreamDirection::Sent,
                            "Dropped without a close".to_owned(),
                        );
                        return End::User;
                    }
                },
                () = tokio::time::sleep_until(answer_by.map_or(heard, Into::into)),
                    if answer_by.is_some() => self.give_up_acks(&mut acks, options.ack_timeout),
                () = tokio::time::sleep_until(heard + ping_wait) => return End::Lost,
                frame = link.next() => match frame {
                    None => return End::Cancelled,
                    Some(Frame::Packet(text)) => {
                        heard = tokio::time::Instant::now();
                        match packet::engine(&text) {
                            Some(Engine::Ping(data)) => {
                                let _ = link.send(format!("3{data}")).await;
                            }
                            Some(Engine::Message(message)) => {
                                if let Some(end) = self.received(&text, message, namespace, &mut acks) {
                                    return end;
                                }
                            }
                            Some(Engine::Close) => {
                                return End::Server("The server closed the session".to_owned());
                            }
                            _ => {}
                        }
                    }
                    Some(Frame::Binary(data)) => self.record_binary(&data),
                    Some(Frame::Closed { code, reason }) => {
                        let reason = self.sanitizer.known(&reason);
                        self.record_close(StreamDirection::Received, close_text(code, &reason));
                        return End::Lost;
                    }
                    Some(Frame::Lost) => return End::Lost,
                    Some(Frame::TooLarge) => {
                        return End::Failed(problem::too_large(run.max_message_bytes));
                    }
                    Some(Frame::Violation) => {
                        return End::Failed(problem::problem(
                            Reason::Protocol,
                            "The server broke the protocol.",
                        ));
                    }
                },
                () = tokio::time::sleep_until(due), if self.dirty => self.tick(),
            }
            // A connection that never pauses must still be announced.
            if self.dirty && tokio::time::Instant::now() >= self.ticked + self.timing.tick {
                self.tick();
            }
        }
    }

    /// One Socket.IO packet of the namespace.
    fn received(
        &mut self,
        text: &str,
        message: &str,
        namespace: &str,
        acks: &mut Acks,
    ) -> Option<End> {
        let Some(packet) = Packet::parse(message) else {
            self.record_packet(
                StreamRowKind::Message,
                StreamDirection::Received,
                text,
                None,
                None,
            );
            return None;
        };
        if packet.namespace != namespace {
            return None;
        }
        match packet.kind {
            Kind::Event | Kind::BinaryEvent => {
                let name = packet.event().map(|(name, _)| name);
                self.record_packet(
                    StreamRowKind::Message,
                    StreamDirection::Received,
                    text,
                    name,
                    packet.id,
                );
            }
            Kind::Ack | Kind::BinaryAck => {
                if let Some(id) = packet.id {
                    self.acknowledged(text, id, acks);
                }
            }
            Kind::Disconnect => {
                let said = "The server disconnected this client".to_owned();
                self.record_close(StreamDirection::Received, said.clone());
                return Some(End::Server(said));
            }
            Kind::Connect | Kind::ConnectError => {}
        }
        None
    }

    async fn follow_socketio(
        &mut self,
        prepared: Prepared,
        settings: &NetworkSettings,
        run: &WebSocketRun,
        options: &SocketIoRun,
    ) -> StreamStatus {
        let mut url: Url = prepared.request.url;
        url.set_path(&options.path);
        url.set_fragment(None);
        let request = Request {
            url,
            headers: prepared.request.headers,
            max_message_bytes: run.max_message_bytes,
        };
        let mut was_live = false;
        let mut delay = self.timing.retry_default;
        let mut attempt = 0;
        loop {
            let problem = match self.join(&request, options, settings).await {
                Ok(joined) => {
                    if was_live {
                        self.note(StreamRowKind::Resume, "Reconnected", None);
                    }
                    was_live = true;
                    attempt = 0;
                    delay = self.timing.retry_default;
                    let joined_text = format!("Joined the namespace {}", options.namespace);
                    self.note(StreamRowKind::Open, &joined_text, None);
                    let (sender, mut commands) = mpsc::unbounded_channel();
                    set(&run.socket, Some(sender));
                    let end = self.exchange(joined, &mut commands, run, options).await;
                    set(&run.socket, None);
                    // A disconnect that arrived as the connection ended still counts.
                    let asked_to_end = std::iter::from_fn(|| commands.try_recv().ok())
                        .any(|c| matches!(c, Command::Close { .. } | Command::Drop));
                    if asked_to_end && !matches!(end, End::User) {
                        return by_user();
                    }
                    match end {
                        End::User | End::Cancelled => return by_user(),
                        // Socket.IO clients do not come back when the server sends them away.
                        End::Server(reason) => {
                            return closed(StreamClosedBy::Server, None, reason);
                        }
                        End::Lost if !run.reconnect => {
                            return StreamStatus::Lost {
                                problem: problem::lost(),
                            };
                        }
                        End::Failed(problem) => return StreamStatus::Lost { problem },
                        End::Lost => problem::lost(),
                    }
                }
                Err(JoinError::Cancelled) => return by_user(),
                Err(JoinError::Problem(problem)) => {
                    // Never live, or the server answered and said no.
                    let said_no = problem.reply.is_some()
                        || matches!(
                            problem.reason,
                            Reason::NamespaceRefused | Reason::UnsupportedVersion
                        );
                    if !was_live || said_no {
                        return StreamStatus::Failed { problem };
                    }
                    problem
                }
            };

            attempt += 1;
            let wait = delay
                .max(self.timing.retry_floor)
                .min(self.timing.retry_cap);
            delay = wait.saturating_mul(2);
            let delay_ms = u32::try_from(wait.as_millis()).unwrap_or(u32::MAX);
            if attempt == 1 {
                self.note(StreamRowKind::Drop, &problem.message, None);
            }
            self.note(StreamRowKind::Wait, "Waiting to reconnect", Some(delay_ms));
            self.status(StreamStatus::Reconnecting {
                attempt,
                delay_ms,
                problem,
            });
            tokio::select! {
                biased;
                () = self.cancel.cancelled() => return by_user(),
                () = tokio::time::sleep(wait) => {}
            }
        }
    }

    /// Runs until the connection ends for good.
    pub async fn run_socketio(
        mut self,
        prepared: Result<Prepared, StreamProblem>,
        settings: NetworkSettings,
        run: WebSocketRun,
        options: SocketIoRun,
    ) {
        self.status(StreamStatus::Connecting);
        let end = match prepared {
            Err(problem) => StreamStatus::Failed { problem },
            Ok(prepared) => {
                self.sanitizer.add_secrets(&prepared.secrets);
                self.follow_socketio(prepared, &settings, &run, &options)
                    .await
            }
        };
        self.finish(end);
    }
}
