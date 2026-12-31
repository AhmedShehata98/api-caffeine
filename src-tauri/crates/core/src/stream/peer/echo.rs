//! The practice peer: it answers on this computer and sends every message back.

use std::sync::Arc;

use tokio::sync::mpsc;
use tokio::task::JoinSet;
use webrtc::data_channel::{DataChannel, DataChannelEvent};
use webrtc::peer_connection::{
    PeerConnection, PeerConnectionEventHandler, RTCIceGatheringState, RTCIceTransportPolicy,
    RTCSessionDescription,
};

use super::{GATHER_WAIT, connection};
use crate::stream::model::StreamIceServer;

struct Handler {
    gathered: mpsc::UnboundedSender<()>,
    channels: mpsc::UnboundedSender<Arc<dyn DataChannel>>,
}

#[async_trait::async_trait]
impl PeerConnectionEventHandler for Handler {
    async fn on_ice_gathering_state_change(&self, state: RTCIceGatheringState) {
        if state == RTCIceGatheringState::Complete {
            let _ = self.gathered.send(());
        }
    }

    async fn on_data_channel(&self, channel: Arc<dyn DataChannel>) {
        let _ = self.channels.send(channel);
    }
}

/// Stops when dropped.
pub struct Echo {
    _connection: Arc<dyn PeerConnection>,
    _serving: JoinSet<()>,
}

async fn send_back(channel: Arc<dyn DataChannel>) {
    while let Some(event) = channel.poll().await {
        if let DataChannelEvent::OnMessage(message) = event {
            let sent = if message.is_string {
                let text = String::from_utf8_lossy(&message.data);
                channel.try_send_text(&text).await
            } else {
                channel.try_send(message.data).await
            };
            // One that does not fit now is lost, as on a busy network.
            let _ = sent;
        }
    }
}

impl Echo {
    /// Answers `offer`. It uses the same servers, so a relay-only test can reach it.
    pub async fn answer(
        servers: &[StreamIceServer],
        offer: &str,
    ) -> Result<(Echo, String), String> {
        let (gathered, mut gathering) = mpsc::unbounded_channel();
        let (channels, mut opened) = mpsc::unbounded_channel();
        let failed = |error: webrtc::error::Error| format!("The practice peer failed: {error}");
        let handler = Arc::new(Handler { gathered, channels });
        let peer = connection(servers, RTCIceTransportPolicy::All, handler)
            .await
            .map_err(failed)?;
        let offer = RTCSessionDescription::offer(offer.to_owned()).map_err(failed)?;
        peer.set_remote_description(offer).await.map_err(failed)?;
        let answer = peer.create_answer(None).await.map_err(failed)?;
        peer.set_local_description(answer).await.map_err(failed)?;
        let _ = tokio::time::timeout(GATHER_WAIT, gathering.recv()).await;
        let answer = peer
            .local_description()
            .await
            .ok_or("The practice peer made no answer.")?;
        let mut serving = JoinSet::new();
        serving.spawn(async move {
            let mut echoes = JoinSet::new();
            while let Some(channel) = opened.recv().await {
                echoes.spawn(send_back(channel));
            }
        });
        let echo = Echo {
            _connection: peer,
            _serving: serving,
        };
        Ok((echo, answer.sdp))
    }
}
