//! The part of Dart's `Uri.tryParse` that the cURL importer relies on: the host and the
//! normalized path (used to name an imported request), and whether the text parses at all.
//! Fixtures: `migration/fixtures/import.json` (`names`, ~800 URLs run through Dart).

use std::net::Ipv6Addr;
use std::str::FromStr;

use crate::request::is_dart_space;

pub(crate) struct UriParts {
    /// Lower case, or empty.
    pub scheme: String,
    pub has_user_info: bool,
    pub host: String,
    pub path: String,
}

fn is_unreserved(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '-' | '.' | '_' | '~')
}

fn is_sub_delim(c: char) -> bool {
    matches!(
        c,
        '!' | '$' | '&' | '\'' | '(' | ')' | '*' | '+' | ',' | ';' | '='
    )
}

fn escape(out: &mut String, c: char) {
    let mut buf = [0u8; 4];
    for b in c.encode_utf8(&mut buf).bytes() {
        out.push_str(&format!("%{b:02X}"));
    }
}

/// Re-writes `text` the way Dart normalizes a URI component: an escape of an unreserved
/// character is decoded, any other escape gets upper-case hex, a stray `%` becomes `%25`,
/// and a character the component does not allow is written as UTF-8 escapes.
fn normalize(text: &str, allowed: impl Fn(char) -> bool, lower: bool) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c == '%' {
            let digit = |at: usize| chars.get(at).and_then(|d| d.to_digit(16));
            if let (Some(h), Some(l)) = (digit(i + 1), digit(i + 2)) {
                let byte = (h * 16 + l) as u8;
                let decoded = byte as char;
                if byte < 0x80 && is_unreserved(decoded) {
                    out.push(if lower {
                        decoded.to_ascii_lowercase()
                    } else {
                        decoded
                    });
                } else {
                    out.push_str(&format!("%{byte:02X}"));
                }
                i += 3;
            } else {
                out.push_str("%25");
                i += 1;
            }
        } else if allowed(c) {
            out.push(if lower { c.to_ascii_lowercase() } else { c });
            i += 1;
        } else {
            escape(&mut out, c);
            i += 1;
        }
    }
    out
}

fn host_char(c: char) -> bool {
    is_unreserved(c) || is_sub_delim(c)
}

fn path_char(c: char) -> bool {
    is_unreserved(c) || is_sub_delim(c) || matches!(c, ':' | '@' | '/')
}

/// `int.parse` as Dart reads a port: whitespace around it, an optional sign, then decimal
/// digits or `0x` and hex digits. Overflow is not checked (Dart checks it later).
fn valid_port(text: &str) -> bool {
    if text.is_empty() {
        return true;
    }
    let t = text.trim_matches(is_dart_space);
    let t = t.strip_prefix(['+', '-']).unwrap_or(t);
    match t.strip_prefix("0x").or_else(|| t.strip_prefix("0X")) {
        Some(hex) => !hex.is_empty() && hex.chars().all(|c| c.is_ascii_hexdigit()),
        None => !t.is_empty() && t.chars().all(|c| c.is_ascii_digit()),
    }
}

fn valid_ipv6(inner: &str) -> bool {
    if let Some(rest) = inner.strip_prefix(['v', 'V']) {
        let Some((version, tail)) = rest.split_once('.') else {
            return false;
        };
        return !version.is_empty()
            && version.chars().all(|c| c.is_ascii_hexdigit())
            && !tail.is_empty()
            && tail
                .chars()
                .all(|c| is_unreserved(c) || is_sub_delim(c) || c == ':');
    }
    let address = match inner.split_once("%25") {
        Some((address, zone)) if !zone.is_empty() => address,
        _ => inner,
    };
    Ipv6Addr::from_str(address).is_ok()
}

/// Splits `host:port`, checks the port and returns the normalized host.
fn parse_host(host_port: &str) -> Option<String> {
    if let Some(rest) = host_port.strip_prefix('[') {
        let close = rest.find(']')?;
        let (inner, after) = (&rest[..close], &rest[close + 1..]);
        if !after.is_empty() && !valid_port(after.strip_prefix(':')?) {
            return None;
        }
        return valid_ipv6(inner).then(|| inner.to_ascii_lowercase());
    }
    let (host, port) = match host_port.rfind(':') {
        Some(at) => (&host_port[..at], &host_port[at + 1..]),
        None => (host_port, ""),
    };
    // A colon or bracket left in the host name is not allowed there.
    if host.contains([':', '[', ']']) {
        return None;
    }
    valid_port(port).then(|| normalize(host, host_char, true))
}

fn remove_dot_segments(path: &str) -> String {
    let mut output: Vec<&str> = Vec::new();
    let mut append_slash = false;
    for segment in path.split('/') {
        append_slash = false;
        match segment {
            ".." => {
                if !output.is_empty() && (output.len() != 1 || !output[0].is_empty()) {
                    output.pop();
                }
                append_slash = true;
            }
            "." => append_slash = true,
            other => output.push(other),
        }
    }
    if append_slash {
        output.push("");
    }
    output.join("/")
}

fn normalize_relative_path(path: &str) -> String {
    let mut output: Vec<&str> = Vec::new();
    let mut append_slash = false;
    for segment in path.split('/') {
        append_slash = false;
        match segment {
            ".." => {
                if output.last().is_some_and(|last| *last != "..") {
                    output.pop();
                } else {
                    output.push("..");
                }
                append_slash = true;
            }
            "." => append_slash = true,
            other => output.push(other),
        }
    }
    if output.is_empty() || (output.len() == 1 && output[0].is_empty()) {
        return "./".to_owned();
    }
    if append_slash || output.last() == Some(&"..") {
        output.push("");
    }
    output.join("/")
}

/// The scheme end, when `text` starts with `scheme:`.
fn scheme_end(text: &str) -> Option<usize> {
    let mut chars = text.char_indices();
    let (_, first) = chars.next()?;
    if !first.is_ascii_alphabetic() {
        return None;
    }
    for (i, c) in chars {
        if c == ':' {
            return Some(i);
        }
        if !(c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.')) {
            return None;
        }
    }
    None
}

/// `None` when Dart's `Uri.tryParse` would return null.
pub(crate) fn parse(text: &str) -> Option<UriParts> {
    let (scheme, rest) = match scheme_end(text) {
        Some(end) => (text[..end].to_ascii_lowercase(), &text[end + 1..]),
        None => (String::new(), text),
    };
    let has_scheme = !scheme.is_empty();
    // The query and fragment never matter here; a backslash in what comes before them is a slash.
    let core_end = rest.find(['?', '#']).unwrap_or(rest.len());
    let core = rest[..core_end].replace('\\', "/");

    let (authority, raw_path) = match core.strip_prefix("//") {
        Some(after) => {
            let end = after.find('/').unwrap_or(after.len());
            (Some(&after[..end]), &after[end..])
        }
        None => (None, core.as_str()),
    };

    let host = match authority {
        Some(auth) => {
            let host_port = match auth.split_once('@') {
                Some((user_info, after)) => {
                    if user_info.contains(['[', ']']) || after.contains('@') {
                        return None;
                    }
                    after
                }
                None => auth,
            };
            parse_host(host_port)?
        }
        None => String::new(),
    };

    let path = normalize(raw_path, path_char, false);
    let path = if has_scheme || authority.is_some() || path.starts_with('/') {
        remove_dot_segments(&path)
    } else {
        // A relative reference cannot have a colon in its first segment.
        if path.split('/').next().is_some_and(|s| s.contains(':')) {
            return None;
        }
        normalize_relative_path(&path)
    };
    Some(UriParts {
        has_user_info: authority.is_some_and(|a| a.contains('@')),
        scheme,
        host,
        path,
    })
}
