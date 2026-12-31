//! The candidates, the tried pairs and the counters, from the connection's statistics.

use std::collections::HashMap;
use std::time::Instant;

use webrtc::peer_connection::{PeerConnection, RTCStatsReportEntry, StatsSelector};

use crate::stream::model::{StreamCandidate, StreamPair, StreamPairState, StreamPeer};

/// Pairs listed at most; more say nothing new.
const MAX_PAIRS: usize = 32;

pub async fn fill(shown: &mut StreamPeer, connection: &dyn PeerConnection) {
    let report = connection
        .get_stats(Instant::now(), StatsSelector::None)
        .await;
    let mut names = HashMap::new();
    let mut candidates = Vec::new();
    for entry in report.iter() {
        let (local, stats) = match entry {
            RTCStatsReportEntry::LocalCandidate(stats) => (true, stats),
            RTCStatsReportEntry::RemoteCandidate(stats) => (false, stats),
            _ => continue,
        };
        let address = stats.address.clone().unwrap_or_default();
        let candidate = StreamCandidate {
            local,
            kind: stats.candidate_type.to_string(),
            address: format!("{address}:{}", stats.port),
            protocol: stats.protocol.clone(),
        };
        names.insert(
            entry.id().to_owned(),
            format!("{} {}", candidate.kind, candidate.address),
        );
        candidates.push(candidate);
    }
    candidates
        .sort_by(|a, b| (!a.local, &a.kind, &a.address).cmp(&(!b.local, &b.kind, &b.address)));
    candidates.dedup();

    let mut pairs = Vec::new();
    let mut in_use = false;
    for entry in report.iter() {
        let RTCStatsReportEntry::IceCandidatePair(pair) = entry else {
            continue;
        };
        let state = format!("{:?}", pair.state);
        let state = match state.as_str() {
            "Succeeded" if pair.nominated && !in_use => {
                in_use = true;
                shown.rtt_ms = (pair.current_round_trip_time > 0.0)
                    .then_some(pair.current_round_trip_time * 1000.0);
                shown.bytes_sent = pair.bytes_sent;
                shown.bytes_received = pair.bytes_received;
                StreamPairState::InUse
            }
            "Succeeded" => StreamPairState::Works,
            "InProgress" => StreamPairState::Trying,
            "Failed" => StreamPairState::NoAnswer,
            _ => StreamPairState::NotTried,
        };
        let name = |id: &str| names.get(id).cloned().unwrap_or_else(|| "?".to_owned());
        pairs.push(StreamPair {
            local: name(&pair.local_candidate_id),
            remote: name(&pair.remote_candidate_id),
            state,
        });
    }
    pairs.sort_by_key(|pair| pair.state as u8);
    pairs.truncate(MAX_PAIRS);
    shown.candidates = candidates;
    shown.pairs = pairs;
}
