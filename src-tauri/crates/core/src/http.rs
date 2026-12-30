//! Sends a prepared request and reads the response.
//! Port of `HttpRequestRepositoryImpl` and `dio_provider.dart`, matching what Dio over
//! `dart:io` does on the wire (spike results: `migration/SPIKES.md` §1, decision D14).
//!
//! reqwest differs from dart:io in redirects, gzip and empty bodies, so those three are
//! done here by hand and reqwest's own redirect and decompression are off.

use std::io::Read;
use std::time::{Duration, Instant};

use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use reqwest::redirect::Policy;
use reqwest::{Client, Method, Proxy, Response};
use tokio_util::sync::CancellationToken;
use url::Url;

use crate::failure::Failure;
use crate::request::{HttpMethod, PreparedRequest, percent_decode};
use crate::settings::{invalid_proxy, is_proxy_url};

/// Dio's default `maxRedirects`. The 6th redirect is an error.
const MAX_REDIRECTS: usize = 5;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NetworkSettings {
    /// Connect timeout, and the longest gap with no data while reading.
    pub timeout: Duration,
    pub follow_redirects: bool,
    pub proxy_url: Option<String>,
}

/// A response with its body still as bytes. Decoding is the caller's call.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HttpResponse {
    pub status: u16,
    pub reason: Option<String>,
    /// Lower-case names, one entry per name, in the order first seen.
    pub headers: Vec<(String, Vec<String>)>,
    pub body: Vec<u8>,
    pub duration: Duration,
}

pub fn cancelled() -> Failure {
    Failure::Network("Request cancelled.".into())
}

fn unexpected() -> Failure {
    Failure::Unexpected("Something went wrong.".into())
}

/// Sends everything through `url`, with its scheme and its login. Without a port the
/// scheme's own one is used (Dart ignored the scheme and login and took 8080, BUGS.md B5).
pub(crate) fn proxy_through(url: &Url) -> Option<Proxy> {
    let proxy = Proxy::all(url.as_str()).ok()?;
    if url.username().is_empty() && url.password().is_none() {
        return Some(proxy);
    }
    Some(proxy.basic_auth(
        &percent_decode(url.username())?,
        &percent_decode(url.password().unwrap_or_default())?,
    ))
}

/// `read_timeout` is the longest gap with no data while reading. `None` for a stream,
/// which may be silent for as long as it likes.
pub fn build_client(
    settings: &NetworkSettings,
    read_timeout: Option<Duration>,
) -> Result<Client, Failure> {
    let mut builder = Client::builder()
        .connect_timeout(settings.timeout)
        .redirect(Policy::none())
        .referer(false)
        .http1_only();
    if let Some(gap) = read_timeout {
        builder = builder.read_timeout(gap);
    }
    let proxy = settings.proxy_url.as_deref().map(str::trim);
    if let Some(proxy) = proxy.filter(|p| !p.is_empty()) {
        // An older version may have stored an address that is refused today. Going direct
        // instead would send the request past the proxy unnoticed.
        let through = Url::parse(proxy)
            .ok()
            .filter(|_| is_proxy_url(proxy))
            .and_then(|url| proxy_through(&url))
            .ok_or_else(invalid_proxy)?;
        builder = builder.proxy(through);
    }
    builder.build().map_err(|_| unexpected())
}

fn has(headers: &[(String, String)], name: &str) -> bool {
    headers.iter().any(|(k, _)| k.eq_ignore_ascii_case(name))
}

/// Why a request got no usable reply.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NetworkProblem {
    TimedOut,
    Certificate,
    HostNotFound,
    NoConnection,
    Other,
}

impl NetworkProblem {
    /// The sentences of `dio_failure_mapper.dart`.
    pub fn failure(self) -> Failure {
        let message = match self {
            NetworkProblem::TimedOut => "The request timed out.",
            NetworkProblem::Certificate => "The server certificate is not valid.",
            NetworkProblem::HostNotFound => {
                "Could not resolve the host. Check the URL and your connection."
            }
            NetworkProblem::NoConnection => "Could not connect to the server.",
            NetworkProblem::Other => return unexpected(),
        };
        Failure::Network(message.into())
    }
}

pub fn classify(error: &reqwest::Error) -> NetworkProblem {
    if error.is_timeout() {
        return NetworkProblem::TimedOut;
    }
    let chain = {
        // Not the error's own text: it carries the URL, and a host named "localhost"
        // would look like a lookup failure.
        let mut text = String::new();
        let mut source = std::error::Error::source(error);
        while let Some(inner) = source {
            text.push_str(" | ");
            text.push_str(&inner.to_string());
            source = inner.source();
        }
        text.to_lowercase()
    };
    if chain.contains("certificate")
        || chain.contains("unknownissuer")
        || chain.contains("invalid peer")
    {
        return NetworkProblem::Certificate;
    }
    if error.is_connect() {
        let dns = chain.contains("dns error")
            || chain.contains("failed to lookup")
            || chain.contains("name or service")
            || chain.contains("nodename")
            || chain.contains("no such host")
            || chain.contains("no address associated");
        return if dns {
            NetworkProblem::HostNotFound
        } else {
            NetworkProblem::NoConnection
        };
    }
    if error.is_request() && chain.contains("connect") {
        return NetworkProblem::NoConnection;
    }
    NetworkProblem::Other
}

fn gunzip(bytes: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    match flate2::read::GzDecoder::new(bytes).read_to_end(&mut out) {
        Ok(_) => out,
        Err(_) => bytes.to_vec(),
    }
}

fn is_gzip(headers: &[(String, Vec<String>)]) -> bool {
    headers
        .iter()
        .find(|(k, _)| k == "content-encoding")
        .is_some_and(|(_, v)| v.iter().any(|v| v.trim().eq_ignore_ascii_case("gzip")))
}

/// Lower-case names, one entry per name, in the order first seen.
pub(crate) fn header_list(all: &HeaderMap) -> Vec<(String, Vec<String>)> {
    let mut headers: Vec<(String, Vec<String>)> = Vec::new();
    for (name, value) in all {
        let value = String::from_utf8_lossy(value.as_bytes()).into_owned();
        match headers.iter_mut().find(|(n, _)| n == name.as_str()) {
            Some((_, values)) => values.push(value),
            None => headers.push((name.as_str().to_owned(), vec![value])),
        }
    }
    headers
}

fn method(m: HttpMethod) -> Method {
    match m {
        HttpMethod::Get => Method::GET,
        HttpMethod::Post => Method::POST,
        HttpMethod::Put => Method::PUT,
        HttpMethod::Patch => Method::PATCH,
        HttpMethod::Delete => Method::DELETE,
        HttpMethod::Head => Method::HEAD,
        HttpMethod::Options => Method::OPTIONS,
    }
}

/// Headers as dart:io would send them: a later header with the same name wins, gzip is
/// asked for, and a string body with no type is JSON.
fn wire_headers(request: &PreparedRequest) -> Vec<(String, String)> {
    let mut headers: Vec<(String, String)> = Vec::new();
    for (k, v) in &request.headers {
        headers.retain(|(n, _)| !n.eq_ignore_ascii_case(k));
        headers.push((k.clone(), v.clone()));
    }
    if !has(&headers, "accept-encoding") {
        headers.push(("accept-encoding".into(), "gzip".into()));
    }
    if request.body.is_some() && request.multipart.is_none() && !has(&headers, "content-type") {
        headers.push(("content-type".into(), "application/json".into()));
    }
    headers
}

/// Sends once, with no redirect handling.
async fn send_once(
    client: &Client,
    verb: HttpMethod,
    url: &Url,
    headers: &[(String, String)],
    body: Option<&str>,
    multipart: Option<&[(String, String)]>,
) -> Result<Response, NetworkProblem> {
    let mut builder = client.request(method(verb), url.clone());
    for (k, v) in headers {
        let name = HeaderName::from_bytes(k.as_bytes()).map_err(|_| NetworkProblem::Other)?;
        let value = HeaderValue::from_str(v).map_err(|_| NetworkProblem::Other)?;
        builder = builder.header(name, value);
    }
    if let Some(fields) = multipart {
        let mut form = reqwest::multipart::Form::new();
        for (k, v) in fields {
            form = form.text(k.clone(), v.clone());
        }
        builder = builder.multipart(form);
    } else {
        match body {
            // An empty body still gets `content-length: 0`, as dart:io does.
            Some(b) if b.is_empty() && !has(headers, "content-length") => {
                builder = builder.header("content-length", "0").body(String::new());
            }
            Some(b) => builder = builder.body(b.to_owned()),
            None if matches!(
                verb,
                HttpMethod::Post | HttpMethod::Put | HttpMethod::Patch | HttpMethod::Options
            ) && !has(headers, "content-length") =>
            {
                builder = builder.header("content-length", "0").body(String::new());
            }
            None => {}
        }
    }
    builder.send().await.map_err(|e| classify(&e))
}

/// Whether a redirect is followed, or shown as the response. A 307 or 308 repeats the
/// request as it was; dart:io did not follow those for a method with a body (BUGS.md B4).
fn follows(verb: HttpMethod, status: u16) -> bool {
    match status {
        301 | 302 => matches!(verb, HttpMethod::Get | HttpMethod::Head),
        303 => matches!(verb, HttpMethod::Get | HttpMethod::Head | HttpMethod::Post),
        307 | 308 => verb != HttpMethod::Options,
        _ => false,
    }
}

/// Follows redirects, at most five hops. A POST turns into a GET on a 303.
async fn send_following(
    client: &Client,
    request: &PreparedRequest,
    follow: bool,
) -> Result<Response, NetworkProblem> {
    let mut headers = wire_headers(request);
    let mut verb = request.method;
    let mut body = request.body.clone();
    let mut multipart = request.multipart.clone();
    let mut url = request.url.clone();
    let mut hops = 0;
    loop {
        let response = send_once(
            client,
            verb,
            &url,
            &headers,
            body.as_deref(),
            multipart.as_deref(),
        )
        .await?;
        let status = response.status().as_u16();
        if !follow || !follows(verb, status) {
            return Ok(response);
        }
        let Some(location) = response
            .headers()
            .get("location")
            .and_then(|v| v.to_str().ok())
        else {
            // Nowhere to go: the response is the answer.
            return Ok(response);
        };
        if hops >= MAX_REDIRECTS {
            return Err(NetworkProblem::Other);
        }
        let next = url.join(location).map_err(|_| NetworkProblem::Other)?;
        if next.host_str() != url.host_str() {
            headers.retain(|(k, _)| {
                !k.eq_ignore_ascii_case("authorization") && !k.eq_ignore_ascii_case("cookie")
            });
        }
        if verb == HttpMethod::Post && status == 303 {
            verb = HttpMethod::Get;
            body = None;
            multipart = None;
        }
        url = next;
        hops += 1;
    }
}

/// Sends the request and returns the reply before its body, for a reply that is read as
/// it arrives. The caller limits how long it waits and may drop the future to stop it.
pub async fn open(
    client: &Client,
    request: &PreparedRequest,
    follow_redirects: bool,
) -> Result<Response, NetworkProblem> {
    send_following(client, request, follow_redirects).await
}

async fn read_body(
    mut response: Response,
    limit: Option<usize>,
) -> Result<(u16, Option<String>, Vec<(String, Vec<String>)>, Vec<u8>), Failure> {
    let status = response.status().as_u16();
    let reason = response.status().canonical_reason().map(str::to_owned);
    let headers = header_list(response.headers());
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| classify(&e).failure())? {
        if limit.is_some_and(|max| body.len() + chunk.len() > max) {
            return Err(Failure::ResourceLimit(
                "Response exceeds the configured size limit.".into(),
            ));
        }
        body.extend_from_slice(&chunk);
    }
    if is_gzip(&headers) {
        body = gunzip(&body);
        if limit.is_some_and(|max| body.len() > max) {
            return Err(Failure::ResourceLimit(
                "Response exceeds the configured size limit.".into(),
            ));
        }
    }
    Ok((status, reason, headers, body))
}

/// The reply is a stream of server-sent events, which may never end.
fn is_event_stream(response: &Response) -> bool {
    response.status().is_success()
        && response
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.to_ascii_lowercase().starts_with("text/event-stream"))
}

/// Sends the request. Dropping the future or cancelling the token stops it.
pub async fn send(
    request: &PreparedRequest,
    settings: &NetworkSettings,
    cancel: &CancellationToken,
    max_response_bytes: Option<usize>,
) -> Result<HttpResponse, Failure> {
    send_watching(request, settings, cancel, max_response_bytes, &|| {}).await
}

/// Like [`send`], and says as soon as the headers arrive that the reply is an event stream.
pub async fn send_watching(
    request: &PreparedRequest,
    settings: &NetworkSettings,
    cancel: &CancellationToken,
    max_response_bytes: Option<usize>,
    on_event_stream: &(dyn Fn() + Sync),
) -> Result<HttpResponse, Failure> {
    if max_response_bytes == Some(0) {
        return Err(Failure::Validation(
            "Response limit must be positive.".into(),
        ));
    }
    if cancel.is_cancelled() {
        return Err(cancelled());
    }
    let client = build_client(settings, Some(settings.timeout))?;
    let started = Instant::now();
    let work = async {
        let response = send_following(&client, request, settings.follow_redirects)
            .await
            .map_err(NetworkProblem::failure)?;
        if is_event_stream(&response) {
            on_event_stream();
        }
        read_body(response, max_response_bytes).await
    };
    let (status, reason, headers, body) = tokio::select! {
        biased;
        () = cancel.cancelled() => return Err(cancelled()),
        result = work => result?,
    };
    Ok(HttpResponse {
        status,
        reason,
        headers,
        body,
        duration: started.elapsed(),
    })
}

/// Decodes as UTF-8; invalid bytes become U+FFFD and the flag says so.
pub fn decode_body(bytes: &[u8]) -> (String, bool) {
    match std::str::from_utf8(bytes) {
        Ok(text) => (text.to_owned(), true),
        Err(_) => (String::from_utf8_lossy(bytes).into_owned(), false),
    }
}
