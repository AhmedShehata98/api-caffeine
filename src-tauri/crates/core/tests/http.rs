//! The HTTP client against a small server on a local port. The scenarios mirror the
//! Dio comparison in `migration/SPIKES.md` §1 (`migration/spikes/http/scenarios.json`).

use std::sync::{Arc, Mutex};
use std::time::Duration;

use api_caffeine_core::failure::Failure;
use api_caffeine_core::graphql::GraphqlOutcome;
use api_caffeine_core::http::{HttpResponse, NetworkSettings, send};
use api_caffeine_core::request::{
    BodyType, HttpMethod, HttpRequestDraft, PreparedRequest, RequestBody,
};
use api_caffeine_core::send::send_draft;
use flate2::{Compression, write::GzEncoder};
use std::io::Write;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio_util::sync::CancellationToken;
use url::Url;

/// What the server saw: the request head as text, and the body bytes.
#[derive(Default, Clone)]
struct Seen {
    heads: Arc<Mutex<Vec<String>>>,
    bodies: Arc<Mutex<Vec<Vec<u8>>>>,
}

fn gzip(bytes: &[u8]) -> Vec<u8> {
    let mut e = GzEncoder::new(Vec::new(), Compression::default());
    e.write_all(bytes).unwrap();
    e.finish().unwrap()
}

async fn serve() -> (String, Seen) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let seen = Seen::default();
    let shared = seen.clone();
    tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                return;
            };
            let seen = shared.clone();
            tokio::spawn(async move {
                let mut buf = Vec::new();
                let mut chunk = [0u8; 4096];
                let head_end = loop {
                    let n = socket.read(&mut chunk).await.unwrap_or(0);
                    if n == 0 {
                        return;
                    }
                    buf.extend_from_slice(&chunk[..n]);
                    if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                        break i + 4;
                    }
                };
                let head = String::from_utf8_lossy(&buf[..head_end]).into_owned();
                let length = head
                    .lines()
                    .find_map(|l| {
                        l.to_lowercase()
                            .strip_prefix("content-length:")
                            .map(|v| v.trim().parse::<usize>().unwrap_or(0))
                    })
                    .unwrap_or(0);
                while buf.len() < head_end + length {
                    let n = socket.read(&mut chunk).await.unwrap_or(0);
                    if n == 0 {
                        break;
                    }
                    buf.extend_from_slice(&chunk[..n]);
                }
                let body = buf[head_end..].to_vec();
                let path = head.split_whitespace().nth(1).unwrap_or("/").to_owned();
                seen.heads.lock().unwrap().push(head);
                seen.bodies.lock().unwrap().push(body);

                let (status, headers, payload): (&str, Vec<(String, String)>, Vec<u8>) =
                    if let Some(code) = path.strip_prefix("/redirect/") {
                        let (code, to) = code.split_once("?to=").unwrap_or((code, "/ok"));
                        let text = match code {
                            "301" => "301 Moved Permanently",
                            "302" => "302 Found",
                            "303" => "303 See Other",
                            "307" => "307 Temporary Redirect",
                            _ => "308 Permanent Redirect",
                        };
                        (text, vec![("location".into(), to.to_owned())], Vec::new())
                    } else if path == "/no-location" {
                        ("302 Found", Vec::new(), Vec::new())
                    } else if let Some(n) = path.strip_prefix("/loop/") {
                        let n: u32 = n.parse().unwrap();
                        let to = if n <= 1 {
                            "/ok".to_owned()
                        } else {
                            format!("/loop/{}", n - 1)
                        };
                        ("302 Found", vec![("location".into(), to)], Vec::new())
                    } else if path == "/gzip" {
                        (
                            "200 OK",
                            vec![("content-encoding".into(), "gzip".into())],
                            gzip(b"{\"zipped\":true}"),
                        )
                    } else if path == "/graphql" {
                        (
                            "200 OK",
                            vec![("content-type".into(), "application/json".into())],
                            br#"{"data":{"pet":null},"errors":[{"message":"gone","path":["pet"]}]}"#
                                .to_vec(),
                        )
                    } else if path == "/big" {
                        ("200 OK", Vec::new(), vec![b'x'; 5000])
                    } else if path == "/slow" {
                        tokio::time::sleep(Duration::from_secs(3)).await;
                        ("200 OK", Vec::new(), b"late".to_vec())
                    } else if path == "/binary" {
                        ("200 OK", Vec::new(), vec![0xff, 0xfe, b'a'])
                    } else if path == "/dup" {
                        (
                            "200 OK",
                            vec![
                                ("set-cookie".into(), "a=1".into()),
                                ("Set-Cookie".into(), "b=2".into()),
                            ],
                            b"ok".to_vec(),
                        )
                    } else {
                        ("200 OK", Vec::new(), b"ok".to_vec())
                    };
                let mut out = format!(
                    "HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n",
                    payload.len()
                );
                for (k, v) in headers {
                    out.push_str(&format!("{k}: {v}\r\n"));
                }
                out.push_str("\r\n");
                let _ = socket.write_all(out.as_bytes()).await;
                let _ = socket.write_all(&payload).await;
                let _ = socket.shutdown().await;
            });
        }
    });
    (base, seen)
}

fn settings() -> NetworkSettings {
    NetworkSettings {
        timeout: Duration::from_secs(5),
        follow_redirects: true,
        proxy_url: None,
    }
}

fn request(method: HttpMethod, url: &str) -> PreparedRequest {
    PreparedRequest {
        method,
        url: Url::parse(url).unwrap(),
        headers: Vec::new(),
        body: None,
        multipart: None,
    }
}

async fn go(r: &PreparedRequest) -> Result<HttpResponse, Failure> {
    send(r, &settings(), &CancellationToken::new(), None).await
}

fn last_head(seen: &Seen) -> String {
    seen.heads
        .lock()
        .unwrap()
        .last()
        .cloned()
        .unwrap_or_default()
        .to_lowercase()
}

#[tokio::test]
async fn get_returns_status_headers_and_body() {
    let (base, _) = serve().await;
    let res = go(&request(HttpMethod::Get, &format!("{base}/dup")))
        .await
        .unwrap();
    assert_eq!(res.status, 200);
    assert_eq!(res.reason.as_deref(), Some("OK"));
    assert_eq!(res.body, b"ok");
    let cookies = res.headers.iter().find(|(k, _)| k == "set-cookie").unwrap();
    assert_eq!(cookies.1, ["a=1", "b=2"]);
}

#[tokio::test]
async fn sends_no_user_agent_and_no_gzip_decoding_flag_changes() {
    let (base, seen) = serve().await;
    go(&request(HttpMethod::Get, &format!("{base}/")))
        .await
        .unwrap();
    let head = last_head(&seen);
    assert!(!head.contains("user-agent"), "{head}");
    assert!(head.contains("accept-encoding: gzip"), "{head}");
    assert!(!head.contains("referer"));
}

#[tokio::test]
async fn empty_bodies_get_content_length_zero_by_method() {
    let (base, seen) = serve().await;
    for (method, expected) in [
        (HttpMethod::Post, true),
        (HttpMethod::Put, true),
        (HttpMethod::Patch, true),
        (HttpMethod::Options, true),
        (HttpMethod::Get, false),
        (HttpMethod::Delete, false),
        (HttpMethod::Head, false),
    ] {
        go(&request(method, &format!("{base}/"))).await.unwrap();
        assert_eq!(
            last_head(&seen).contains("content-length: 0"),
            expected,
            "{method:?}"
        );
    }
}

#[tokio::test]
async fn string_body_defaults_to_json_unless_a_type_is_set() {
    let (base, seen) = serve().await;
    let mut r = request(HttpMethod::Post, &format!("{base}/"));
    r.body = Some("hello".into());
    go(&r).await.unwrap();
    assert!(last_head(&seen).contains("content-type: application/json"));
    r.headers = vec![("Content-Type".into(), "text/plain".into())];
    go(&r).await.unwrap();
    let head = last_head(&seen);
    assert!(
        head.contains("content-type: text/plain") && !head.contains("application/json"),
        "{head}"
    );
    assert_eq!(seen.bodies.lock().unwrap().last().unwrap(), b"hello");
}

#[tokio::test]
async fn later_header_with_the_same_name_wins() {
    let (base, seen) = serve().await;
    let mut r = request(HttpMethod::Get, &format!("{base}/"));
    r.headers = vec![("X-A".into(), "1".into()), ("x-a".into(), "2".into())];
    go(&r).await.unwrap();
    let head = last_head(&seen);
    assert!(
        head.contains("x-a: 2") && !head.contains("x-a: 1"),
        "{head}"
    );
}

#[tokio::test]
async fn multipart_sends_fields_with_a_boundary() {
    let (base, seen) = serve().await;
    let mut r = request(HttpMethod::Post, &format!("{base}/"));
    r.multipart = Some(vec![("a".into(), "1".into()), ("b".into(), "two".into())]);
    go(&r).await.unwrap();
    assert!(last_head(&seen).contains("content-type: multipart/form-data; boundary="));
    let body = String::from_utf8(seen.bodies.lock().unwrap().last().unwrap().clone()).unwrap();
    assert!(
        body.contains("name=\"a\"") && body.contains("two"),
        "{body}"
    );
}

#[tokio::test]
async fn gzip_is_decoded_and_the_header_is_kept() {
    let (base, _) = serve().await;
    let res = go(&request(HttpMethod::Get, &format!("{base}/gzip")))
        .await
        .unwrap();
    assert_eq!(res.body, b"{\"zipped\":true}");
    assert!(
        res.headers
            .iter()
            .any(|(k, v)| k == "content-encoding" && v == &["gzip"])
    );
}

#[tokio::test]
async fn get_and_head_follow_every_redirect_status() {
    let (base, _) = serve().await;
    for code in ["301", "302", "303", "307", "308"] {
        for method in [HttpMethod::Get, HttpMethod::Head] {
            let res = go(&request(method, &format!("{base}/redirect/{code}")))
                .await
                .unwrap();
            assert_eq!(res.status, 200, "{method:?} {code}");
        }
    }
}

#[tokio::test]
async fn post_becomes_get_on_303_and_shows_301_and_302() {
    let (base, seen) = serve().await;
    let mut r = request(HttpMethod::Post, &format!("{base}/redirect/303"));
    r.body = Some("data".into());
    assert_eq!(go(&r).await.unwrap().status, 200);
    let heads = seen.heads.lock().unwrap().clone();
    assert!(heads.last().unwrap().starts_with("GET /ok"), "{heads:?}");
    for code in ["301", "302"] {
        let mut r = request(HttpMethod::Post, &format!("{base}/redirect/{code}"));
        r.body = Some("data".into());
        assert_eq!(
            go(&r).await.unwrap().status,
            code.parse::<u16>().unwrap(),
            "POST {code}"
        );
    }
}

#[tokio::test]
async fn put_patch_delete_return_the_redirect() {
    let (base, _) = serve().await;
    for method in [
        HttpMethod::Put,
        HttpMethod::Patch,
        HttpMethod::Delete,
        HttpMethod::Options,
    ] {
        let res = go(&request(method, &format!("{base}/redirect/302")))
            .await
            .unwrap();
        assert_eq!(res.status, 302, "{method:?}");
    }
}

/// Not as in Dart, which showed the 307 or 308 (BUGS.md B4).
#[tokio::test]
async fn a_307_or_308_repeats_the_method_and_body() {
    let (base, seen) = serve().await;
    for (method, name) in [
        (HttpMethod::Post, "POST"),
        (HttpMethod::Put, "PUT"),
        (HttpMethod::Patch, "PATCH"),
        (HttpMethod::Delete, "DELETE"),
    ] {
        for code in ["307", "308"] {
            let mut r = request(method, &format!("{base}/redirect/{code}"));
            r.body = Some("{\"a\":1}".into());
            assert_eq!(go(&r).await.unwrap().status, 200, "{name} {code}");
            let head = seen.heads.lock().unwrap().last().unwrap().clone();
            assert!(head.starts_with(&format!("{name} /ok")), "{head}");
            assert_eq!(seen.bodies.lock().unwrap().last().unwrap(), b"{\"a\":1}");
        }
    }
    let mut form = request(HttpMethod::Post, &format!("{base}/redirect/307"));
    form.multipart = Some(vec![("field".into(), "value-1".into())]);
    assert_eq!(go(&form).await.unwrap().status, 200);
    let body = seen.bodies.lock().unwrap().last().unwrap().clone();
    assert!(String::from_utf8_lossy(&body).contains("value-1"));

    let options = request(HttpMethod::Options, &format!("{base}/redirect/307"));
    assert_eq!(go(&options).await.unwrap().status, 307);
}

#[tokio::test]
async fn a_repeated_post_drops_the_login_on_another_host() {
    let (base, seen) = serve().await;
    let other = base.replace("127.0.0.1", "localhost");
    let mut r = request(
        HttpMethod::Post,
        &format!("{base}/redirect/307?to={other}/ok"),
    );
    r.body = Some("data".into());
    r.headers = vec![("Authorization".into(), "Bearer t".into())];
    assert_eq!(go(&r).await.unwrap().status, 200);
    assert!(!last_head(&seen).contains("authorization"));
}

#[tokio::test]
async fn follow_off_returns_the_redirect() {
    let (base, _) = serve().await;
    let mut s = settings();
    s.follow_redirects = false;
    for (method, code) in [(HttpMethod::Get, 302), (HttpMethod::Post, 307)] {
        let res = send(
            &request(method, &format!("{base}/redirect/{code}")),
            &s,
            &CancellationToken::new(),
            None,
        )
        .await
        .unwrap();
        assert_eq!(res.status, code);
    }
}

#[tokio::test]
async fn five_redirects_pass_and_the_sixth_fails() {
    let (base, _) = serve().await;
    assert_eq!(
        go(&request(HttpMethod::Get, &format!("{base}/loop/5")))
            .await
            .unwrap()
            .status,
        200
    );
    let err = go(&request(HttpMethod::Get, &format!("{base}/loop/6")))
        .await
        .unwrap_err();
    assert_eq!(err, Failure::Unexpected("Something went wrong.".into()));
}

#[tokio::test]
async fn redirect_without_location_is_shown() {
    // Not as in Dart, where this was an error (BUGS.md B4).
    let (base, _) = serve().await;
    let res = go(&request(HttpMethod::Get, &format!("{base}/no-location")))
        .await
        .unwrap();
    assert_eq!(res.status, 302);
}

#[tokio::test]
async fn other_host_drops_authorization_and_cookie_only() {
    let (base, seen) = serve().await;
    let other = base.replace("127.0.0.1", "localhost");
    let mut r = request(
        HttpMethod::Get,
        &format!("{base}/redirect/302?to={other}/ok"),
    );
    r.headers = vec![
        ("Authorization".into(), "Bearer t".into()),
        ("Cookie".into(), "a=1".into()),
        ("X-Keep".into(), "yes".into()),
    ];
    assert_eq!(go(&r).await.unwrap().status, 200);
    let head = last_head(&seen);
    assert!(
        !head.contains("authorization") && !head.contains("cookie:"),
        "{head}"
    );
    assert!(head.contains("x-keep: yes"));
}

#[tokio::test]
async fn same_host_keeps_every_header() {
    let (base, seen) = serve().await;
    let mut r = request(HttpMethod::Get, &format!("{base}/redirect/302"));
    r.headers = vec![("Authorization".into(), "Bearer t".into())];
    go(&r).await.unwrap();
    assert!(last_head(&seen).contains("authorization: bearer t"));
}

#[tokio::test]
async fn timeout_is_reported() {
    let (base, _) = serve().await;
    let mut s = settings();
    s.timeout = Duration::from_millis(300);
    let err = send(
        &request(HttpMethod::Get, &format!("{base}/slow")),
        &s,
        &CancellationToken::new(),
        None,
    )
    .await
    .unwrap_err();
    assert_eq!(err, Failure::Network("The request timed out.".into()));
}

#[tokio::test]
async fn cancel_stops_a_request_in_flight() {
    let (base, _) = serve().await;
    let token = CancellationToken::new();
    let stop = token.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(150)).await;
        stop.cancel();
    });
    let started = std::time::Instant::now();
    let err = send(
        &request(HttpMethod::Get, &format!("{base}/slow")),
        &settings(),
        &token,
        None,
    )
    .await
    .unwrap_err();
    assert_eq!(err, Failure::Network("Request cancelled.".into()));
    assert!(started.elapsed() < Duration::from_secs(2));
}

#[tokio::test]
async fn already_cancelled_never_connects() {
    let (base, seen) = serve().await;
    let token = CancellationToken::new();
    token.cancel();
    let err = send(
        &request(HttpMethod::Get, &format!("{base}/")),
        &settings(),
        &token,
        None,
    )
    .await
    .unwrap_err();
    assert_eq!(err, Failure::Network("Request cancelled.".into()));
    assert!(seen.heads.lock().unwrap().is_empty());
}

#[tokio::test]
async fn size_limit_applies_and_must_be_positive() {
    let (base, _) = serve().await;
    let r = request(HttpMethod::Get, &format!("{base}/big"));
    let err = send(&r, &settings(), &CancellationToken::new(), Some(1000))
        .await
        .unwrap_err();
    assert_eq!(
        err,
        Failure::ResourceLimit("Response exceeds the configured size limit.".into())
    );
    assert!(
        send(&r, &settings(), &CancellationToken::new(), Some(5000))
            .await
            .is_ok()
    );
    let err = send(&r, &settings(), &CancellationToken::new(), Some(0))
        .await
        .unwrap_err();
    assert_eq!(
        err,
        Failure::Validation("Response limit must be positive.".into())
    );
}

#[tokio::test]
async fn refused_connection_and_unknown_host_have_their_own_messages() {
    let free = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = free.local_addr().unwrap().port();
    drop(free);
    let err = go(&request(
        HttpMethod::Get,
        &format!("http://127.0.0.1:{port}/"),
    ))
    .await
    .unwrap_err();
    assert_eq!(
        err,
        Failure::Network("Could not connect to the server.".into())
    );
    let err = go(&request(HttpMethod::Get, "http://no-such-host.invalid/"))
        .await
        .unwrap_err();
    assert_eq!(
        err,
        Failure::Network("Could not resolve the host. Check the URL and your connection.".into())
    );
}

#[tokio::test]
async fn a_proxy_url_sends_the_request_through_the_proxy() {
    // The test server stands in for the proxy: it sees the full target URL in the request line.
    let (proxy, seen) = serve().await;
    let settings = NetworkSettings {
        proxy_url: Some(proxy),
        ..settings()
    };
    let r = request(HttpMethod::Get, "http://target.invalid:9/dup");
    let res = send(&r, &settings, &CancellationToken::new(), None)
        .await
        .unwrap();
    assert_eq!(res.status, 200);
    assert!(
        last_head(&seen).starts_with("get http://target.invalid:9/dup http/1.1"),
        "{}",
        last_head(&seen)
    );
}

#[tokio::test]
async fn without_a_proxy_the_request_goes_straight_to_the_server() {
    let (base, seen) = serve().await;
    go(&request(HttpMethod::Get, &format!("{base}/dup")))
        .await
        .unwrap();
    assert!(last_head(&seen).starts_with("get /dup http/1.1"));
}

async fn through(proxy: String, target: &str) -> Result<HttpResponse, Failure> {
    let settings = NetworkSettings {
        proxy_url: Some(proxy),
        ..settings()
    };
    let r = request(HttpMethod::Get, target);
    send(&r, &settings, &CancellationToken::new(), None).await
}

#[tokio::test]
async fn a_login_in_the_proxy_url_reaches_the_proxy() {
    let (proxy, seen) = serve().await;
    let proxy = proxy.replace("http://", "http://rex:p%40ss@");
    through(proxy, "http://target.invalid/dup").await.unwrap();
    // "rex:p@ss", decoded from the URL. `last_head` is lower case.
    let expected = "proxy-authorization: basic cmV4OnBAc3M=".to_lowercase();
    assert!(last_head(&seen).contains(&expected), "{}", last_head(&seen));
}

#[tokio::test]
async fn an_https_proxy_is_spoken_to_over_tls() {
    use tokio::io::AsyncReadExt;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let first = tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        socket.read_u8().await.unwrap()
    });
    let proxy = format!("https://127.0.0.1:{port}");
    assert!(through(proxy, "http://target.invalid/").await.is_err());
    // 22 starts a TLS handshake; plain HTTP would start with the "G" of GET.
    assert_eq!(first.await.unwrap(), 22);
}

#[tokio::test]
async fn a_stored_proxy_that_is_not_valid_stops_the_request() {
    let (base, seen) = serve().await;
    for proxy in ["http://host with space", "http://host:99999", "host:8080"] {
        assert_eq!(
            through(proxy.into(), &format!("{base}/ok")).await,
            Err(Failure::Validation(
                "Enter the proxy as http://host:port.".into()
            )),
            "{proxy}"
        );
    }
    assert!(
        seen.heads.lock().unwrap().is_empty(),
        "it went around the proxy"
    );
}

#[tokio::test]
async fn a_graphql_request_is_posted_and_its_reply_is_read() {
    let (base, seen) = serve().await;
    let draft = HttpRequestDraft {
        url: format!("{base}/graphql"),
        body: RequestBody {
            kind: BodyType::Graphql,
            text: "{ pet { name } }".into(),
            ..RequestBody::default()
        },
        ..HttpRequestDraft::default()
    };
    let result = send_draft(
        &draft,
        &Default::default(),
        &Default::default(),
        &settings(),
        &CancellationToken::new(),
        &|| {},
    )
    .await
    .unwrap();
    let reply = result.graphql.expect("a GraphQL reply");
    assert_eq!(reply.outcome, GraphqlOutcome::Partial);
    assert_eq!(
        (reply.error_count, reply.errors[0].message.as_str()),
        (1, "gone")
    );
    let head = last_head(&seen);
    assert!(head.starts_with("post /graphql "), "{head}");
    assert!(
        head.contains("accept: application/graphql-response+json"),
        "{head}"
    );
    assert_eq!(
        seen.bodies.lock().unwrap().last().unwrap().as_slice(),
        br#"{"query":"{ pet { name } }"}"#
    );
}

#[tokio::test]
async fn an_event_stream_is_announced_and_still_returned_whole() {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move {
        for content_type in ["text/event-stream; charset=utf-8", "text/plain"] {
            let (mut socket, _) = listener.accept().await.unwrap();
            let _ = socket.read(&mut [0u8; 4096]).await.unwrap();
            let reply = format!(
                "HTTP/1.1 200 OK\r\ncontent-type: {content_type}\r\nconnection: close\r\n\r\ndata: 1\n\n"
            );
            socket.write_all(reply.as_bytes()).await.unwrap();
        }
    });
    let request = api_caffeine_core::request::PreparedRequest {
        method: api_caffeine_core::request::HttpMethod::Get,
        url: format!("http://{address}/").parse().unwrap(),
        headers: Vec::new(),
        body: None,
        multipart: None,
    };
    let settings = api_caffeine_core::http::NetworkSettings {
        timeout: std::time::Duration::from_secs(5),
        follow_redirects: true,
        proxy_url: None,
    };
    let announced = AtomicUsize::new(0);
    for expected in [1, 1] {
        let response = api_caffeine_core::http::send_watching(
            &request,
            &settings,
            &Default::default(),
            None,
            &|| {
                announced.fetch_add(1, Ordering::SeqCst);
            },
        )
        .await
        .unwrap();
        assert_eq!(response.body, b"data: 1\n\n");
        assert_eq!(announced.load(Ordering::SeqCst), expected);
    }
}
