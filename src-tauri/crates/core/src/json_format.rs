//! Pretty-prints JSON the way Dart's `JsonEncoder.withIndent('  ')` does after `jsonDecode`.
//! Port of `flutter/lib/modules/requests/services/json_formatter.dart`; fixtures:
//! `migration/fixtures/formatting.json`.
//!
//! The differences from `serde_json` are the point of writing it by hand: an integer that
//! fits 64 bits stays an integer, every other number is a double printed Dart's way
//! (`1e3` -> `1000.0`, `1e21` -> `1e+21`), `-0` is `0`, a repeated key keeps its first place
//! and its last value, and a lone surrogate is written as `\udXXX`.

/// Dart stops somewhere between 3,000 and 10,000 levels; this stays well inside our stack.
const MAX_DEPTH: usize = 4000;

#[derive(Debug)]
pub(crate) enum Json {
    Null,
    Bool(bool),
    Int(i64),
    Double(f64),
    Str(Vec<u16>),
    Array(Vec<Json>),
    Object(Vec<(Vec<u16>, Json)>),
}

struct Parser<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl<'a> Parser<'a> {
    fn skip_space(&mut self) {
        while matches!(self.bytes.get(self.at), Some(b' ' | b'\t' | b'\n' | b'\r')) {
            self.at += 1;
        }
    }

    fn eat(&mut self, byte: u8) -> Option<()> {
        (self.bytes.get(self.at) == Some(&byte)).then(|| self.at += 1)
    }

    fn literal(&mut self, word: &str) -> Option<()> {
        let end = self.at + word.len();
        (self.bytes.get(self.at..end)? == word.as_bytes()).then(|| self.at = end)
    }

    fn value(&mut self, depth: usize) -> Option<Json> {
        if depth > MAX_DEPTH {
            return None;
        }
        self.skip_space();
        match *self.bytes.get(self.at)? {
            b'{' => {
                self.at += 1;
                let mut members: Vec<(Vec<u16>, Json)> = Vec::new();
                self.skip_space();
                if self.eat(b'}').is_some() {
                    return Some(Json::Object(members));
                }
                loop {
                    self.skip_space();
                    let key = self.string()?;
                    self.skip_space();
                    self.eat(b':')?;
                    let value = self.value(depth + 1)?;
                    // A map: a repeated key keeps its first place and takes the last value.
                    match members.iter_mut().find(|(k, _)| *k == key) {
                        Some(slot) => slot.1 = value,
                        None => members.push((key, value)),
                    }
                    self.skip_space();
                    if self.eat(b',').is_some() {
                        continue;
                    }
                    self.eat(b'}')?;
                    return Some(Json::Object(members));
                }
            }
            b'[' => {
                self.at += 1;
                let mut items = Vec::new();
                self.skip_space();
                if self.eat(b']').is_some() {
                    return Some(Json::Array(items));
                }
                loop {
                    items.push(self.value(depth + 1)?);
                    self.skip_space();
                    if self.eat(b',').is_some() {
                        continue;
                    }
                    self.eat(b']')?;
                    return Some(Json::Array(items));
                }
            }
            b'"' => self.string().map(Json::Str),
            b't' => self.literal("true").map(|()| Json::Bool(true)),
            b'f' => self.literal("false").map(|()| Json::Bool(false)),
            b'n' => self.literal("null").map(|()| Json::Null),
            b'-' | b'0'..=b'9' => self.number(),
            _ => None,
        }
    }

    fn digits(&mut self) -> Option<()> {
        let start = self.at;
        while self.bytes.get(self.at).is_some_and(u8::is_ascii_digit) {
            self.at += 1;
        }
        (self.at > start).then_some(())
    }

    fn number(&mut self) -> Option<Json> {
        let start = self.at;
        self.eat(b'-');
        if self.eat(b'0').is_none() {
            if !matches!(self.bytes.get(self.at), Some(b'1'..=b'9')) {
                return None;
            }
            self.digits()?;
        }
        let mut is_double = false;
        if self.eat(b'.').is_some() {
            self.digits()?;
            is_double = true;
        }
        if matches!(self.bytes.get(self.at), Some(b'e' | b'E')) {
            self.at += 1;
            if matches!(self.bytes.get(self.at), Some(b'+' | b'-')) {
                self.at += 1;
            }
            self.digits()?;
            is_double = true;
        }
        let text = std::str::from_utf8(&self.bytes[start..self.at]).ok()?;
        if !is_double && let Ok(int) = text.parse::<i64>() {
            return Some(Json::Int(int));
        }
        text.parse::<f64>().ok().map(Json::Double)
    }

    fn hex4(&mut self) -> Option<u16> {
        let digits = self.bytes.get(self.at..self.at + 4)?;
        let text = std::str::from_utf8(digits).ok()?;
        if !text.bytes().all(|b| b.is_ascii_hexdigit()) {
            return None;
        }
        self.at += 4;
        u16::from_str_radix(text, 16).ok()
    }

    fn string(&mut self) -> Option<Vec<u16>> {
        self.eat(b'"')?;
        let mut out: Vec<u16> = Vec::new();
        loop {
            let byte = *self.bytes.get(self.at)?;
            match byte {
                b'"' => {
                    self.at += 1;
                    return Some(out);
                }
                0..=0x1f => return None,
                b'\\' => {
                    self.at += 1;
                    let escape = *self.bytes.get(self.at)?;
                    self.at += 1;
                    match escape {
                        b'"' => out.push(0x22),
                        b'\\' => out.push(0x5c),
                        b'/' => out.push(0x2f),
                        b'b' => out.push(0x08),
                        b'f' => out.push(0x0c),
                        b'n' => out.push(0x0a),
                        b'r' => out.push(0x0d),
                        b't' => out.push(0x09),
                        b'u' => out.push(self.hex4()?),
                        _ => return None,
                    }
                }
                _ => {
                    // The input is valid UTF-8 (it came from a `&str`), so take one char.
                    let rest = std::str::from_utf8(&self.bytes[self.at..]).ok()?;
                    let c = rest.chars().next()?;
                    let mut buf = [0u16; 2];
                    out.extend_from_slice(c.encode_utf16(&mut buf));
                    self.at += c.len_utf8();
                }
            }
        }
    }
}

/// Dart's `double.toString`: the shortest digits that read back the same, in plain form for
/// 1e-6 <= |x| < 1e21 and in scientific form (`1.5e-7`, `1e+21`) outside it.
pub(crate) fn dart_double(x: f64) -> String {
    if x == 0.0 {
        return if x.is_sign_negative() { "-0.0" } else { "0.0" }.into();
    }
    let scientific = format!("{:e}", x.abs());
    let (mantissa, exponent) = scientific.split_once('e').unwrap_or((&scientific, "0"));
    let exponent: i32 = exponent.parse().unwrap_or(0);
    let digits: String = mantissa.chars().filter(|c| *c != '.').collect();
    let sign = if x < 0.0 { "-" } else { "" };
    let body = if !(-7 < exponent && exponent < 21) {
        let (first, rest) = digits.split_at(1);
        let fraction = if rest.is_empty() {
            String::new()
        } else {
            format!(".{rest}")
        };
        let plus = if exponent > 0 { "+" } else { "" };
        format!("{first}{fraction}e{plus}{exponent}")
    } else if exponent >= 0 {
        let whole = exponent as usize + 1;
        if digits.len() <= whole {
            format!("{digits}{}.0", "0".repeat(whole - digits.len()))
        } else {
            format!("{}.{}", &digits[..whole], &digits[whole..])
        }
    } else {
        format!("0.{}{digits}", "0".repeat((-exponent - 1) as usize))
    };
    format!("{sign}{body}")
}

fn write_string(out: &mut String, units: &[u16]) {
    out.push('"');
    for unit in char::decode_utf16(units.iter().copied()) {
        match unit {
            Ok('"') => out.push_str("\\\""),
            Ok('\\') => out.push_str("\\\\"),
            Ok('\u{8}') => out.push_str("\\b"),
            Ok('\u{c}') => out.push_str("\\f"),
            Ok('\n') => out.push_str("\\n"),
            Ok('\r') => out.push_str("\\r"),
            Ok('\t') => out.push_str("\\t"),
            Ok(c) if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            Ok(c) => out.push(c),
            Err(lone) => out.push_str(&format!("\\u{:04x}", lone.unpaired_surrogate())),
        }
    }
    out.push('"');
}

fn write_value(out: &mut String, value: &Json, level: usize) -> Option<()> {
    let pad = |out: &mut String, level: usize| {
        out.push('\n');
        out.push_str(&"  ".repeat(level));
    };
    match value {
        Json::Null => out.push_str("null"),
        Json::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Json::Int(i) => out.push_str(&i.to_string()),
        // Dart refuses to encode infinity (an input like `1e309`).
        Json::Double(d) if !d.is_finite() => return None,
        Json::Double(d) => out.push_str(&dart_double(*d)),
        Json::Str(s) => write_string(out, s),
        Json::Array(items) if items.is_empty() => out.push_str("[]"),
        Json::Array(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                pad(out, level + 1);
                write_value(out, item, level + 1)?;
            }
            pad(out, level);
            out.push(']');
        }
        Json::Object(members) if members.is_empty() => out.push_str("{}"),
        Json::Object(members) => {
            out.push('{');
            for (i, (key, item)) in members.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                pad(out, level + 1);
                write_string(out, key);
                out.push_str(": ");
                write_value(out, item, level + 1)?;
            }
            pad(out, level);
            out.push('}');
        }
    }
    Some(())
}

/// Brackets nested deeper than this are handled on a thread with a bigger stack.
const SHALLOW: usize = 64;
const DEEP_STACK_BYTES: usize = 128 * 1024 * 1024;

fn nesting(body: &str) -> usize {
    let (mut level, mut deepest) = (0usize, 0usize);
    for b in body.bytes() {
        match b {
            b'[' | b'{' => {
                level += 1;
                deepest = deepest.max(level);
            }
            b']' | b'}' => level = level.saturating_sub(1),
            _ => {}
        }
    }
    deepest
}

/// Runs `work` on a thread with a large stack when the text nests deeply.
pub(crate) fn with_stack_for<T: Send>(
    body: &str,
    work: impl FnOnce() -> Option<T> + Send,
) -> Option<T> {
    if nesting(body) <= SHALLOW {
        return work();
    }
    std::thread::scope(|scope| {
        std::thread::Builder::new()
            .stack_size(DEEP_STACK_BYTES)
            .spawn_scoped(scope, work)
            .ok()?
            .join()
            .ok()?
    })
}

/// `None` when the text is not JSON (or is one Dart cannot encode back).
pub fn pretty_print_json(body: &str) -> Option<String> {
    with_stack_for(body, || format_json(body))
}

/// Reads one JSON document the way Dart's `jsonDecode` does; `None` when it is not valid.
pub(crate) fn parse_json(body: &str) -> Option<Json> {
    let mut parser = Parser {
        bytes: body.as_bytes(),
        at: 0,
    };
    let value = parser.value(0)?;
    parser.skip_space();
    (parser.at == body.len()).then_some(value)
}

/// Prints a value built in code the way `pretty_print_json` prints parsed text.
pub(crate) fn print_json(value: &Json) -> Option<String> {
    let mut out = String::new();
    write_value(&mut out, value, 0)?;
    Some(out)
}

fn format_json(body: &str) -> Option<String> {
    let value = parse_json(body)?;
    let mut out = String::with_capacity(body.len() * 2);
    write_value(&mut out, &value, 0)?;
    Some(out)
}

/// The text starts (after whitespace) with `{` or `[`.
pub fn looks_like_json(body: &str) -> bool {
    body.trim_start_matches(crate::request::is_dart_space)
        .starts_with(['{', '['])
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;

    fn fixture() -> Value {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../migration/fixtures/formatting.json");
        serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap()
    }

    #[test]
    fn pretty_json_matches_dart() {
        let fixture = fixture();
        let cases = fixture["prettyJson"].as_array().unwrap();
        assert!(cases.len() > 90);
        for case in cases {
            let input = case["input"].as_str().unwrap();
            // Dart threw for these; we return None (migration/BUGS.md B8).
            let expected = if case["threw"].is_string() {
                None
            } else {
                case["output"].as_str().map(str::to_owned)
            };
            assert_eq!(pretty_print_json(input), expected, "{input:?}");
            assert_eq!(
                looks_like_json(input),
                case["looksLikeJson"].as_bool().unwrap(),
                "{input:?}"
            );
        }
    }

    #[test]
    fn deep_nesting_is_handled_like_dart() {
        for case in fixture()["deep"].as_array().unwrap() {
            let depth = case["depth"].as_u64().unwrap() as usize;
            if depth > 3000 && depth < 10000 {
                continue;
            }
            let text = format!("{}{}", "[".repeat(depth), "]".repeat(depth));
            let out = pretty_print_json(&text);
            assert_eq!(
                out.is_some(),
                case["ok"].as_bool().unwrap(),
                "depth {depth}"
            );
            if let Some(out) = out {
                assert_eq!(
                    out.len() as u64,
                    case["length"].as_u64().unwrap(),
                    "depth {depth}"
                );
            }
        }
    }
}
