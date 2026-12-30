//! Engine.IO 4 and Socket.IO 5 packets, as text.
//! https://socket.io/docs/v4/socket-io-protocol/

use serde_json::Value;

/// Between the packets of one long-polling body.
pub const SEPARATOR: char = '\u{1e}';

/// What the transport carries.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Engine<'a> {
    Open(&'a str),
    Close,
    Ping(&'a str),
    Pong(&'a str),
    Message(&'a str),
    Upgrade,
    Noop,
}

pub fn engine(packet: &str) -> Option<Engine<'_>> {
    let rest = packet.get(1..)?;
    Some(match packet.as_bytes().first()? {
        b'0' => Engine::Open(rest),
        b'1' => Engine::Close,
        b'2' => Engine::Ping(rest),
        b'3' => Engine::Pong(rest),
        b'4' => Engine::Message(rest),
        b'5' => Engine::Upgrade,
        b'6' => Engine::Noop,
        _ => return None,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Connect,
    Disconnect,
    Event,
    Ack,
    ConnectError,
    BinaryEvent,
    BinaryAck,
}

const KINDS: [Kind; 7] = [
    Kind::Connect,
    Kind::Disconnect,
    Kind::Event,
    Kind::Ack,
    Kind::ConnectError,
    Kind::BinaryEvent,
    Kind::BinaryAck,
];

/// A Socket.IO packet: the content of an Engine.IO message.
#[derive(Debug, Clone, PartialEq)]
pub struct Packet {
    pub kind: Kind,
    /// `/` when the packet names none.
    pub namespace: String,
    /// Asks for an acknowledgement, or answers one.
    pub id: Option<u64>,
    /// Binary frames that follow it.
    pub attachments: usize,
    pub data: Option<Value>,
}

fn digits(text: &str) -> usize {
    text.len() - text.trim_start_matches(|c: char| c.is_ascii_digit()).len()
}

impl Packet {
    pub fn new(kind: Kind, namespace: &str, data: Option<Value>) -> Packet {
        Packet {
            kind,
            namespace: namespace.to_owned(),
            id: None,
            attachments: 0,
            data,
        }
    }

    /// `None` when the text is not a packet.
    pub fn parse(text: &str) -> Option<Packet> {
        let first = text.chars().next()?.to_digit(10)?;
        let kind = *KINDS.get(first as usize)?;
        let mut rest = &text[1..];
        let mut attachments = 0;
        if matches!(kind, Kind::BinaryEvent | Kind::BinaryAck) {
            let (count, after) = rest.split_once('-')?;
            attachments = count.parse().ok()?;
            rest = after;
        }
        let mut namespace = "/";
        if rest.starts_with('/') {
            let (name, after) = rest.split_once(',').unwrap_or((rest, ""));
            namespace = name;
            rest = after;
        }
        let length = digits(rest);
        let id = match length {
            0 => None,
            _ => Some(rest[..length].parse().ok()?),
        };
        rest = &rest[length..];
        let data = match rest {
            "" => None,
            json => Some(serde_json::from_str(json).ok()?),
        };
        Some(Packet {
            kind,
            namespace: namespace.to_owned(),
            id,
            attachments,
            data,
        })
    }

    /// As an Engine.IO message, ready to send. Binary attachments are not written.
    pub fn encode(&self) -> String {
        let number = KINDS.iter().position(|k| *k == self.kind).unwrap_or(0);
        let mut text = format!("4{number}");
        if self.namespace != "/" {
            text.push_str(&self.namespace);
            text.push(',');
        }
        if let Some(id) = self.id {
            text.push_str(&id.to_string());
        }
        if let Some(data) = &self.data {
            text.push_str(&data.to_string());
        }
        text
    }

    /// The name of an event and what came with it.
    pub fn event(&self) -> Option<(&str, &[Value])> {
        let (name, args) = self.data.as_ref()?.as_array()?.split_first()?;
        Some((name.as_str()?, args))
    }
}

/// Arguments as they are read: one by itself, several as a list.
pub fn joined(args: &[Value]) -> String {
    match args {
        [] => String::new(),
        [one] => one.to_string(),
        many => Value::from(many).to_string(),
    }
}

/// The mark a server with connection state recovery adds after the arguments of an
/// event that asks for no acknowledgement.
pub fn offset(packet: &Packet) -> Option<&str> {
    let (_, args) = packet.event()?;
    packet.id.is_none().then(|| args.last()?.as_str()).flatten()
}

/// The first argument of an event: what a preview reads as the message. Those after
/// it go with it, such as a room or a recovery mark.
pub fn first_argument(packet: &str) -> Option<String> {
    let parsed = Packet::parse(packet.strip_prefix('4')?)?;
    let (_, args) = parsed.event()?;
    args.first().map(Value::to_string)
}

/// What a message packet as sent or received carries, without its envelope. `packet` is
/// the whole Engine.IO message, such as `42/chat,["hi",1]`. With `offsets`, the
/// server's recovery mark is left out.
pub fn content(packet: &str, offsets: bool) -> Option<String> {
    let parsed = Packet::parse(packet.strip_prefix('4')?)?;
    match parsed.kind {
        Kind::Event | Kind::BinaryEvent => {
            let (_, mut args) = parsed.event()?;
            if offsets && args.len() > 1 && offset(&parsed).is_some() {
                args = &args[..args.len() - 1];
            }
            Some(joined(args))
        }
        _ => parsed.data.as_ref()?.as_array().map(|args| joined(args)),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn packets_are_read_and_written_as_the_protocol_shows_them() {
        for (text, kind, namespace, id, data) in [
            ("0", Kind::Connect, "/", None, None),
            (
                r#"0/admin,{"sid":"a"}"#,
                Kind::Connect,
                "/admin",
                None,
                Some(json!({ "sid": "a" })),
            ),
            ("1/admin,", Kind::Disconnect, "/admin", None, None),
            (
                r#"2["hello",1]"#,
                Kind::Event,
                "/",
                None,
                Some(json!(["hello", 1])),
            ),
            (
                r#"2/admin,456["project:delete",123]"#,
                Kind::Event,
                "/admin",
                Some(456),
                Some(json!(["project:delete", 123])),
            ),
            (
                "3/admin,456[]",
                Kind::Ack,
                "/admin",
                Some(456),
                Some(json!([])),
            ),
            (
                r#"4{"message":"Not authorized"}"#,
                Kind::ConnectError,
                "/",
                None,
                Some(json!({ "message": "Not authorized" })),
            ),
        ] {
            let packet = Packet::parse(text).expect(text);
            assert_eq!(
                (
                    packet.kind,
                    packet.namespace.as_str(),
                    packet.id,
                    &packet.data
                ),
                (kind, namespace, id, &data),
                "{text}"
            );
        }
        let mut sent = Packet::new(Kind::Event, "/chat", Some(json!(["m", "x"])));
        sent.id = Some(7);
        assert_eq!(sent.encode(), r#"42/chat,7["m","x"]"#);
        assert_eq!(Packet::new(Kind::Connect, "/", None).encode(), "40");
    }

    #[test]
    fn binary_packets_say_how_many_frames_follow() {
        let packet = Packet::parse(r#"51-/a,["file",{"_placeholder":true,"num":0}]"#).unwrap();
        assert_eq!((packet.kind, packet.attachments), (Kind::BinaryEvent, 1));
        assert_eq!(packet.event().unwrap().0, "file");
    }

    #[test]
    fn content_is_the_arguments_alone() {
        assert_eq!(
            content(r#"42/a,5["m",{"t":1}]"#, false).unwrap(),
            r#"{"t":1}"#
        );
        assert_eq!(
            content(r#"42["m",1,"two"]"#, false).unwrap(),
            r#"[1,"two"]"#
        );
        assert_eq!(content(r#"43/a,5["ok"]"#, false).unwrap(), r#""ok""#);
        assert_eq!(content("42not json", false), None);
        assert_eq!(
            first_argument(r#"42["m",{"t":1},2]"#).unwrap(),
            r#"{"t":1}"#
        );
        assert_eq!(first_argument(r#"42["m"]"#), None);
        // The recovery mark is the server's, not part of the message.
        assert_eq!(
            content(r#"42["m",{"t":1},"Ab3"]"#, true).unwrap(),
            r#"{"t":1}"#
        );
        assert_eq!(content(r#"42["m","only"]"#, true).unwrap(), r#""only""#);
    }

    #[test]
    fn what_is_not_a_packet_is_refused() {
        for bad in ["", "9", "x", "2{", "5[]", "2/a,x"] {
            assert_eq!(Packet::parse(bad), None, "{bad}");
        }
        assert_eq!(engine(""), None);
        assert_eq!(engine("2probe"), Some(Engine::Ping("probe")));
    }
}
