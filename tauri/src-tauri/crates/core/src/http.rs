//! Sends a prepared request and reads the response.
//! Port of `HttpRequestRepositoryImpl` and `dio_provider.dart`, matching what Dio over
//! `dart:io` does on the wire (spike results: `migration/SPIKES.md` §1, decision D14).
//!
//! reqwest differs from dart:io in redirects, gzip and empty bodies, so those three are
//! done here by hand and reqwest's own redirect and decompression are off.

use std::io::Read;
use std::time::{Duration, Instant};

use reqwest::header::{HeaderName, HeaderValue};
use reqwest::redirect::Policy;
use reqwest::{Client, Method, Proxy, Response};
use tokio_util::sync::CancellationToken;
use url::Url;

use crate::failure::Failure;
use crate::request::{HttpMethod, PreparedRequest};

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

/// `host:port` of the proxy, port 8080 when missing. `None` when the URL has no host.
fn proxy_host(url: Option<&str>) -> Option<String> {
    let parsed = Url::parse(url?.trim()).ok()?;
    let host = parsed.host_str().filter(|h| !h.is_empty())?;
    Some(format!("{host}:{}", parsed.port().unwrap_or(8080)))
}

pub fn build_client(settings: &NetworkSettings) -> Result<Client, Failure> {
    let mut builder = Client::builder()
        .connect_timeout(settings.timeout)
        .read_timeout(settings.timeout)
        .redirect(Policy::none())
        .referer(false)
        .http1_only();
    if let Some(host) = proxy_host(settings.proxy_url.as_deref()) {
        let proxy = Proxy::all(format!("http://{host}")).map_err(|_| unexpected())?;
        builder = builder.proxy(proxy);
    }
    builder.build().map_err(|_| unexpected())
}

fn has(headers: &[(String, String)], name: &str) -> bool {
    headers.iter().any(|(k, _)| k.eq_ignore_ascii_case(name))
}

/// What `dio_failure_mapper.dart` does with each kind of error.
fn map_error(error: &reqwest::Error) -> Failure {
    if error.is_timeout() {
        return Failure::Network("The request timed out.".into());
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
        return Failure::Network("The server certificate is not valid.".into());
    }
    if error.is_connect() {
        let dns = chain.contains("dns error")
            || chain.contains("failed to lookup")
            || chain.contains("name or service")
            || chain.contains("nodename")
            || chain.contains("no such host")
            || chain.contains("no address associated");
        return Failure::Network(
            if dns {
                "Could not resolve the host. Check the URL and your connection."
            } else {
                "Could not connect to the server."
            }
            .into(),
        );
    }
    if error.is_request() && chain.contains("connect") {
        return Failure::Network("Could not connect to the server.".into());
    }
    unexpected()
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

fn collect_headers(response: &Response) -> Vec<(String, Vec<String>)> {
    let mut headers: Vec<(String, Vec<String>)> = Vec::new();
    for (name, value) in response.headers() {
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
) -> Result<Response, Failure> {
    let mut builder = client.request(method(verb), url.clone());
    for (k, v) in headers {
        let name = HeaderName::from_bytes(k.as_bytes()).map_err(|_| unexpected())?;
        let value = HeaderValue::from_str(v).map_err(|_| unexpected())?;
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
    builder.send().await.map_err(|e| map_error(&e))
}

/// Follows redirects by dart:io's rules: GET and HEAD follow every redirect status, POST
/// follows only 303 (as a GET), the others return the 3xx. At most five hops.
async fn send_following(
    client: &Client,
    request: &PreparedRequest,
    follow: bool,
) -> Result<Response, Failure> {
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
        let redirect = matches!(status, 301 | 302 | 303 | 307 | 308);
        let eligible = follow
            && redirect
            && (matches!(verb, HttpMethod::Get | HttpMethod::Head)
                || (verb == HttpMethod::Post && status == 303));
        if !eligible {
            return Ok(response);
        }
        let Some(location) = response
            .headers()
            .get("location")
            .and_then(|v| v.to_str().ok())
        else {
            return Err(unexpected());
        };
        if hops >= MAX_REDIRECTS {
            return Err(unexpected());
        }
        let next = url.join(location).map_err(|_| unexpected())?;
        if next.host_str() != url.host_str() {
            headers.retain(|(k, _)| {
                !k.eq_ignore_ascii_case("authorization") && !k.eq_ignore_ascii_case("cookie")
            });
        }
        if verb == HttpMethod::Post {
            verb = HttpMethod::Get;
            body = None;
            multipart = None;
        }
        url = next;
        hops += 1;
    }
}

async fn read_body(
    mut response: Response,
    limit: Option<usize>,
) -> Result<(u16, Option<String>, Vec<(String, Vec<String>)>, Vec<u8>), Failure> {
    let status = response.status().as_u16();
    let reason = response.status().canonical_reason().map(str::to_owned);
    let headers = collect_headers(&response);
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| map_error(&e))? {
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

/// Sends the request. Dropping the future or cancelling the token stops it.
pub async fn send(
    request: &PreparedRequest,
    settings: &NetworkSettings,
    cancel: &CancellationToken,
    max_response_bytes: Option<usize>,
) -> Result<HttpResponse, Failure> {
    if max_response_bytes == Some(0) {
        return Err(Failure::Validation(
            "Response limit must be positive.".into(),
        ));
    }
    if cancel.is_cancelled() {
        return Err(cancelled());
    }
    let client = build_client(settings)?;
    let started = Instant::now();
    let work = async {
        let response = send_following(&client, request, settings.follow_redirects).await?;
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
