//! cURL and Postman v2.1 import. Port of `flutter/lib/modules/import/services/curl_parser.dart` and
//! `postman_importer.dart`. Fixtures: `migration/fixtures/import.json`.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::dart_uri;
use crate::failure::Failure;
use crate::json_format::{Json, dart_double, parse_json, print_json, with_stack_for};
use crate::request::{
    ApiKeyLocation, BodyType, GraphqlBody, HttpMethod, HttpRequestDraft, KeyValue, RequestAuth,
    RequestBody, is_dart_space, is_js_space,
};

/// A request read from an import source, not yet stored anywhere.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "import_result.ts")]
pub struct ImportedRequest {
    pub name: String,
    pub draft: HttpRequestDraft,
}

/// What a parser found: the requests plus a note for everything it left out.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "import_result.ts")]
pub struct ParsedImport {
    /// Collection name for a collection import; unused for a single request.
    pub name: String,
    pub requests: Vec<ImportedRequest>,
    pub skipped: Vec<String>,
}

fn dart_trim(s: &str) -> &str {
    s.trim_matches(is_dart_space)
}

fn validation(message: &str) -> Failure {
    Failure::Validation(message.to_owned())
}

// --- cURL --------------------------------------------------------------------------------

const IGNORED_WITH_VALUE: &[&str] = &[
    "-o",
    "--output",
    "-m",
    "--max-time",
    "--connect-timeout",
    "-x",
    "--proxy",
    "--cacert",
    "--cert",
    "--key",
    "-w",
    "--write-out",
    "-e",
    "--referer",
    "--retry",
];

const IGNORED_FLAGS: &[&str] = &[
    "-L",
    "--location",
    "-s",
    "--silent",
    "-S",
    "--show-error",
    "-k",
    "--insecure",
    "--compressed",
    "-i",
    "--include",
    "-v",
    "--verbose",
    "-g",
    "--globoff",
    "-f",
    "--fail",
    "-N",
    "--no-buffer",
    "--http1.1",
    "--http2",
];

const DATA_OPTIONS: &[&str] = &[
    "-d",
    "--data",
    "--data-raw",
    "--data-binary",
    "--data-ascii",
    "--data-urlencode",
];

const VALUE_OPTIONS: &[&str] = &[
    "-X",
    "--request",
    "-H",
    "--header",
    "-u",
    "--user",
    "-F",
    "--form",
    "--url",
    "-b",
    "--cookie",
    "-A",
    "--user-agent",
];

/// Turns a cURL command line into a request. Handles quoting, `\` line continuations and the
/// bash `$'...'` form that browsers produce.
pub fn parse_curl(input: &str) -> Result<ParsedImport, Failure> {
    let tokens = tokenize(input)?;
    if tokens.first().map(String::as_str) != Some("curl") {
        return Err(validation("This does not look like a cURL command."));
    }
    build(&tokens[1..])
}

fn takes_value(option: &str) -> bool {
    [VALUE_OPTIONS, DATA_OPTIONS, IGNORED_WITH_VALUE]
        .iter()
        .any(|options| options.contains(&option))
}

/// The value inside the option's own token, else the next token.
fn value_of(
    option: &str,
    attached: Option<&str>,
    args: &[String],
    next: &mut usize,
) -> Result<String, Failure> {
    if let Some(value) = attached {
        return Ok(value.to_owned());
    }
    let value = args
        .get(*next)
        .ok_or_else(|| Failure::Validation(format!("\"{option}\" needs a value.")))?;
    *next += 1;
    Ok(value.clone())
}

fn build(args: &[String]) -> Result<ParsedImport, Failure> {
    let mut state = CurlState::default();
    let mut i = 0;
    while i < args.len() {
        let arg = &args[i];
        i += 1;
        if !arg.starts_with('-') || arg == "-" {
            state.url.get_or_insert_with(|| arg.clone());
            continue;
        }
        if arg.starts_with("--") {
            // "--request=POST" carries its value inside the token.
            let (option, attached) = match arg.split_once('=') {
                Some((option, value)) => (option, Some(value)),
                None => (arg.as_str(), None),
            };
            if takes_value(option) {
                let value = value_of(option, attached, args, &mut i)?;
                state.apply(option, &value);
            } else {
                state.flag(option);
            }
            continue;
        }
        // Short flags can share a token, and the first one that takes a value gets the rest
        // of it or the next token: "-XPOST", "-sX POST". Dart looked at the first flag only
        // (BUGS.md B14).
        let mut flags = arg[1..].chars();
        while let Some(flag) = flags.next() {
            let option = format!("-{flag}");
            if takes_value(&option) {
                let attached = Some(flags.as_str()).filter(|rest| !rest.is_empty());
                let value = value_of(&option, attached, args, &mut i)?;
                state.apply(&option, &value);
                break;
            }
            state.flag(&option);
        }
    }
    state.finish()
}

/// Splits a command line into arguments the way a POSIX shell would.
fn tokenize(input: &str) -> Result<Vec<String>, Failure> {
    let unfolded = continuation(input);
    let text: Vec<char> = dart_trim(&unfolded).chars().collect();
    let unclosed = || validation("Unclosed quote in command.");
    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut in_token = false;
    let mut i = 0;
    while i < text.len() {
        let c = text[i];
        if matches!(c, ' ' | '\t' | '\n' | '\r') {
            if in_token {
                tokens.push(std::mem::take(&mut current));
            }
            in_token = false;
        } else if c == '\'' {
            in_token = true;
            let end = text[i + 1..]
                .iter()
                .position(|&x| x == '\'')
                .ok_or_else(unclosed)?
                + i
                + 1;
            current.extend(&text[i + 1..end]);
            i = end;
        } else if c == '$' && text.get(i + 1) == Some(&'\'') {
            in_token = true;
            i = read_ansi_c(&text, i + 2, &mut current)?;
        } else if c == '"' {
            in_token = true;
            i = read_double_quoted(&text, i + 1, &mut current)?;
        } else if c == '\\' && i + 1 < text.len() {
            in_token = true;
            i += 1;
            current.push(text[i]);
        } else {
            in_token = true;
            current.push(c);
        }
        i += 1;
    }
    if in_token {
        tokens.push(current);
    }
    Ok(tokens)
}

/// `\` + optional CR + LF is a line continuation; it becomes a space.
fn continuation(input: &str) -> String {
    let chars: Vec<char> = input.chars().collect();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '\\' {
            let next = if chars.get(i + 1) == Some(&'\r') {
                i + 2
            } else {
                i + 1
            };
            if chars.get(next) == Some(&'\n') {
                out.push(' ');
                i = next + 1;
                continue;
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

/// Reads a `"..."` string starting after the opening quote; returns the index of the closing quote.
fn read_double_quoted(text: &[char], start: usize, out: &mut String) -> Result<usize, Failure> {
    let mut i = start;
    while i < text.len() {
        let c = text[i];
        if c == '"' {
            return Ok(i);
        }
        if c == '\\' && i + 1 < text.len() && matches!(text[i + 1], '"' | '\\' | '$' | '`') {
            i += 1;
            out.push(text[i]);
        } else {
            out.push(c);
        }
        i += 1;
    }
    Err(validation("Unclosed quote in command."))
}

/// Dart's `int.tryParse(text, radix: 16)`: whitespace around, an optional sign, hex digits.
fn parse_hex(text: &str) -> Option<i64> {
    let t = text.trim_matches(is_dart_space);
    let (negative, digits) = match t.strip_prefix('-') {
        Some(rest) => (true, rest),
        None => (false, t.strip_prefix('+').unwrap_or(t)),
    };
    if digits.is_empty() || !digits.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let value = i64::from_str_radix(digits, 16).ok()?;
    Some(if negative { -value } else { value })
}

/// Reads a `$'...'` string starting after the opening quote; returns the index of the closing quote.
fn read_ansi_c(text: &[char], start: usize, out: &mut String) -> Result<usize, Failure> {
    let mut i = start;
    while i < text.len() {
        let c = text[i];
        if c == '\'' {
            return Ok(i);
        }
        if c != '\\' || i + 1 >= text.len() {
            out.push(c);
            i += 1;
            continue;
        }
        i += 1;
        match text[i] {
            'n' => out.push('\n'),
            'r' => out.push('\r'),
            't' => out.push('\t'),
            'u' => {
                let hex: String = text[i + 1..(i + 5).min(text.len())].iter().collect();
                match parse_hex(&hex) {
                    None => out.push_str("\\u"),
                    Some(code) => {
                        // Dart throws a RangeError for a negative code (BUGS.md B12); a lone
                        // surrogate cannot be held in a Rust string.
                        let code = u32::try_from(code).map_err(|_| {
                            validation("This command has an escape sequence that cannot be read.")
                        })?;
                        out.push(char::from_u32(code).unwrap_or('\u{FFFD}'));
                        i += 4;
                    }
                }
            }
            other => out.push(other), // \\ \' \" and unknown escapes
        }
        i += 1;
    }
    Err(validation("Unclosed quote in command."))
}

#[derive(Default)]
struct CurlState {
    url: Option<String>,
    method: Option<HttpMethod>,
    get_mode: bool,
    headers: Vec<KeyValue>,
    data: Vec<String>,
    form: Vec<KeyValue>,
    auth: RequestAuth,
    skipped: Vec<String>,
}

fn method_named(name: &str) -> Option<HttpMethod> {
    Some(match name.to_lowercase().as_str() {
        "get" => HttpMethod::Get,
        "post" => HttpMethod::Post,
        "put" => HttpMethod::Put,
        "patch" => HttpMethod::Patch,
        "delete" => HttpMethod::Delete,
        "head" => HttpMethod::Head,
        "options" => HttpMethod::Options,
        _ => return None,
    })
}

fn pair(key: &str, value: &str) -> KeyValue {
    KeyValue {
        key: key.to_owned(),
        value: value.to_owned(),
        enabled: true,
    }
}

impl CurlState {
    /// An option without a value.
    fn flag(&mut self, option: &str) {
        match option {
            "-G" | "--get" => self.get_mode = true,
            "-I" | "--head" => {
                self.method.get_or_insert(HttpMethod::Head);
            }
            _ if IGNORED_FLAGS.contains(&option) => {}
            _ => self.skipped.push(format!("Option {option} was ignored.")),
        }
    }

    fn apply(&mut self, option: &str, value: &str) {
        match option {
            "-X" | "--request" => match method_named(value) {
                Some(m) => self.method = Some(m),
                None => self
                    .skipped
                    .push(format!("Method {value} is not supported; using GET.")),
            },
            "-H" | "--header" => self.add_header(value),
            "-u" | "--user" => {
                self.auth = match value.find(':') {
                    Some(colon) => RequestAuth::Basic {
                        username: value[..colon].to_owned(),
                        password: value[colon + 1..].to_owned(),
                    },
                    None => RequestAuth::Basic {
                        username: value.to_owned(),
                        password: String::new(),
                    },
                };
            }
            "-F" | "--form" => {
                let (key, text) = value.split_once('=').unwrap_or((value, ""));
                if text.starts_with('@') {
                    self.skipped
                        .push(format!("File upload for \"{key}\" was skipped."));
                } else {
                    self.form.push(pair(key, text));
                }
            }
            "--url" => self.url = Some(value.to_owned()),
            "-b" | "--cookie" => self.headers.push(pair("Cookie", value)),
            "-A" | "--user-agent" => self.headers.push(pair("User-Agent", value)),
            _ if DATA_OPTIONS.contains(&option) => {
                if value.starts_with('@') {
                    self.skipped
                        .push(format!("Data from file \"{value}\" was skipped."));
                } else {
                    self.data.push(value.to_owned());
                }
            }
            _ => self.skipped.push(format!("Option {option} was ignored.")),
        }
    }

    fn add_header(&mut self, raw: &str) {
        let Some(colon) = raw.find(':').filter(|&c| c > 0) else {
            self.skipped.push(format!("Header \"{raw}\" was skipped."));
            return;
        };
        let key = dart_trim(&raw[..colon]);
        let value = dart_trim(&raw[colon + 1..]);
        if key.to_lowercase() == "authorization" && value.to_lowercase().starts_with("bearer ") {
            self.auth = RequestAuth::Bearer {
                token: dart_trim(&value[7..]).to_owned(),
            };
            return;
        }
        self.headers.push(pair(key, value));
    }

    fn finish(self) -> Result<ParsedImport, Failure> {
        let target = match &self.url {
            Some(url) if !url.is_empty() => url.clone(),
            _ => return Err(validation("The cURL command has no URL.")),
        };
        let mut request_url = target.clone();
        let mut body = RequestBody::default();
        let mut headers = self.headers.clone();
        let data_text = self.data.join("&");

        if !self.form.is_empty() {
            body = RequestBody {
                kind: BodyType::FormData,
                fields: self.form.clone(),
                ..RequestBody::default()
            };
        } else if !data_text.is_empty() && self.get_mode {
            // -G sends the data as the query string.
            let joiner = if target.contains('?') { '&' } else { '?' };
            request_url = format!("{target}{joiner}{data_text}");
        } else if !data_text.is_empty() {
            (body, headers) = body_from(&data_text, &self.headers);
        }

        let has_body = body.kind != BodyType::None;
        let method = self.method.unwrap_or(if self.get_mode || !has_body {
            HttpMethod::Get
        } else {
            HttpMethod::Post
        });
        let name = name_for(method, &request_url);
        Ok(ParsedImport {
            name: name.clone(),
            requests: vec![ImportedRequest {
                name,
                draft: HttpRequestDraft {
                    method,
                    url: request_url,
                    headers,
                    auth: self.auth,
                    body,
                    ..HttpRequestDraft::default()
                },
            }],
            skipped: self.skipped,
        })
    }
}

/// `^[^\s=&]+=[^\s]*$`, with `\s` as a Dart regular expression reads it (no U+0085).
fn looks_like_form(text: &str) -> bool {
    let key_len: usize = text
        .chars()
        .take_while(|&c| !is_js_space(c) && c != '=' && c != '&')
        .map(char::len_utf8)
        .sum();
    key_len > 0
        && text[key_len..]
            .strip_prefix('=')
            .is_some_and(|value| !value.chars().any(is_js_space))
}

/// Picks the body type from the Content-Type header or the data's shape. A Content-Type the
/// builder would set by itself is dropped from the headers.
fn body_from(text: &str, all: &[KeyValue]) -> (RequestBody, Vec<KeyValue>) {
    let content_type = all
        .iter()
        .find(|h| h.key.to_lowercase() == "content-type")
        .map(|h| h.value.to_lowercase());
    let looks_json = text
        .trim_start_matches(is_dart_space)
        .starts_with(['{', '[']);
    let without = || -> Vec<KeyValue> {
        all.iter()
            .filter(|h| h.key.to_lowercase() != "content-type")
            .cloned()
            .collect()
    };

    let is_json = match &content_type {
        Some(ct) => ct.contains("json"),
        None => looks_json,
    };
    if is_json {
        let redundant = content_type
            .as_deref()
            .is_some_and(|ct| dart_trim(ct) == "application/json");
        return (
            RequestBody {
                kind: BodyType::Json,
                text: text.to_owned(),
                ..RequestBody::default()
            },
            if redundant { without() } else { all.to_vec() },
        );
    }
    let is_form = match &content_type {
        Some(ct) => ct.contains("x-www-form-urlencoded"),
        None => looks_like_form(text),
    };
    if is_form {
        return (
            RequestBody {
                kind: BodyType::UrlEncoded,
                fields: form_fields(text),
                ..RequestBody::default()
            },
            without(),
        );
    }
    (
        RequestBody {
            kind: BodyType::Raw,
            text: text.to_owned(),
            ..RequestBody::default()
        },
        all.to_vec(),
    )
}

fn form_fields(text: &str) -> Vec<KeyValue> {
    text.split('&')
        .filter(|p| !p.is_empty())
        .map(|p| match p.split_once('=') {
            None => pair(&decode_component(p), ""),
            Some((k, v)) => pair(&decode_component(k), &decode_component(v)),
        })
        .collect()
}

/// `Uri.decodeQueryComponent`; text that does not decode is kept as it is.
fn decode_component(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => out.push(b' '),
            b'%' => {
                let digit = |at: usize| bytes.get(at).and_then(|b| (*b as char).to_digit(16));
                match (digit(i + 1), digit(i + 2)) {
                    (Some(h), Some(l)) => {
                        out.push((h * 16 + l) as u8);
                        i += 2;
                    }
                    _ => return s.to_owned(),
                }
            }
            b => out.push(b),
        }
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| s.to_owned())
}

/// `GET /users` for `https://api.test/users?x=1`; the host if there is no path.
fn name_for(method: HttpMethod, url: &str) -> String {
    let with_scheme = if url.contains("://") {
        url.to_owned()
    } else {
        format!("http://{url}")
    };
    let shown = match dart_uri::parse(&with_scheme) {
        None => url.to_owned(),
        Some(parts) if parts.path.is_empty() || parts.path == "/" => parts.host,
        Some(parts) => parts.path,
    };
    format!("{} {shown}", method.as_str())
}

// --- Postman -----------------------------------------------------------------------------

const MAX_NAME_UNITS: usize = 255;
const UNNAMED_REQUEST: &str = "Untitled request";

/// Reads a Postman Collection v2.1 file. Folders are flattened into the request name
/// (`Folder / Request`); anything unsupported is listed in `skipped` instead of failing.
pub fn parse_postman(source: &str) -> Result<ParsedImport, Failure> {
    let decoded = with_stack_for(source, || parse_json(source))
        .ok_or_else(|| validation("This file is not valid JSON."))?;
    read_collection(&decoded)
}

fn not_postman() -> Failure {
    validation("This file is not a Postman collection.")
}

fn field<'a>(object: &'a Json, key: &str) -> Option<&'a Json> {
    let Json::Object(members) = object else {
        return None;
    };
    let wanted: Vec<u16> = key.encode_utf16().collect();
    members.iter().find(|(k, _)| *k == wanted).map(|(_, v)| v)
}

fn units(text: &[u16]) -> String {
    String::from_utf16_lossy(text)
}

/// Dart's `toString` of a decoded JSON value, as string interpolation prints it.
fn show(value: &Json) -> String {
    match value {
        Json::Null => "null".into(),
        Json::Bool(b) => b.to_string(),
        Json::Int(n) => n.to_string(),
        Json::Double(d) if d.is_infinite() => {
            if *d > 0.0 { "Infinity" } else { "-Infinity" }.into()
        }
        Json::Double(d) => dart_double(*d),
        Json::Str(s) => units(s),
        Json::Array(items) => {
            let parts: Vec<String> = items.iter().map(show).collect();
            format!("[{}]", parts.join(", "))
        }
        Json::Object(members) => {
            let parts: Vec<String> = members
                .iter()
                .map(|(k, v)| format!("{}: {}", units(k), show(v)))
                .collect();
            format!("{{{}}}", parts.join(", "))
        }
    }
}

/// `'${value ?? ''}'`
fn show_or_empty(value: Option<&Json>) -> String {
    match value {
        None | Some(Json::Null) => String::new(),
        Some(v) => show(v),
    }
}

/// `'${value}'`: a missing value prints as `null`.
fn show_or_null(value: Option<&Json>) -> String {
    value.map_or_else(|| "null".to_owned(), show)
}

fn is_text(value: Option<&Json>, text: &str) -> bool {
    matches!(value, Some(Json::Str(s)) if units(s) == text)
}

fn is_object(value: Option<&Json>) -> bool {
    matches!(value, Some(Json::Object(_)))
}

fn clip(name: &str) -> String {
    let mut count = 0;
    let mut out = String::new();
    for c in name.chars() {
        count += c.len_utf16();
        if count > MAX_NAME_UNITS {
            break;
        }
        out.push(c);
    }
    out
}

fn read_collection(root: &Json) -> Result<ParsedImport, Failure> {
    if !matches!(root, Json::Object(_)) {
        return Err(not_postman());
    }
    let (Some(info), Some(Json::Array(items))) = (field(root, "info"), field(root, "item")) else {
        return Err(not_postman());
    };
    if !is_object(Some(info)) {
        return Err(not_postman());
    }
    let schema = show_or_empty(field(info, "schema"));
    if !schema.contains("/collection/v2.1") {
        return Err(validation(
            "Only Postman Collection v2.1 files are supported.",
        ));
    }
    let mut reader = Reader::default();
    let inherited = reader.auth(field(root, "auth"), "collection");
    reader.read_items(items, &[], inherited.as_ref())?;
    let name = show_or_empty(field(info, "name"));
    let name = dart_trim(&name);
    Ok(ParsedImport {
        name: if name.is_empty() {
            "Imported collection".into()
        } else {
            clip(name)
        },
        requests: reader.requests,
        skipped: reader.skipped,
    })
}

/// Postman stores auth settings as `[{key, value}]`.
fn param(list: Option<&Json>, key: &str) -> String {
    let Some(Json::Array(entries)) = list else {
        return String::new();
    };
    for entry in entries {
        if is_object(Some(entry)) && is_text(field(entry, "key"), key) {
            return show_or_empty(field(entry, "value"));
        }
    }
    String::new()
}

#[derive(Default)]
struct Reader {
    requests: Vec<ImportedRequest>,
    skipped: Vec<String>,
}

struct UrlParts {
    text: String,
    disabled: Vec<KeyValue>,
}

impl Reader {
    /// Auth declared at a level: `None` means "not declared, inherit".
    fn auth(&mut self, raw: Option<&Json>, place: &str) -> Option<RequestAuth> {
        let raw = raw.filter(|r| is_object(Some(r)))?;
        let kind = field(raw, "type");
        if is_text(kind, "noauth") {
            Some(RequestAuth::None)
        } else if is_text(kind, "bearer") {
            Some(RequestAuth::Bearer {
                token: param(field(raw, "bearer"), "token"),
            })
        } else if is_text(kind, "basic") {
            let list = field(raw, "basic");
            Some(RequestAuth::Basic {
                username: param(list, "username"),
                password: param(list, "password"),
            })
        } else if is_text(kind, "apikey") {
            let list = field(raw, "apikey");
            Some(RequestAuth::ApiKey {
                name: param(list, "key"),
                value: param(list, "value"),
                location: if param(list, "in") == "query" {
                    ApiKeyLocation::Query
                } else {
                    ApiKeyLocation::Header
                },
            })
        } else {
            self.skipped.push(format!(
                "Auth type \"{}\" on {place} is not supported.",
                show_or_null(kind)
            ));
            None
        }
    }

    fn read_items(
        &mut self,
        items: &[Json],
        path: &[String],
        inherited: Option<&RequestAuth>,
    ) -> Result<(), Failure> {
        for item in items {
            if !is_object(Some(item)) {
                continue;
            }
            let name = show_or_empty(field(item, "name"));
            let name = dart_trim(&name);
            let mut here = path.to_vec();
            if !name.is_empty() {
                here.push(name.to_owned());
            }
            let label = if here.is_empty() {
                "an item".to_owned()
            } else {
                format!("\"{}\"", here.join(" / "))
            };
            if matches!(field(item, "event"), Some(Json::Array(events)) if !events.is_empty()) {
                self.skipped
                    .push(format!("Scripts on {label} were skipped."));
            }
            match (field(item, "item"), field(item, "request")) {
                (Some(Json::Array(children)), _) => {
                    let own = self.auth(field(item, "auth"), &label);
                    self.read_items(children, &here, own.as_ref().or(inherited))?;
                }
                (_, Some(request)) if is_object(Some(request)) => {
                    self.read_request(request, &here, &label, inherited)?;
                }
                _ => {}
            }
        }
        Ok(())
    }

    fn read_request(
        &mut self,
        request: &Json,
        path: &[String],
        label: &str,
        inherited: Option<&RequestAuth>,
    ) -> Result<(), Failure> {
        let shown = show_or_null(field(request, "method"));
        let Some(method) = method_named(&shown) else {
            self.skipped.push(format!(
                "{label} uses method {shown}, which is not supported."
            ));
            return Ok(());
        };
        let url = read_url(field(request, "url"));
        let headers = pairs(field(request, "header"));
        let body = self.body(field(request, "body"), &headers, label)?;
        let method = if body.kind == BodyType::Graphql {
            HttpMethod::Post
        } else {
            method
        };
        let auth = self
            .auth(field(request, "auth"), label)
            .or_else(|| inherited.cloned())
            .unwrap_or_default();
        self.requests.push(ImportedRequest {
            name: if path.is_empty() {
                UNNAMED_REQUEST.into()
            } else {
                clip(&path.join(" / "))
            },
            draft: HttpRequestDraft {
                method,
                url: url.text,
                // Disabled query params are not in the URL; the requests module adds the
                // enabled ones from the URL when the draft is stored.
                params: url.disabled,
                headers,
                auth,
                body,
                ..HttpRequestDraft::default()
            },
        });
        Ok(())
    }

    fn body(
        &mut self,
        raw: Option<&Json>,
        headers: &[KeyValue],
        label: &str,
    ) -> Result<RequestBody, Failure> {
        let Some(raw) = raw.filter(|r| is_object(Some(r))) else {
            return Ok(RequestBody::default());
        };
        let mode = field(raw, "mode");
        if matches!(mode, None | Some(Json::Null)) || is_text(mode, "none") {
            Ok(RequestBody::default())
        } else if is_text(mode, "raw") {
            let language = field(raw, "options")
                .and_then(|o| field(o, "raw"))
                .and_then(|r| field(r, "language"));
            let json_header = headers
                .iter()
                .find(|h| h.key.to_lowercase() == "content-type")
                .is_some_and(|h| h.value.to_lowercase().contains("json"));
            Ok(RequestBody {
                kind: if is_text(language, "json") || json_header {
                    BodyType::Json
                } else {
                    BodyType::Raw
                },
                text: show_or_empty(field(raw, "raw")),
                ..RequestBody::default()
            })
        } else if is_text(mode, "graphql") {
            let graphql = field(raw, "graphql");
            let part = |key| graphql.and_then(|g| field(g, key));
            // Postman writes the variables as text; some tools write an object.
            let variables = match part("variables") {
                Some(object @ Json::Object(_)) => print_json(object).unwrap_or_default(),
                other => show_or_empty(other),
            };
            Ok(RequestBody {
                kind: BodyType::Graphql,
                text: show_or_empty(part("query")),
                graphql: Some(GraphqlBody {
                    variables,
                    ..GraphqlBody::default()
                }),
                ..RequestBody::default()
            })
        } else if is_text(mode, "urlencoded") {
            Ok(RequestBody {
                kind: BodyType::UrlEncoded,
                fields: pairs(field(raw, "urlencoded")),
                ..RequestBody::default()
            })
        } else if is_text(mode, "formdata") {
            let entries: &[Json] = match field(raw, "formdata") {
                None | Some(Json::Null) => &[],
                Some(Json::Array(entries)) => entries,
                // Dart's `as List?` throws a TypeError here (BUGS.md B13).
                Some(_) => {
                    return Err(Failure::Unexpected(
                        "This file has form data that cannot be read.".into(),
                    ));
                }
            };
            let mut fields = Vec::new();
            for entry in entries {
                if !is_object(Some(entry)) {
                    continue;
                }
                if is_text(field(entry, "type"), "file") {
                    self.skipped.push(format!(
                        "File field \"{}\" in {label} was skipped.",
                        show_or_null(field(entry, "key"))
                    ));
                    continue;
                }
                fields.push(KeyValue {
                    key: show_or_empty(field(entry, "key")),
                    value: show_or_empty(field(entry, "value")),
                    enabled: !matches!(field(entry, "disabled"), Some(Json::Bool(true))),
                });
            }
            Ok(RequestBody {
                kind: BodyType::FormData,
                fields,
                ..RequestBody::default()
            })
        } else {
            self.skipped.push(format!(
                "Body mode \"{}\" in {label} is not supported.",
                show_or_null(mode)
            ));
            Ok(RequestBody::default())
        }
    }
}

/// Postman `[{key, value, disabled}]` lists.
fn pairs(list: Option<&Json>) -> Vec<KeyValue> {
    let Some(Json::Array(entries)) = list else {
        return Vec::new();
    };
    entries
        .iter()
        .filter(|e| is_object(Some(e)))
        .map(|e| KeyValue {
            key: show_or_empty(field(e, "key")),
            value: show_or_empty(field(e, "value")),
            enabled: !matches!(field(e, "disabled"), Some(Json::Bool(true))),
        })
        .collect()
}

fn joined(value: Option<&Json>, separator: &str) -> String {
    match value {
        Some(Json::Array(items)) => items.iter().map(show).collect::<Vec<_>>().join(separator),
        other => show_or_empty(other),
    }
}

fn read_url(raw: Option<&Json>) -> UrlParts {
    match raw {
        Some(Json::Str(text)) => UrlParts {
            text: units(text),
            disabled: Vec::new(),
        },
        Some(object) if is_object(Some(object)) => read_url_object(object),
        _ => UrlParts {
            text: String::new(),
            disabled: Vec::new(),
        },
    }
}

fn read_url_object(raw: &Json) -> UrlParts {
    let query = pairs(field(raw, "query"));
    let disabled: Vec<KeyValue> = query.iter().filter(|p| !p.enabled).cloned().collect();
    if let Some(Json::Str(text)) = field(raw, "raw")
        && !text.is_empty()
    {
        return UrlParts {
            text: units(text),
            disabled,
        };
    }
    // Rebuild from the parts when there is no "raw".
    let host = joined(field(raw, "host"), ".");
    let path = joined(field(raw, "path"), "/");
    let protocol = match field(raw, "protocol") {
        None | Some(Json::Null) => String::new(),
        Some(p) => format!("{}://", show(p)),
    };
    let port = match field(raw, "port") {
        None | Some(Json::Null) => String::new(),
        Some(p) => format!(":{}", show(p)),
    };
    let enabled_query: Vec<String> = query
        .iter()
        .filter(|p| p.enabled)
        .map(|p| {
            if p.value.is_empty() {
                p.key.clone()
            } else {
                format!("{}={}", p.key, p.value)
            }
        })
        .collect();
    let path = if path.is_empty() {
        String::new()
    } else {
        format!("/{path}")
    };
    let query_text = if enabled_query.is_empty() {
        String::new()
    } else {
        format!("?{}", enabled_query.join("&"))
    };
    UrlParts {
        text: format!("{protocol}{host}{port}{path}{query_text}"),
        disabled,
    }
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;

    fn fixture() -> Value {
        let text = include_str!("../../../../migration/fixtures/import.json");
        serde_json::from_str(text).expect("import fixture")
    }

    fn kv(v: &Value) -> KeyValue {
        KeyValue {
            key: v["key"].as_str().unwrap().to_owned(),
            value: v["value"].as_str().unwrap().to_owned(),
            enabled: v["enabled"].as_bool().unwrap(),
        }
    }

    fn kvs(v: &Value) -> Vec<KeyValue> {
        v.as_array().unwrap().iter().map(kv).collect()
    }

    fn draft(v: &Value) -> HttpRequestDraft {
        let method = method_named(v["method"].as_str().unwrap()).unwrap();
        let auth = &v["auth"];
        let auth = match auth["type"].as_str().unwrap() {
            "bearer" => RequestAuth::Bearer {
                token: auth["token"].as_str().unwrap().into(),
            },
            "basic" => RequestAuth::Basic {
                username: auth["username"].as_str().unwrap().into(),
                password: auth["password"].as_str().unwrap().into(),
            },
            "apiKey" => RequestAuth::ApiKey {
                name: auth["name"].as_str().unwrap().into(),
                value: auth["value"].as_str().unwrap().into(),
                location: if auth["location"] == "query" {
                    ApiKeyLocation::Query
                } else {
                    ApiKeyLocation::Header
                },
            },
            _ => RequestAuth::None,
        };
        let body = &v["body"];
        let kind = match body["type"].as_str().unwrap() {
            "json" => BodyType::Json,
            "formData" => BodyType::FormData,
            "urlEncoded" => BodyType::UrlEncoded,
            "raw" => BodyType::Raw,
            _ => BodyType::None,
        };
        HttpRequestDraft {
            method,
            url: v["url"].as_str().unwrap().into(),
            params: kvs(&v["params"]),
            headers: kvs(&v["headers"]),
            auth,
            body: RequestBody {
                kind,
                text: body["text"].as_str().unwrap().into(),
                fields: kvs(&body["fields"]),
                graphql: None,
            },
            ..HttpRequestDraft::default()
        }
    }

    fn check(kind: &str, case: &Value, got: Result<ParsedImport, Failure>) {
        let input = case["input"].as_str().unwrap();
        if let Some(crash) = case.get("crash") {
            // Dart threw an error nobody catches; the port reports a failure instead.
            assert!(
                got.is_err(),
                "{kind} {input:?}: Dart crashed ({crash}), got {got:?}"
            );
            return;
        }
        if case["ok"] == false {
            let failure = got.expect_err(&format!("{kind} {input:?} should fail"));
            assert_eq!(
                failure.message(),
                case["failure"].as_str().unwrap(),
                "{input:?}"
            );
            return;
        }
        let got = got.unwrap_or_else(|f| panic!("{kind} {input:?}: {f}"));
        assert_eq!(
            got.name,
            case["name"].as_str().unwrap(),
            "{kind} name {input:?}"
        );
        let (graphql, skipped): (Vec<&str>, Vec<&str>) = case["skipped"]
            .as_array()
            .unwrap()
            .iter()
            .map(|s| s.as_str().unwrap())
            .partition(|s| s.starts_with("Body mode \"graphql\""));
        assert_eq!(got.skipped, skipped, "{kind} skipped {input:?}");
        let want = case["requests"].as_array().unwrap();
        assert_eq!(got.requests.len(), want.len(), "{kind} count {input:?}");
        for (g, w) in got.requests.iter().zip(want) {
            assert_eq!(
                g.name,
                w["name"].as_str().unwrap(),
                "{kind} request name {input:?}"
            );
            let mut ours = g.draft.clone();
            // Dart gave these an empty body.
            if graphql
                .iter()
                .any(|line| line.contains(&format!("in \"{}\"", g.name)))
            {
                assert_eq!(ours.body.kind, BodyType::Graphql, "{input:?}");
                ours.body = RequestBody::default();
            }
            assert_eq!(ours, draft(&w["draft"]), "{kind} draft {input:?}");
        }
    }

    #[test]
    fn curl_matches_dart() {
        // Dart misreads these; `combined_short_flags` has the right answers.
        const MISREAD: [&str; 2] = ["curl -sX POST https://a.test", "curl -kI https://a.test"];
        let all = fixture();
        for case in all["curl"].as_array().unwrap() {
            if MISREAD.contains(&case["input"].as_str().unwrap()) {
                continue;
            }
            check("curl", case, parse_curl(case["input"].as_str().unwrap()));
        }
    }

    /// Not as in Dart (BUGS.md B14).
    #[test]
    fn combined_short_flags() {
        let read = |input: &str| {
            let parsed = parse_curl(input).unwrap();
            let draft = parsed.requests[0].draft.clone();
            (draft, parsed.skipped)
        };
        for (input, method) in [
            ("curl -sX POST https://a.test", HttpMethod::Post),
            ("curl -sSLX PUT https://a.test", HttpMethod::Put),
            ("curl -sXDELETE https://a.test", HttpMethod::Delete),
            ("curl -kI https://a.test", HttpMethod::Head),
            ("curl -sI https://a.test", HttpMethod::Head),
        ] {
            let (draft, skipped) = read(input);
            assert_eq!(draft.method, method, "{input}");
            assert_eq!(draft.url, "https://a.test", "{input}");
            assert!(skipped.is_empty(), "{input}: {skipped:?}");
        }
        let (draft, _) = read("curl -sH 'X-A: b' -sd '{\"a\":1}' https://a.test");
        assert_eq!(draft.method, HttpMethod::Post);
        assert_eq!(draft.headers[0].key, "X-A");
        assert_eq!(draft.body.text, "{\"a\":1}");
        // An ignored option still takes its value, so it cannot become the URL.
        let (draft, skipped) = read("curl -sqo out.txt https://a.test");
        assert_eq!(draft.url, "https://a.test");
        assert_eq!(
            skipped,
            ["Option -q was ignored.", "Option -o was ignored."]
        );
        let missing = parse_curl("curl https://a.test -sX").unwrap_err();
        assert_eq!(missing.message(), "\"-X\" needs a value.");
    }

    #[test]
    fn postman_matches_dart() {
        let all = fixture();
        for case in all["postman"].as_array().unwrap() {
            check(
                "postman",
                case,
                parse_postman(case["input"].as_str().unwrap()),
            );
        }
    }

    /// Not as in Dart, which skips GraphQL bodies.
    #[test]
    fn postman_graphql_requests_are_imported() {
        let read = |variables: &str| {
            let source = format!(
                r#"{{"info":{{"name":"C","schema":"https://schema.getpostman.com/json/collection/v2.1.0/collection.json"}},
                "item":[{{"name":"A","request":{{"method":"GET","url":"u","body":{{"mode":"graphql",
                "graphql":{{"query":"query Q {{ a }}","variables":{variables}}}}}}}}}]}}"#
            );
            let parsed = parse_postman(&source).unwrap();
            assert!(parsed.skipped.is_empty(), "{:?}", parsed.skipped);
            parsed.requests[0].draft.clone()
        };
        let draft = read(r#""{ \"id\": 1 }""#);
        assert_eq!(draft.method, HttpMethod::Post);
        assert_eq!(draft.body.kind, BodyType::Graphql);
        assert_eq!(draft.body.text, "query Q { a }");
        assert_eq!(draft.body.graphql.unwrap().variables, r#"{ "id": 1 }"#);
        let variables = read(r#"{"id": 1}"#).body.graphql.unwrap().variables;
        assert_eq!(serde_json::from_str::<Value>(&variables).unwrap()["id"], 1);
        assert_eq!(read("null").body.graphql.unwrap().variables, "");
    }

    #[test]
    fn request_names_match_dart_uri() {
        let all = fixture();
        let mut wrong = Vec::new();
        for case in all["names"].as_array().unwrap() {
            let url = case["url"].as_str().unwrap();
            let got = name_for(HttpMethod::Get, url);
            let want = case["name"].as_str().unwrap();
            if got != want {
                wrong.push(format!("{url:?}: got {got:?}, Dart {want:?}"));
            }
        }
        assert!(
            wrong.is_empty(),
            "{} differ:\n{}",
            wrong.len(),
            wrong.join("\n")
        );
    }
}
