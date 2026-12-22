//! Runs scenarios.json through reqwest. Same output shape as dio_client.dart.
//! Usage: http-spike <baseUrl> <out.json> [--redirects default|limit5|dart]
//!        [--proxy http://host:port] [--no-proxy] [--http1] [--scenarios path] [--only name]

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use reqwest::redirect::Policy;
use serde_json::{Value, json};

fn arg(args: &[String], name: &str) -> Option<String> {
    args.iter().position(|a| a == name).and_then(|i| args.get(i + 1).cloned())
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let base = args[0].clone();
    let out = args[1].clone();
    let mode = arg(&args, "--redirects").unwrap_or_else(|| "default".into());
    let scenarios_path = arg(&args, "--scenarios").unwrap_or_else(|| "../scenarios.json".into());
    let only = arg(&args, "--only");
    let scenarios: Vec<Value> =
        serde_json::from_str(&std::fs::read_to_string(scenarios_path).unwrap()).unwrap();
    let mut results = Vec::new();

    for s in scenarios {
        let name = s["name"].as_str().unwrap().to_owned();
        if only.as_deref().is_some_and(|o| o != name) {
            continue;
        }
        let timeout = Duration::from_millis(s["timeoutMs"].as_u64().unwrap_or(30000));
        let hops = Arc::new(AtomicUsize::new(0));
        let follow = s["followRedirects"].as_bool().unwrap_or(true);
        let policy = if !follow {
            Policy::none()
        } else {
            let hops = hops.clone();
            match mode.as_str() {
                "default" => Policy::custom(move |a| {
                    hops.store(a.previous().len(), Ordering::SeqCst);
                    if a.previous().len() >= 10 { a.error("too many redirects") } else { a.follow() }
                }),
                "limit5" => Policy::custom(move |a| {
                    hops.store(a.previous().len(), Ordering::SeqCst);
                    if a.previous().len() >= 5 { a.error("too many redirects") } else { a.follow() }
                }),
                "dart" => Policy::none(),
                other => panic!("unknown redirect mode {other}"),
            }
        };
        let mut builder = reqwest::Client::builder()
            .connect_timeout(timeout)
            .read_timeout(timeout)
            .redirect(policy);
        if mode == "dart" {
            builder = builder
                .redirect(Policy::none())
                .referer(false)
                .http1_only()
                .default_headers(reqwest::header::HeaderMap::new());
        }
        if args.iter().any(|a| a == "--http1") {
            builder = builder.http1_only();
        }
        if args.iter().any(|a| a == "--no-proxy") {
            builder = builder.no_proxy();
        }
        if let Some(p) = arg(&args, "--proxy") {
            builder = builder.proxy(reqwest::Proxy::all(p).unwrap());
        }
        let client = builder.build().unwrap();

        let url = s["url"].as_str().map(str::to_owned).unwrap_or_else(|| format!("{base}{}", s["path"].as_str().unwrap()));
        let method_s = s["method"].as_str().unwrap().to_owned();
        let user_headers: Vec<(String, String)> = s["headers"]
            .as_object()
            .map(|h| h.iter().map(|(k, v)| (k.clone(), v.as_str().unwrap().to_owned())).collect())
            .unwrap_or_default();
        let body = s["body"].as_str().map(str::to_owned);

        let started = Instant::now();
        let mut r = json!({ "name": name });
        let outcome = if mode == "dart" {
            dart_send(&client, &method_s, &url, &user_headers, body.as_deref(), follow).await
        } else {
            let method = reqwest::Method::from_bytes(method_s.as_bytes()).unwrap();
            let mut req = client.request(method, &url);
            for (k, v) in &user_headers {
                req = req.header(k, v);
            }
            if let Some(b) = &body {
                req = req.body(b.clone());
            }
            req.send().await.map(|res| (res, hops.load(Ordering::SeqCst))).map_err(|e| (classify(&e).to_owned(), format!("{e:#}")))
        };
        match outcome {
            Ok((res, redirects)) => {
                r["kind"] = "response".into();
                r["status"] = res.status().as_u16().into();
                r["reason"] = res.status().canonical_reason().into();
                r["finalUrl"] = res.url().as_str().into();
                r["redirects"] = redirects.into();
                let mut headers: Vec<(String, Vec<String>)> = Vec::new();
                for (k, v) in res.headers() {
                    let v = String::from_utf8_lossy(v.as_bytes()).into_owned();
                    match headers.iter_mut().find(|(n, _)| n == k.as_str()) {
                        Some((_, vals)) => vals.push(v),
                        None => headers.push((k.as_str().to_owned(), vec![v])),
                    }
                }
                let is_json = res.headers().get("content-type").and_then(|v| v.to_str().ok()).is_some_and(|v| v.contains("json"));
                let gzip = mode == "dart"
                    && res.headers().get("content-encoding").and_then(|v| v.to_str().ok()).is_some_and(|v| v.eq_ignore_ascii_case("gzip"));
                r["headers"] = headers.into_iter().map(|(k, v)| json!([k, v])).collect::<Vec<_>>().into();
                match res.bytes().await {
                    Ok(bytes) => {
                        let bytes = if gzip { gunzip(&bytes) } else { bytes.to_vec() };
                        r["bodyLength"] = bytes.len().into();
                        let text = String::from_utf8_lossy(&bytes).into_owned();
                        r["bodyText"] = text.chars().take(200).collect::<String>().into();
                        if is_json && !bytes.is_empty() {
                            r["echo"] = serde_json::from_str(&text).unwrap_or(Value::Null);
                        }
                    }
                    Err(e) => {
                        r["kind"] = "error".into();
                        r["errorType"] = classify(&e).into();
                        r["error"] = format!("{e}").into();
                    }
                }
            }
            Err((kind, message)) => {
                r["kind"] = "error".into();
                r["errorType"] = kind.into();
                r["error"] = message.into();
            }
        }
        r["elapsedMs"] = (started.elapsed().as_millis() as u64).into();
        results.push(r);
    }
    std::fs::write(&out, serde_json::to_string_pretty(&results).unwrap()).unwrap();
    println!("wrote {} results to {out}", results.len());
}

fn classify(e: &reqwest::Error) -> &'static str {
    if e.is_timeout() { "timeout" }
    else if e.is_connect() { "connection" }
    else if e.is_redirect() { "tooManyRedirects" }
    else if e.is_body() { "body" }
    else if e.is_builder() { "builder" }
    else { "other" }
}

const DART_UA: &str = "Dart/3.13 (dart:io)";
const MAX_REDIRECTS: usize = 5;

fn gunzip(bytes: &[u8]) -> Vec<u8> {
    use std::io::Read;
    let mut out = Vec::new();
    match flate2::read::GzDecoder::new(bytes).read_to_end(&mut out) {
        Ok(_) => out,
        Err(_) => bytes.to_vec(),
    }
}

fn has(headers: &[(String, String)], name: &str) -> bool {
    headers.iter().any(|(k, _)| k.eq_ignore_ascii_case(name))
}

/// Sends like Dio over dart:io: its defaults, its redirect rules, its limit.
async fn dart_send(
    client: &reqwest::Client,
    method: &str,
    url: &str,
    user_headers: &[(String, String)],
    body: Option<&str>,
    follow: bool,
) -> Result<(reqwest::Response, usize), (String, String)> {
    // A later header with the same name wins, as in Dio's map.
    let mut headers: Vec<(String, String)> = Vec::new();
    for (k, v) in user_headers {
        headers.retain(|(n, _)| !n.eq_ignore_ascii_case(k));
        headers.push((k.clone(), v.clone()));
    }
    if !has(&headers, "user-agent") {
        headers.insert(0, ("user-agent".into(), DART_UA.into()));
    }
    if !has(&headers, "accept-encoding") {
        headers.push(("accept-encoding".into(), "gzip".into()));
    }
    if body.is_some() && !has(&headers, "content-type") {
        headers.push(("content-type".into(), "application/json".into()));
    }
    let mut method = method.to_owned();
    let mut body = body.map(str::to_owned);
    let mut url = reqwest::Url::parse(url).map_err(|e| ("builder".to_owned(), e.to_string()))?;
    let mut hops = 0usize;
    loop {
        let m = reqwest::Method::from_bytes(method.as_bytes()).unwrap();
        let mut req = client.request(m, url.clone());
        for (k, v) in &headers {
            let name = reqwest::header::HeaderName::from_bytes(k.as_bytes()).map_err(|e| ("builder".to_owned(), e.to_string()))?;
            let value = reqwest::header::HeaderValue::from_str(v).map_err(|e| ("builder".to_owned(), e.to_string()))?;
            req = req.header(name, value);
        }
        match &body {
            Some(b) if b.is_empty() && !has(&headers, "content-length") => {
                req = req.header("content-length", "0").body(String::new());
            }
            Some(b) => req = req.body(b.clone()),
            None if matches!(method.as_str(), "POST" | "PUT" | "PATCH" | "OPTIONS") && !has(&headers, "content-length") => {
                req = req.header("content-length", "0").body(String::new());
            }
            None => {}
        }
        let res = req.send().await.map_err(|e| (classify(&e).to_owned(), format!("{e:#}")))?;
        let status = res.status().as_u16();
        let redirect_status = matches!(status, 301 | 302 | 303 | 307 | 308);
        // dart:io: GET and HEAD follow every redirect status; POST follows only 303 (as GET).
        let eligible = follow
            && redirect_status
            && (matches!(method.as_str(), "GET" | "HEAD") || (method == "POST" && status == 303));
        if !eligible {
            return Ok((res, hops));
        }
        let Some(location) = res.headers().get("location").and_then(|v| v.to_str().ok()) else {
            return Err(("tooManyRedirects".into(), "Server response has no Location header for redirect".into()));
        };
        if hops >= MAX_REDIRECTS {
            return Err(("tooManyRedirects".into(), "Redirect limit exceeded".into()));
        }
        let next = url.join(location).map_err(|e| ("builder".to_owned(), e.to_string()))?;
        if next.host_str() != url.host_str() {
            headers.retain(|(k, _)| !k.eq_ignore_ascii_case("authorization") && !k.eq_ignore_ascii_case("cookie"));
        }
        if method == "POST" {
            method = "GET".into();
            body = None;
        }
        url = next;
        hops += 1;
    }
}
