//! The WebSocket engine against real local servers and a local proxy.

use std::net::SocketAddr;
use std::time::Duration;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::http::{NetworkProblem, NetworkSettings};
use api_caffeine_core::websocket::{ConnectError, Event, Target, WebSocket, connect};
use futures_util::{SinkExt as _, StreamExt as _};
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::{TcpListener, TcpStream};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::{WebSocketStream, accept_hdr_async};
use tokio_util::sync::CancellationToken;
use url::Url;

fn settings() -> NetworkSettings {
    NetworkSettings {
        timeout: Duration::from_secs(5),
        follow_redirects: true,
        proxy_url: None,
    }
}

fn target(address: SocketAddr) -> Target {
    Target {
        url: Url::parse(&format!("ws://{address}/chat?room=1")).unwrap(),
        headers: vec![("x-token".into(), "abc".into())],
        subprotocols: Vec::new(),
        max_message_bytes: 1024,
    }
}

async fn listen() -> (TcpListener, SocketAddr) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    (listener, address)
}

/// Accepts one client, picks `subprotocol`, and runs `serve` on it.
async fn server<F, Fut>(subprotocol: Option<&'static str>, serve: F) -> SocketAddr
where
    F: FnOnce(WebSocketStream<TcpStream>) -> Fut + Send + 'static,
    Fut: Future<Output = ()> + Send,
{
    let (listener, address) = listen().await;
    tokio::spawn(async move {
        let (tcp, _) = listener.accept().await.unwrap();
        #[allow(clippy::result_large_err)]
        let answer = move |request: &Request, mut response: Response| {
            assert_eq!(request.uri().path_and_query().unwrap(), "/chat?room=1");
            assert_eq!(request.headers()["x-token"], "abc");
            if let Some(chosen) = subprotocol {
                response
                    .headers_mut()
                    .insert("sec-websocket-protocol", chosen.parse().unwrap());
            }
            Ok(response)
        };
        serve(accept_hdr_async(tcp, answer).await.unwrap()).await;
    });
    address
}

async fn echo(mut socket: WebSocketStream<TcpStream>) {
    while let Some(Ok(message)) = socket.next().await {
        if (message.is_text() || message.is_binary()) && socket.send(message).await.is_err() {
            break;
        }
    }
}

/// Answers any request with `response` as it is.
async fn raw_server(response: &'static str) -> SocketAddr {
    let (listener, address) = listen().await;
    tokio::spawn(async move {
        let (mut tcp, _) = listener.accept().await.unwrap();
        read_head(&mut tcp).await;
        tcp.write_all(response.as_bytes()).await.unwrap();
        tokio::time::sleep(Duration::from_secs(30)).await;
    });
    address
}

async fn read_head(tcp: &mut TcpStream) -> String {
    let mut head = Vec::new();
    while !head.ends_with(b"\r\n\r\n") {
        head.push(tcp.read_u8().await.unwrap());
    }
    String::from_utf8(head).unwrap()
}

async fn open(target: &Target) -> WebSocket {
    connect(target, &settings(), CancellationToken::new())
        .await
        .unwrap()
        .0
}

async fn refusal(target: &Target, settings: &NetworkSettings) -> ConnectError {
    match connect(target, settings, CancellationToken::new()).await {
        Ok(_) => panic!("connected"),
        Err(error) => error,
    }
}

async fn event(socket: &mut WebSocket) -> Event {
    socket.next().await.unwrap().event
}

#[tokio::test]
async fn sends_and_receives_text_and_binary() {
    let address = server(Some("chat.v2"), echo).await;
    let mut target = target(address);
    target.subprotocols = vec!["chat.v1".into(), "chat.v2".into()];
    let (mut socket, shown) = connect(&target, &settings(), CancellationToken::new())
        .await
        .unwrap();

    assert_eq!(shown.status, 101);
    assert_eq!(shown.subprotocol.as_deref(), Some("chat.v2"));
    socket.send_text("héllo".into()).await.unwrap();
    assert_eq!(event(&mut socket).await, Event::Text("héllo".into()));
    socket.send_binary(vec![0, 255, 7]).await.unwrap();
    assert_eq!(event(&mut socket).await, Event::Binary(vec![0, 255, 7]));
}

#[tokio::test]
async fn times_a_ping_and_its_pong() {
    let mut socket = open(&target(server(None, echo).await)).await;

    let sent = socket.ping(vec![1, 2]).await.unwrap();
    let pong = socket.next().await.unwrap();

    assert_eq!(pong.event, Event::Pong(vec![1, 2]));
    assert!(pong.at >= sent);
}

#[tokio::test]
async fn shows_the_servers_ping_and_answers_it() {
    let (answered, answer) = tokio::sync::oneshot::channel();
    let address = server(None, |mut socket| async move {
        socket.send(Message::Ping(vec![9].into())).await.unwrap();
        let reply = socket.next().await.unwrap().unwrap();
        answered.send(reply).unwrap();
        socket.send(Message::text("done")).await.unwrap();
        echo(socket).await;
    })
    .await;
    let mut socket = open(&target(address)).await;

    assert_eq!(event(&mut socket).await, Event::Ping(vec![9]));
    assert_eq!(event(&mut socket).await, Event::Text("done".into()));
    assert_eq!(answer.await.unwrap(), Message::Pong(vec![9].into()));
}

#[tokio::test]
async fn closes_with_the_given_code_and_reports_the_answer() {
    let (heard, frame) = tokio::sync::oneshot::channel();
    let address = server(None, |mut socket| async move {
        let message = socket.next().await.unwrap().unwrap();
        heard.send(message).unwrap();
        while socket.next().await.is_some() {}
    })
    .await;
    let mut socket = open(&target(address)).await;

    socket.close(Some(4001), "Session ended").await.unwrap();

    assert_eq!(
        event(&mut socket).await,
        Event::Closed {
            code: Some(4001),
            reason: "Session ended".into()
        }
    );
    assert_eq!(socket.next().await, None);
    assert_eq!(
        frame.await.unwrap(),
        Message::Close(Some(CloseFrame {
            code: 4001.into(),
            reason: "Session ended".into()
        }))
    );
}

#[tokio::test]
async fn reports_the_servers_close_and_answers_it() {
    let (heard, answer) = tokio::sync::oneshot::channel();
    let address = server(None, |mut socket| async move {
        socket.close(None).await.unwrap();
        heard.send(socket.next().await.unwrap().unwrap()).unwrap();
    })
    .await;
    let mut socket = open(&target(address)).await;

    assert_eq!(
        event(&mut socket).await,
        Event::Closed {
            code: None,
            reason: String::new()
        }
    );
    assert!(answer.await.unwrap().is_close());
    assert!(socket.send_text("late".into()).await.is_err());
}

#[tokio::test]
async fn tells_a_loss_from_a_close() {
    let address = server(None, |socket| async move { drop(socket) }).await;
    let mut socket = open(&target(address)).await;

    assert_eq!(event(&mut socket).await, Event::Lost);
    assert_eq!(socket.next().await, None);
}

#[tokio::test]
async fn dropping_it_sends_no_close_frame() {
    let (heard, last) = tokio::sync::oneshot::channel();
    let address = server(None, |mut socket| async move {
        let closed_properly = matches!(socket.next().await, Some(Ok(Message::Close(_))));
        heard.send(closed_properly).unwrap();
    })
    .await;

    drop(open(&target(address)).await);

    assert!(!last.await.unwrap());
}

#[tokio::test]
async fn refuses_messages_over_the_limit() {
    let address = server(None, |mut socket| async move {
        socket.send(Message::text("x".repeat(2000))).await.unwrap();
        echo(socket).await;
    })
    .await;
    let mut socket = open(&target(address)).await;

    assert!(matches!(
        socket.send_text("x".repeat(2000)).await,
        Err(Failure::ResourceLimit(_))
    ));
    assert_eq!(event(&mut socket).await, Event::TooLarge);
}

#[tokio::test]
async fn refuses_codes_reasons_and_pings_that_may_not_be_sent() {
    let mut socket = open(&target(server(None, echo).await)).await;

    assert!(socket.close(Some(1006), "").await.is_err());
    assert!(socket.close(Some(1000), &"x".repeat(124)).await.is_err());
    assert!(socket.ping(vec![0; 126]).await.is_err());
}

#[tokio::test]
async fn a_refused_handshake_keeps_status_headers_and_body() {
    let address =
        raw_server("HTTP/1.1 403 Forbidden\r\nx-why: no\r\ncontent-length: 4\r\n\r\nstop").await;

    let ConnectError::Refused(reply) = refusal(&target(address), &settings()).await else {
        panic!("not refused");
    };

    assert_eq!(reply.status, 403);
    assert!(reply.headers.contains(&("x-why".into(), vec!["no".into()])));
    assert_eq!(reply.body, b"stop");
}

#[tokio::test]
async fn does_not_follow_a_redirect() {
    let address = raw_server(
        "HTTP/1.1 302 Found\r\nlocation: http://127.0.0.1:1/\r\ncontent-length: 0\r\n\r\n",
    )
    .await;

    let error = refusal(&target(address), &settings()).await;

    assert!(matches!(error, ConnectError::Refused(reply) if reply.status == 302));
}

#[tokio::test]
async fn rejects_a_switch_with_a_wrong_key_or_an_unasked_subprotocol() {
    let wrong_key = raw_server(
        "HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: nope\r\n\r\n",
    )
    .await;
    assert!(matches!(
        refusal(&target(wrong_key), &settings()).await,
        ConnectError::NotWebSocket(_)
    ));

    let unasked = server(Some("other"), echo).await;
    assert!(matches!(
        refusal(&target(unasked), &settings()).await,
        ConnectError::NotWebSocket(_)
    ));
}

#[tokio::test]
async fn says_why_nothing_answered() {
    let (listener, address) = listen().await;
    drop(listener);
    assert_eq!(
        refusal(&target(address), &settings()).await,
        ConnectError::Network(NetworkProblem::NoConnection)
    );

    let (_held, silent) = listen().await;
    let quick = NetworkSettings {
        timeout: Duration::from_millis(200),
        ..settings()
    };
    assert_eq!(
        refusal(&target(silent), &quick).await,
        ConnectError::Network(NetworkProblem::TimedOut)
    );
}

#[tokio::test]
async fn sends_nothing_for_an_address_or_proxy_that_cannot_be_used() {
    let mut wrong = target("127.0.0.1:1".parse().unwrap());
    wrong.url = Url::parse("ftp://127.0.0.1/").unwrap();
    assert!(matches!(
        refusal(&wrong, &settings()).await,
        ConnectError::Invalid(_)
    ));

    let proxied = NetworkSettings {
        proxy_url: Some("socks5://127.0.0.1:1".into()),
        ..settings()
    };
    let address = server(None, echo).await;
    assert!(matches!(
        refusal(&target(address), &proxied).await,
        ConnectError::Invalid(_)
    ));
}

#[tokio::test]
async fn the_token_stops_the_handshake_and_the_reading() {
    let (_held, silent) = listen().await;
    let cancel = CancellationToken::new();
    cancel.cancel();
    assert!(matches!(
        connect(&target(silent), &settings(), cancel).await,
        Err(ConnectError::Cancelled)
    ));

    let cancel = CancellationToken::new();
    let address = server(None, echo).await;
    let (mut socket, _) = connect(&target(address), &settings(), cancel.clone())
        .await
        .unwrap();
    cancel.cancel();
    assert_eq!(socket.next().await, None);
    assert!(socket.send_text("late".into()).await.is_err());
}

/// A proxy that opens one tunnel and reports the head of the CONNECT request.
async fn proxy(allow: bool) -> (SocketAddr, tokio::sync::oneshot::Receiver<String>) {
    let (listener, address) = listen().await;
    let (heard, head) = tokio::sync::oneshot::channel();
    tokio::spawn(async move {
        let (mut client, _) = listener.accept().await.unwrap();
        let request = read_head(&mut client).await;
        let destination = request.split_whitespace().nth(1).unwrap().to_owned();
        heard.send(request).unwrap();
        if !allow {
            client
                .write_all(
                    b"HTTP/1.1 407 Proxy Authentication Required\r\ncontent-length: 0\r\n\r\n",
                )
                .await
                .unwrap();
            return;
        }
        let mut server = TcpStream::connect(destination).await.unwrap();
        client
            .write_all(b"HTTP/1.1 200 Connection established\r\n\r\n")
            .await
            .unwrap();
        let _ = tokio::io::copy_bidirectional(&mut client, &mut server).await;
    });
    (address, head)
}

#[tokio::test]
async fn goes_through_a_proxy_in_a_tunnel() {
    let address = server(None, echo).await;
    let (through, head) = proxy(true).await;
    let proxied = NetworkSettings {
        proxy_url: Some(format!("http://me:pw@{through}")),
        ..settings()
    };

    let (mut socket, _) = connect(&target(address), &proxied, CancellationToken::new())
        .await
        .unwrap();
    socket.send_text("via proxy".into()).await.unwrap();

    assert_eq!(event(&mut socket).await, Event::Text("via proxy".into()));
    let head = head.await.unwrap().to_ascii_lowercase();
    assert!(head.starts_with(&format!("connect {address} http/1.1")));
    assert!(head.contains("proxy-authorization: basic bwu6chc="));
}

#[tokio::test]
async fn never_goes_past_a_proxy_that_refuses() {
    let address = server(None, echo).await;
    let (through, _head) = proxy(false).await;
    let proxied = NetworkSettings {
        proxy_url: Some(format!("http://{through}")),
        ..settings()
    };

    let error = refusal(&target(address), &proxied).await;

    assert!(matches!(error, ConnectError::ProxyRefused(reply) if reply.status == 407));
}
