//! A saved or edited connection into the request to send, with the values to mask.

use std::collections::BTreeMap;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;

use super::llm::types::LlmApi;
use super::model::{
    StreamIceServer, StreamPayload, StreamProblem, StreamProblemReason as Reason, StreamVariables,
};
use super::problem::problem;
use super::ws_client::Outgoing;
use crate::mcp::model::is_credential_header;
use crate::request::{
    self, HttpMethod, HttpRequestDraft, PreparedRequest, RequestAuth, RequestBody,
};
use crate::variables::VariableResolver;

/// No `Debug`: both fields hold secrets.
#[derive(Clone)]
pub struct Prepared {
    pub request: PreparedRequest,
    /// Values that must not be shown.
    pub secrets: Vec<String>,
}

fn auth_value(auth: &mut RequestAuth) -> Option<(&'static str, &mut String)> {
    match auth {
        RequestAuth::None => None,
        RequestAuth::Bearer { token } => Some(("auth.token", token)),
        RequestAuth::Basic { password, .. } => Some(("auth.password", password)),
        RequestAuth::ApiKey { value, .. } => Some(("auth.value", value)),
    }
}

fn header_key(name: &str) -> String {
    format!("header.{}", name.trim().to_lowercase())
}

/// Puts the device's values into the listed fields that came empty.
fn fill(
    draft: &mut HttpRequestDraft,
    secret_keys: &[String],
    device: &BTreeMap<String, String>,
) -> Result<(), StreamProblem> {
    let value_for = |key: &str| {
        device
            .get(key)
            .filter(|v| !v.is_empty())
            .cloned()
            .ok_or_else(|| {
                let field = key.strip_prefix("header.").unwrap_or("Auth");
                problem(
                    Reason::MissingSecret,
                    format!("The value of {field} is not set on this device. Set it in Setup."),
                )
            })
    };
    if let Some((key, value)) = auth_value(&mut draft.auth)
        && value.is_empty()
        && secret_keys.iter().any(|k| k == key)
    {
        *value = value_for(key)?;
    }
    for row in draft.headers.iter_mut().filter(|r| r.enabled) {
        let key = header_key(&row.key);
        if row.value.is_empty() && secret_keys.contains(&key) {
            row.value = value_for(&key)?;
        }
    }
    Ok(())
}

/// The value, and the token after `Bearer` or `Basic`, which a server may echo alone.
fn remember(secrets: &mut Vec<String>, value: String) {
    if let Some((scheme, token)) = value.split_once(' ')
        && (scheme.eq_ignore_ascii_case("bearer") || scheme.eq_ignore_ascii_case("basic"))
    {
        secrets.push(token.trim().to_owned());
    }
    secrets.push(value);
}

fn secret_values(
    draft: &HttpRequestDraft,
    secret_keys: &[String],
    variables: &StreamVariables,
) -> Vec<String> {
    let resolver = VariableResolver::new(&variables.values);
    let mut secrets = secret_variables(variables);
    match &draft.auth {
        RequestAuth::None => {}
        RequestAuth::Bearer { token } => remember(&mut secrets, resolver.apply(token)),
        RequestAuth::Basic { username, password } => {
            let password = resolver.apply(password);
            let login = format!("{}:{password}", resolver.apply(username));
            secrets.push(STANDARD.encode(login));
            secrets.push(password);
        }
        RequestAuth::ApiKey { value, .. } => remember(&mut secrets, resolver.apply(value)),
    }
    for row in draft.headers.iter().filter(|r| r.enabled) {
        if is_credential_header(&row.key) || secret_keys.contains(&header_key(&row.key)) {
            remember(&mut secrets, resolver.apply(&row.value));
        }
    }
    secrets
}

/// Every name that has no value. Unlike a request, a stream checks all it sends.
fn undefined(draft: &HttpRequestDraft, variables: &StreamVariables) -> Vec<String> {
    let resolver = VariableResolver::new(&variables.values);
    let mut names: Vec<String> = Vec::new();
    for text in request::sent_texts(draft) {
        for name in resolver.resolve(text).unresolved {
            if !names.contains(&name) {
                names.push(name);
            }
        }
    }
    names
}

fn default_header(headers: &mut Vec<(String, String)>, name: &str, value: &str) {
    if !headers.iter().any(|(k, _)| k.eq_ignore_ascii_case(name)) {
        headers.push((name.to_owned(), value.to_owned()));
    }
}

/// The draft with the device's secrets in it, once every value it needs is there.
fn checked(
    draft: &HttpRequestDraft,
    secret_keys: &[String],
    device: &BTreeMap<String, String>,
    variables: &StreamVariables,
) -> Result<HttpRequestDraft, StreamProblem> {
    let mut draft = draft.clone();
    fill(&mut draft, secret_keys, device)?;
    if let Some(failure) = request::missing_secret_failure(&draft, &variables.missing_secrets) {
        return Err(problem(Reason::MissingSecret, failure.message()));
    }
    let names = undefined(&draft, variables);
    if !names.is_empty() {
        let names: Vec<String> = names.iter().map(|n| format!("{{{{{n}}}}}")).collect();
        return Err(problem(
            Reason::MissingVariable,
            format!("Undefined variable: {}.", names.join(", ")),
        ));
    }
    Ok(draft)
}

fn build(
    draft: &HttpRequestDraft,
    variables: &StreamVariables,
) -> Result<PreparedRequest, StreamProblem> {
    let request = request::prepare(draft, &variables.values)
        .map_err(|failure| problem(Reason::InvalidAddress, failure.message()))?;
    if !matches!(request.url.scheme(), "http" | "https") {
        return Err(problem(
            Reason::InvalidAddress,
            "Enter an http or https address.",
        ));
    }
    Ok(request)
}

/// An event stream.
pub fn prepare(
    draft: &HttpRequestDraft,
    secret_keys: &[String],
    device: &BTreeMap<String, String>,
    variables: &StreamVariables,
) -> Result<Prepared, StreamProblem> {
    let draft = checked(draft, secret_keys, device, variables)?;
    let mut request = build(&draft, variables)?;
    default_header(&mut request.headers, "Accept", "text/event-stream");
    // A compressed stream arrives in blocks, not message by message.
    default_header(&mut request.headers, "Accept-Encoding", "identity");
    Ok(Prepared {
        request,
        secrets: secret_values(&draft, secret_keys, variables),
    })
}

/// Where a question to a model goes, with its key and headers; the body is added by the
/// caller, as typed, so `{{…}}` in a message is never read as a variable.
pub fn prepare_llm(
    draft: &HttpRequestDraft,
    method: HttpMethod,
    api: LlmApi,
    secret_keys: &[String],
    device: &BTreeMap<String, String>,
    variables: &StreamVariables,
) -> Result<Prepared, StreamProblem> {
    // A key that stayed on this device only goes to the address it was saved for.
    let asks_device = secret_keys.iter().any(|key| device.contains_key(key));
    if asks_device && device.get(ORIGIN_KEY) != Some(&origin_of(&draft.url)) {
        let mut probe = draft.clone();
        if fill(&mut probe, secret_keys, &BTreeMap::new()).is_err() {
            return Err(problem(
                Reason::MissingSecret,
                format!(
                    "This connection now goes to {}. Enter the key again to use it there.",
                    origin_of(&draft.url)
                ),
            ));
        }
    }
    let mut draft = draft.clone();
    draft.method = method;
    draft.body = RequestBody::default();
    let draft = checked(&draft, secret_keys, device, variables)?;
    let mut request = build(&draft, variables)?;
    default_header(&mut request.headers, "Accept-Encoding", "identity");
    if api == LlmApi::AnthropicMessages {
        default_header(&mut request.headers, "anthropic-version", "2023-06-01");
    }
    Ok(Prepared {
        request,
        secrets: secret_values(&draft, secret_keys, variables),
    })
}

/// The device entry that says which address the stored key belongs to.
const ORIGIN_KEY: &str = "llm.origin";

/// Scheme, host and port of an address as typed. The UI's `originOf` does the same.
fn origin_of(url: &str) -> String {
    let url = url.trim();
    let scheme = url.find("://").map(|at| at + 3).filter(|end| {
        let name = &url[..end - 3];
        name.starts_with(|c: char| c.is_ascii_alphabetic())
            && name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "+.-".contains(c))
    });
    let start = scheme.unwrap_or(0);
    let end = url[start..]
        .find(['/', '?', '#'])
        .map_or(url.len(), |at| start + at);
    url[..end].to_lowercase()
}

/// The values of the secret variables, which must not be shown.
pub fn secret_variables(variables: &StreamVariables) -> Vec<String> {
    let resolver = VariableResolver::new(&variables.values);
    let mut secrets = Vec::new();
    for name in &variables.secret_names {
        if let Some(value) = variables.values.get(name) {
            remember(&mut secrets, resolver.apply(value));
        }
    }
    secrets
}

/// A message as it is sent, with its variables filled in, and the values to mask in it.
/// Bytes are sent as they are.
pub fn prepare_message(
    payload: &StreamPayload,
    variables: &StreamVariables,
) -> Result<(Outgoing, Vec<String>), StreamProblem> {
    let message = match payload {
        StreamPayload::Text { text } => Outgoing::Text(filled(text, variables)?),
        StreamPayload::Event { name, args, ack } => Outgoing::Event {
            name: filled(name, variables)?,
            args: args
                .iter()
                .enumerate()
                .map(|(index, arg)| {
                    serde_json::from_str(&filled(arg, variables)?).map_err(|_| {
                        let number = index + 1;
                        problem(
                            Reason::InvalidMessage,
                            format!("Argument {number} is not valid JSON."),
                        )
                    })
                })
                .collect::<Result<_, _>>()?,
            ack: *ack,
        },
        StreamPayload::Base64 { data } => Outgoing::Binary(
            STANDARD
                .decode(data.trim())
                .map_err(|_| problem(Reason::InvalidMessage, "The data is not valid Base64."))?,
        ),
    };
    Ok((message, secret_variables(variables)))
}

/// The text with its variables, all of which must have a value.
pub(super) fn filled(text: &str, variables: &StreamVariables) -> Result<String, StreamProblem> {
    let resolved = VariableResolver::new(&variables.values).resolve(text);
    let Some(name) = resolved.unresolved.first() else {
        return Ok(resolved.text);
    };
    Err(if variables.missing_secrets.contains(name) {
        problem(
            Reason::MissingSecret,
            format!("The secret {{{{{name}}}}} has no value on this device."),
        )
    } else {
        problem(
            Reason::MissingVariable,
            format!("Undefined variable: {{{{{name}}}}}."),
        )
    })
}

/// The POST that carries an offer. Its body is added by the session.
pub fn prepare_signaling(
    draft: &HttpRequestDraft,
    secret_keys: &[String],
    device: &BTreeMap<String, String>,
    variables: &StreamVariables,
) -> Result<Prepared, StreamProblem> {
    let mut draft = draft.clone();
    draft.body = RequestBody::default();
    draft.method = request::HttpMethod::Post;
    let draft = checked(&draft, secret_keys, device, variables)?;
    Ok(Prepared {
        request: build(&draft, variables)?,
        secrets: secret_values(&draft, secret_keys, variables),
    })
}

/// The ICE servers with their variables and the device's credentials filled in, and
/// the values to mask.
pub fn prepare_ice_servers(
    servers: &[StreamIceServer],
    device: &BTreeMap<String, String>,
    variables: &StreamVariables,
) -> Result<(Vec<StreamIceServer>, Vec<String>), StreamProblem> {
    let mut secrets = secret_variables(variables);
    let mut ready = Vec::new();
    for server in servers.iter().filter(|s| !s.url.trim().is_empty()) {
        let url = filled(server.url.trim(), variables)?;
        let scheme = url
            .split(':')
            .next()
            .unwrap_or_default()
            .to_ascii_lowercase();
        if !matches!(scheme.as_str(), "stun" | "turn") {
            let why = if scheme == "turns" || scheme == "stuns" {
                "TURN over TLS is not supported yet. Use a turn: address."
            } else {
                "A server address starts with stun: or turn:."
            };
            return Err(problem(Reason::InvalidAddress, why));
        }
        let username = filled(&server.username, variables)?;
        let mut credential = server.credential.clone();
        if credential.is_empty() && !username.is_empty() {
            let key = format!("ice.{}.credential", server.id);
            credential = device.get(&key).cloned().ok_or_else(|| {
                problem(
                    Reason::MissingSecret,
                    format!(
                        "The password for {url} is not set on this device. Set it under Set up."
                    ),
                )
            })?;
        }
        let credential = filled(&credential, variables)?;
        if !credential.is_empty() {
            secrets.push(credential.clone());
        }
        ready.push(StreamIceServer {
            id: server.id.clone(),
            url,
            username,
            credential,
        });
    }
    Ok((ready, secrets))
}

/// `ws://` as `http://` and `wss://` as `https://`, which is how a request is built.
fn over_http(url: &str) -> String {
    let url = url.trim();
    for (from, to) in [("ws://", "http://"), ("wss://", "https://")] {
        if url
            .get(..from.len())
            .is_some_and(|start| start.eq_ignore_ascii_case(from))
        {
            return format!("{to}{}", &url[from.len()..]);
        }
    }
    url.to_owned()
}

/// The handshake of a WebSocket. Its address comes back as `http` or `https`.
pub fn prepare_websocket(
    draft: &HttpRequestDraft,
    secret_keys: &[String],
    device: &BTreeMap<String, String>,
    variables: &StreamVariables,
) -> Result<Prepared, StreamProblem> {
    let mut draft = draft.clone();
    // Neither is sent, so neither may stop the connection.
    draft.body = RequestBody::default();
    let mut draft = checked(&draft, secret_keys, device, variables)?;
    // Only now, so that an address held in a variable is rewritten too.
    draft.url = over_http(&VariableResolver::new(&variables.values).apply(&draft.url));
    Ok(Prepared {
        request: build(&draft, variables)?,
        secrets: secret_values(&draft, secret_keys, variables),
    })
}
