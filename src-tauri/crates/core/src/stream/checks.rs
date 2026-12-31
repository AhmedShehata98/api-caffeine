//! Pass or fail on what a session received (FR-90).
//!
//! When messages came is counted as they arrive, so dropped rows change nothing.
//! What they said is read again from the kept rows when the checks change.

use serde_json::Value;

use super::model::{StreamCheck, StreamCheckResult, StreamCheckRule, StreamCheckState};
use super::path::Path;

/// The most checks a connection may have.
pub const MAX_CHECKS: usize = 20;

/// When the received messages came, in ms since the session began.
#[derive(Debug, Default)]
pub struct Arrivals {
    first: Option<u64>,
    last: u64,
    longest_gap: u64,
}

impl Arrivals {
    pub fn add(&mut self, at: u64) {
        self.first.get_or_insert(at);
        self.longest_gap = self.longest_gap.max(at.saturating_sub(self.last));
        self.last = at;
    }
}

/// What one check has seen of the content.
enum Seen {
    /// The rule is about time only.
    Nothing,
    /// The first message that matched. `path` is `None` when it could not be read.
    Match {
        path: Option<Path>,
        at: Option<u64>,
    },
    Json {
        read: u64,
        bad: u64,
    },
}

#[derive(Default)]
pub struct Checks {
    list: Vec<(StreamCheck, Seen)>,
}

/// An empty path means the whole message; any other reads its JSON.
fn matches(path: &Path, whole: bool, equals: &str, content: &str) -> bool {
    if whole {
        return content == equals;
    }
    let Ok(value) = serde_json::from_str::<Value>(content) else {
        return false;
    };
    match path.read(&value) {
        Some(Value::String(found)) => found == equals,
        Some(found) => serde_json::from_str::<Value>(equals).is_ok_and(|wanted| *found == wanted),
        None => false,
    }
}

/// `850 ms`, or `2.4 s` from a second on.
fn duration(ms: u64) -> String {
    if ms < 1000 {
        format!("{ms} ms")
    } else {
        format!("{}.{} s", ms / 1000, ms % 1000 / 100)
    }
}

impl Checks {
    pub fn new(checks: Vec<StreamCheck>) -> Checks {
        let list = checks
            .into_iter()
            .map(|check| {
                let seen = match &check.rule {
                    StreamCheckRule::Match { path, .. } => Seen::Match {
                        path: Path::parse(if path.trim().is_empty() { "$" } else { path }),
                        at: None,
                    },
                    StreamCheckRule::Json => Seen::Json { read: 0, bad: 0 },
                    StreamCheckRule::FirstMessage { .. } | StreamCheckRule::Silence { .. } => {
                        Seen::Nothing
                    }
                };
                (check, seen)
            })
            .collect();
        Checks { list }
    }

    pub fn same(&self, checks: &[StreamCheck]) -> bool {
        self.list.iter().map(|(check, _)| check).eq(checks)
    }

    /// Whether any check needs what the messages say.
    pub fn reads(&self) -> bool {
        self.list
            .iter()
            .any(|(_, seen)| !matches!(seen, Seen::Nothing))
    }

    /// A received message. `marker` says it only ends a stream, and is not data.
    pub fn read(&mut self, at_ms: u64, content: &str, marker: bool) {
        let mut json = None;
        for (check, seen) in &mut self.list {
            match (seen, &check.rule) {
                (
                    Seen::Match {
                        path: Some(path),
                        at: found @ None,
                    },
                    StreamCheckRule::Match {
                        path: text, equals, ..
                    },
                ) if matches(path, text.trim().is_empty(), equals, content) => {
                    *found = Some(at_ms);
                }
                (Seen::Json { read, bad }, _) if !marker => {
                    let valid = *json.get_or_insert_with(|| {
                        serde_json::from_str::<serde::de::IgnoredAny>(content).is_ok()
                    });
                    *read += 1;
                    *bad += u64::from(!valid);
                }
                _ => {}
            }
        }
    }

    /// The results at `end`: now while the session is live, else when it ended.
    pub fn results(&self, arrivals: &Arrivals, end: u64, live: bool) -> Vec<StreamCheckResult> {
        use StreamCheckState::{Failed, Passed, Waiting};

        // A deadline is missed once it has passed, or nothing more can come.
        let late = |within: u64| !live || end > within;
        self.list
            .iter()
            .map(|(check, seen)| {
                let (state, note) = match (&check.rule, seen) {
                    (StreamCheckRule::FirstMessage { within_ms }, _) => match arrivals.first {
                        Some(at) if at <= u64::from(*within_ms) => {
                            (Passed, format!("Came after {}", duration(at)))
                        }
                        Some(at) => (Failed, format!("Came after {}", duration(at))),
                        None if late(u64::from(*within_ms)) => (Failed, "No message came".into()),
                        None => (Waiting, "No message yet".into()),
                    },
                    (StreamCheckRule::Silence { max_ms }, _) => {
                        let longest = arrivals.longest_gap.max(end.saturating_sub(arrivals.last));
                        let note = format!("Longest silence {}", duration(longest));
                        if longest > u64::from(*max_ms) {
                            (Failed, note)
                        } else if arrivals.first.is_none() {
                            (Waiting, "No message yet".into())
                        } else {
                            (Passed, note)
                        }
                    }
                    (StreamCheckRule::Match { within_ms, .. }, Seen::Match { path, at }) => {
                        let within = u64::from(*within_ms);
                        match (path, at) {
                            (None, _) => (Failed, "This is not a field path".into()),
                            (_, Some(at)) if *at <= within => {
                                (Passed, format!("Matched after {}", duration(*at)))
                            }
                            (_, Some(at)) => (Failed, format!("Matched after {}", duration(*at))),
                            (_, None) if late(within) => (Failed, "No message matched".into()),
                            _ => (Waiting, "No match yet".into()),
                        }
                    }
                    (StreamCheckRule::Json, Seen::Json { read, bad }) => match (read, bad) {
                        (0, _) => (Waiting, "No message yet".into()),
                        (_, 0) => (Passed, format!("{read} checked")),
                        _ => (Failed, format!("{bad} of {read} are not JSON")),
                    },
                    // `new` gives every content rule its own `Seen`.
                    _ => (Waiting, String::new()),
                };
                StreamCheckResult {
                    id: check.id.clone(),
                    state,
                    note,
                }
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use StreamCheckState::{Failed, Passed, Waiting};

    fn check(rule: StreamCheckRule) -> Checks {
        Checks::new(vec![StreamCheck {
            id: "a".into(),
            rule,
        }])
    }

    fn state(checks: &Checks, arrivals: &Arrivals, end: u64, live: bool) -> StreamCheckState {
        checks.results(arrivals, end, live)[0].state
    }

    fn at(times: &[u64]) -> Arrivals {
        let mut arrivals = Arrivals::default();
        for &time in times {
            arrivals.add(time);
        }
        arrivals
    }

    #[test]
    fn the_first_message_has_a_deadline() {
        let checks = check(StreamCheckRule::FirstMessage { within_ms: 1000 });
        assert_eq!(state(&checks, &at(&[]), 500, true), Waiting);
        assert_eq!(state(&checks, &at(&[]), 1500, true), Failed);
        assert_eq!(state(&checks, &at(&[]), 500, false), Failed);
        assert_eq!(state(&checks, &at(&[900]), 5000, true), Passed);
        assert_eq!(state(&checks, &at(&[1200]), 5000, true), Failed);
    }

    #[test]
    fn silence_counts_the_gaps_and_the_time_since_the_last_message() {
        let checks = check(StreamCheckRule::Silence { max_ms: 3000 });
        assert_eq!(state(&checks, &at(&[]), 2000, true), Waiting);
        assert_eq!(state(&checks, &at(&[1000, 2000]), 4000, true), Passed);
        assert_eq!(state(&checks, &at(&[1000, 5000]), 5100, true), Failed);
        let results = checks.results(&at(&[1000]), 5100, true);
        assert_eq!(results[0].note, "Longest silence 4.1 s");
        assert_eq!(results[0].state, Failed);
    }

    #[test]
    fn a_match_reads_a_path_or_the_whole_message() {
        let rule = |path: &str, equals: &str| StreamCheckRule::Match {
            path: path.into(),
            equals: equals.into(),
            within_ms: 2000,
        };
        let mut ready = check(rule("$.type", "ready"));
        ready.read(100, r#"{"type":"wait"}"#, false);
        assert_eq!(state(&ready, &at(&[100]), 200, true), Waiting);
        assert_eq!(state(&ready, &at(&[100]), 2100, true), Failed);
        ready.read(300, r#"{"type":"ready"}"#, false);
        assert_eq!(state(&ready, &at(&[100]), 9000, false), Passed);

        let mut number = check(rule("$.n", "3"));
        number.read(100, r#"{"n":3}"#, false);
        assert_eq!(state(&number, &at(&[100]), 200, true), Passed);

        let mut done = check(rule("", "[DONE]"));
        done.read(100, "[DONE]", true);
        assert_eq!(state(&done, &at(&[100]), 200, true), Passed);

        let wrong = check(rule("type", "ready"));
        assert_eq!(state(&wrong, &at(&[]), 1, true), Failed);
    }

    #[test]
    fn every_message_is_json_except_the_end_marker() {
        let mut checks = check(StreamCheckRule::Json);
        assert_eq!(state(&checks, &at(&[]), 1, true), Waiting);
        checks.read(1, "{}", false);
        checks.read(2, "[DONE]", true);
        assert_eq!(state(&checks, &at(&[1]), 3, true), Passed);
        checks.read(4, "hello", false);
        let result = &checks.results(&at(&[1, 4]), 5, true)[0];
        assert_eq!(result.state, Failed);
        assert_eq!(result.note, "1 of 2 are not JSON");
    }
}
