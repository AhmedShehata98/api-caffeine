//! Questions to model APIs, against a small server on a local port and the practice model.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::http::NetworkSettings;
use api_caffeine_core::request::{HttpRequestDraft, RequestAuth};
use api_caffeine_core::secrets::SecretStore;
use api_caffeine_core::stream::chats::ChatStore;
use api_caffeine_core::stream::llm::types::{LlmApi, LlmOptions, LlmRole, LlmStop, LlmTurn};
use api_caffeine_core::stream::model::{
    StreamClosedBy, StreamDirection, StreamEvent, StreamKind, StreamProblemReason as Reason,
    StreamStatus, StreamTarget, StreamVariables,
};
use api_caffeine_core::stream::registry::{Registry, Timing};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::mpsc::{UnboundedReceiver, unbounded_channel};

/// The requests the server received, head and body.
type Seen = Arc<Mutex<Vec<String>>>;

const CHUNKS: usize = 6_000;

async fn read_request(socket: &mut TcpStream) -> Option<String> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 4096];
    loop {
        let text = String::from_utf8_lossy(&buf).into_owned();
        if let Some((head, body)) = text.split_once("\r\n\r\n") {
            let length = head
                .lines()
                .filter_map(|l| l.split_once(':'))
                .find(|(name, _)| name.eq_ignore_ascii_case("content-length"))
                .and_then(|(_, v)| v.trim().parse::<usize>().ok())
                .unwrap_or(0);
            if body.len() >= length {
                return Some(text);
            }
        }
        let n = socket.read(&mut chunk).await.ok().filter(|n| *n > 0)?;
        buf.extend_from_slice(&chunk[..n]);
    }
}

async fn send(socket: &mut TcpStream, text: &str) {
    let _ = socket.write_all(text.as_bytes()).await;
    let _ = socket.flush().await;
}

async fn answer(mut socket: TcpStream, seen: Seen, elsewhere: String) {
    let Some(request) = read_request(&mut socket).await else {
        return;
    };
    let path = request.split_whitespace().nth(1).unwrap_or("/").to_owned();
    seen.lock().unwrap().push(request.clone());
    let socket = &mut socket;
    let stream = "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n";
    match path.split('?').next().unwrap_or("/") {
        "/long/chat/completions" => {
            send(socket, stream).await;
            let piece = "data: {\"choices\":[{\"delta\":{\"content\":\"x\"}}]}\n\n";
            send(socket, &piece.repeat(CHUNKS)).await;
            send(socket, "data: [DONE]\n\n").await;
            // Left open: the end marker ends it.
            let _ = socket.read(&mut [0u8; 16]).await;
        }
        "/forever/chat/completions" => {
            send(socket, stream).await;
            send(
                socket,
                "data: {\"choices\":[{\"delta\":{\"content\":\"a\"}}]}\n\n",
            )
            .await;
            let _ = socket.read(&mut [0u8; 16]).await;
        }
        "/no/v1/messages" => {
            let key = request
                .lines()
                .find_map(|l| l.strip_prefix("x-api-key: "))
                .unwrap_or_default()
                .to_owned();
            let body = format!(
                r#"{{"type":"error","error":{{"type":"authentication_error","message":"Bad key {key}"}}}}"#
            );
            let head = format!(
                "HTTP/1.1 401 Unauthorized\r\ncontent-type: application/json\r\n\
                 content-length: {}\r\nconnection: close\r\n\r\n",
                body.len()
            );
            send(socket, &format!("{head}{body}")).await;
        }
        "/away/v1/messages" => {
            let head = format!(
                "HTTP/1.1 307 Temporary Redirect\r\nlocation: {elsewhere}/stolen\r\n\
                 content-length: 0\r\nconnection: close\r\n\r\n"
            );
            send(socket, &head).await;
        }
        _ => {
            send(
                socket,
                "HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n",
            )
            .await;
        }
    }
}

async fn serve_with(elsewhere: String) -> (String, Seen) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let seen: Seen = Arc::default();
    let requests = Arc::clone(&seen);
    tokio::spawn(async move {
        while let Ok((socket, _)) = listener.accept().await {
            tokio::spawn(answer(socket, Arc::clone(&requests), elsewhere.clone()));
        }
    });
    (base, seen)
}

async fn serve() -> (String, Seen) {
    serve_with(String::new()).await
}

#[derive(Default)]
struct Store(Mutex<HashMap<String, String>>);

impl SecretStore for Store {
    fn get(&self, key: &str) -> Result<Option<String>, Failure> {
        Ok(self.0.lock().unwrap().get(key).cloned())
    }
    fn set(&self, key: &str, value: &str) -> Result<(), Failure> {
        self.0.lock().unwrap().insert(key.into(), value.into());
        Ok(())
    }
    fn remove(&self, key: &str) -> Result<(), Failure> {
        self.0.lock().unwrap().remove(key);
        Ok(())
    }
}

struct Question {
    url: String,
    api: LlmApi,
    model: &'static str,
    text: &'static str,
    key: &'static str,
    secret_keys: Vec<&'static str>,
}

fn ask(url: String) -> Question {
    Question {
        url,
        api: LlmApi::OpenaiChat,
        model: "m",
        text: "Hi",
        key: "",
        secret_keys: Vec::new(),
    }
}

fn target(question: Question) -> StreamTarget {
    let auth = if question.api == LlmApi::AnthropicMessages {
        RequestAuth::ApiKey {
            name: "x-api-key".into(),
            value: question.key.into(),
            location: Default::default(),
        }
    } else {
        RequestAuth::None
    };
    StreamTarget {
        id: "c1".into(),
        project_id: "p1".into(),
        secret_keys: question
            .secret_keys
            .iter()
            .map(|k| (*k).to_owned())
            .collect(),
        mapping: Default::default(),
        kind: StreamKind::Llm {
            request: HttpRequestDraft {
                url: question.url,
                auth,
                ..HttpRequestDraft::default()
            },
            options: LlmOptions {
                api: question.api,
                model: question.model.into(),
                ..LlmOptions::default()
            },
            chat_id: "chat1".into(),
            messages: vec![LlmTurn {
                role: LlmRole::User,
                text: question.text.into(),
                images: Vec::new(),
            }],
        },
    }
}

/// Everything a session said.
#[derive(Default, Debug)]
struct Heard {
    text: String,
    reasoning: String,
    stop: Option<LlmStop>,
    ended: bool,
}

struct Harness {
    registry: Registry,
    store: Store,
    _chats: tempfile::TempDir,
}

impl Harness {
    fn new() -> Harness {
        let chats = tempfile::tempdir().unwrap();
        let registry = Registry::with_timing(Timing {
            tick: Duration::from_millis(5),
            ..Timing::default()
        })
        .keeping_chats(ChatStore::new(chats.path()));
        registry.set_scope(Some(("u1".into(), "p1".into())));
        Harness {
            registry,
            store: Store::default(),
            _chats: chats,
        }
    }

    fn connect(
        &self,
        question: Question,
        variables: &StreamVariables,
    ) -> (u64, UnboundedReceiver<StreamEvent>) {
        let (send, events) = unbounded_channel();
        let settings = NetworkSettings {
            timeout: Duration::from_secs(5),
            follow_redirects: true,
            proxy_url: None,
        };
        let session = self
            .registry
            .connect(
                &self.store,
                target(question),
                variables,
                settings,
                Arc::new(move |event| {
                    let _ = send.send(event);
                }),
            )
            .unwrap();
        (session, events)
    }

    fn start(&self, question: Question) -> (u64, UnboundedReceiver<StreamEvent>) {
        self.connect(question, &StreamVariables::default())
    }

    fn exported(&self, session: u64) -> String {
        self.registry.export("c1", session).unwrap()
    }
}

/// Reads until the session ends; what was answered and the last status.
async fn finish(events: &mut UnboundedReceiver<StreamEvent>) -> (Heard, StreamStatus) {
    let mut heard = Heard::default();
    loop {
        let event = tokio::time::timeout(Duration::from_secs(10), events.recv())
            .await
            .expect("no event in time")
            .expect("events ended");
        match event {
            StreamEvent::Answer {
                text,
                reasoning,
                stop,
                ended,
                ..
            } => {
                heard.text.push_str(&text);
                heard.reasoning.push_str(&reasoning);
                heard.stop = stop;
                heard.ended = ended;
            }
            StreamEvent::Status { status, .. } => match status {
                StreamStatus::Connecting | StreamStatus::Live { .. } => {}
                end => return (heard, end),
            },
            _ => {}
        }
    }
}

fn closed(by: StreamClosedBy) -> StreamStatus {
    StreamStatus::Closed {
        by,
        code: None,
        reason: String::new(),
    }
}

#[tokio::test]
async fn a_long_answer_arrives_whole_though_the_log_keeps_less() {
    let (base, _) = serve().await;
    let h = Harness::new();
    let (session, mut events) = h.start(ask(format!("{base}/long/chat/completions")));
    let (heard, end) = finish(&mut events).await;
    assert_eq!(end, closed(StreamClosedBy::Server));
    assert_eq!(heard.text.len(), CHUNKS);
    assert!(heard.ended);
    assert!(h.registry.rows("c1", session, 0, 1).unwrap().first > 1);
}

#[tokio::test]
async fn an_answer_can_be_stopped() {
    let (base, _) = serve().await;
    let h = Harness::new();
    let (_, mut events) = h.start(ask(format!("{base}/forever/chat/completions")));
    loop {
        if let Some(StreamEvent::Answer { text, .. }) = events.recv().await {
            assert_eq!(text, "a");
            break;
        }
    }
    h.registry.disconnect("c1");
    let (_, end) = finish(&mut events).await;
    assert_eq!(end, closed(StreamClosedBy::User));
}

#[tokio::test]
async fn a_message_goes_out_as_it_was_typed_and_the_model_takes_variables() {
    let (base, seen) = serve().await;
    let h = Harness::new();
    let variables = StreamVariables {
        values: HashMap::from([("m".to_owned(), "gpt".to_owned())]),
        ..StreamVariables::default()
    };
    let mut question = ask(format!("{base}/long/chat/completions"));
    question.model = "{{m}}";
    question.text = "Say {{nothing}}";
    let (session, mut events) = h.connect(question, &variables);
    finish(&mut events).await;

    let request = seen.lock().unwrap()[0].clone();
    assert!(request.contains(r#""model":"gpt""#), "{request}");
    assert!(request.contains("Say {{nothing}}"), "{request}");
    assert!(
        request
            .to_lowercase()
            .contains("content-type: application/json")
    );
    let rows = h.registry.rows("c1", session, 0, 1_000).unwrap();
    assert!(rows.first > 1 || rows.rows[0].direction == StreamDirection::Sent);
}

#[tokio::test]
async fn a_refusal_is_said_in_the_providers_words_without_the_key() {
    let (base, seen) = serve().await;
    let h = Harness::new();
    let mut question = ask(format!("{base}/no/v1/messages"));
    question.api = LlmApi::AnthropicMessages;
    question.key = "sk-secret-123";
    let (session, mut events) = h.start(question);
    let (_, end) = finish(&mut events).await;
    let StreamStatus::Failed { problem } = end else {
        panic!("{end:?}");
    };
    assert_eq!(problem.reason, Reason::Unauthorized);
    assert!(
        problem.message.starts_with("Bad key "),
        "{}",
        problem.message
    );
    assert!(
        !problem.message.contains("sk-secret"),
        "{}",
        problem.message
    );
    assert!(!problem.reply.unwrap().body.contains("sk-secret"));
    assert!(!h.exported(session).contains("sk-secret"));
    let request = seen.lock().unwrap()[0].to_lowercase();
    assert!(request.contains("x-api-key: sk-secret-123"), "{request}");
    assert!(
        request.contains("anthropic-version: 2023-06-01"),
        "{request}"
    );
}

#[tokio::test]
async fn a_redirect_is_not_followed_so_the_key_stays() {
    let (elsewhere, stolen) = serve().await;
    let (base, _) = serve_with(elsewhere).await;
    let h = Harness::new();
    let mut question = ask(format!("{base}/away/v1/messages"));
    question.api = LlmApi::AnthropicMessages;
    question.key = "sk-secret-123";
    let (_, mut events) = h.start(question);
    let (_, end) = finish(&mut events).await;
    assert!(matches!(end, StreamStatus::Failed { .. }), "{end:?}");
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert!(stolen.lock().unwrap().is_empty());
}

#[tokio::test]
async fn a_kept_key_only_goes_where_it_was_saved_for() {
    let (base, seen) = serve().await;
    let h = Harness::new();
    let stored = |origin: &str| format!(r#"{{"auth.value":"sk-kept","llm.origin":"{origin}"}}"#);
    let question = || {
        let mut question = ask(format!("{base}/no/v1/messages"));
        question.api = LlmApi::AnthropicMessages;
        question.secret_keys = vec!["auth.value"];
        question
    };
    let key = "stream-secrets:u1:c1";
    h.store
        .set(key, &stored("https://api.anthropic.com"))
        .unwrap();
    let (_, mut events) = h.start(question());
    let (_, end) = finish(&mut events).await;
    let StreamStatus::Failed { problem } = end else {
        panic!("{end:?}");
    };
    assert_eq!(problem.reason, Reason::MissingSecret);
    assert!(problem.message.contains(&base), "{}", problem.message);
    assert!(seen.lock().unwrap().is_empty());

    h.store.set(key, &stored(&base)).unwrap();
    let (_, mut events) = h.start(question());
    finish(&mut events).await;
    assert!(seen.lock().unwrap()[0].contains("x-api-key: sk-kept"));
}

#[tokio::test]
async fn the_practice_model_answers_without_a_key() {
    let h = Harness::new();
    let (_, mut events) = h.start(ask("practice:llm/chat/completions".to_owned()));
    let (heard, end) = finish(&mut events).await;
    assert_eq!(end, closed(StreamClosedBy::Server));
    assert!(heard.text.contains("You asked: “Hi”"), "{}", heard.text);
    assert!(!heard.reasoning.is_empty());
    assert_eq!(heard.stop, Some(LlmStop::Complete));

    let mut question = ask("practice:llm/chat/completions".to_owned());
    question.text = "give me an error";
    let (_, mut events) = h.start(question);
    let (_, end) = finish(&mut events).await;
    assert!(
        matches!(&end, StreamStatus::Failed { problem } if problem.message.starts_with("Rate limit")),
        "{end:?}"
    );

    let mut question = ask("practice:llm/chat/completions".to_owned());
    question.text = "stop early";
    let (_, mut events) = h.start(question);
    let (heard, _) = finish(&mut events).await;
    assert!(!heard.ended);
}

#[tokio::test]
async fn the_practice_model_lists_itself() {
    let h = Harness::new();
    let list = h
        .registry
        .llm_models(
            &h.store,
            target(ask("practice:llm/models".to_owned())),
            &StreamVariables::default(),
            NetworkSettings {
                timeout: Duration::from_secs(5),
                follow_redirects: true,
                proxy_url: None,
            },
        )
        .await
        .unwrap();
    assert_eq!(list.problem, None);
    assert_eq!(list.models.len(), 1);
    assert_eq!(list.models[0].id, "practice");
}
