//! Tells whether the machine can reach the internet. `navigator.onLine` only says a
//! network interface is up, so the app asks a server that answers with an empty 204.

use std::time::Duration;

use crate::http::{NetworkSettings, build_client};

/// Google's connectivity check: answers 204 with no body.
pub const PROBE_URL: &str = "https://www.google.com/generate_204";

/// A dead connection should not keep the status waiting as long as a request would.
const PROBE_TIMEOUT: Duration = Duration::from_secs(5);

/// True when `url` answers 204. Any error (offline, DNS, timeout, a captive portal
/// answering 200 or a redirect) means no internet. The user's proxy is used, as for requests.
pub async fn probe(url: &str, settings: &NetworkSettings) -> bool {
    let settings = NetworkSettings {
        timeout: settings.timeout.min(PROBE_TIMEOUT),
        ..settings.clone()
    };
    let Ok(client) = build_client(&settings, Some(settings.timeout)) else {
        return false;
    };
    match client.get(url).send().await {
        Ok(response) => response.status().as_u16() == 204,
        Err(_) => false,
    }
}

pub async fn has_internet(settings: &NetworkSettings) -> bool {
    probe(PROBE_URL, settings).await
}

#[cfg(test)]
mod tests {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    use super::*;

    fn settings() -> NetworkSettings {
        NetworkSettings {
            timeout: Duration::from_secs(2),
            follow_redirects: true,
            proxy_url: None,
        }
    }

    /// Serves one canned response on a local port and returns its address.
    async fn serve(response: &'static str) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buffer = [0u8; 1024];
            let _ = socket.read(&mut buffer).await;
            let _ = socket.write_all(response.as_bytes()).await;
        });
        format!("http://{address}/generate_204")
    }

    #[tokio::test]
    async fn a_204_answer_means_online() {
        let url = serve("HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n").await;
        assert!(probe(&url, &settings()).await);
    }

    #[tokio::test]
    async fn a_captive_portal_page_is_not_internet() {
        let url =
            serve("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nhi").await;
        assert!(!probe(&url, &settings()).await);
    }

    #[tokio::test]
    async fn a_refused_connection_means_offline() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        drop(listener);
        assert!(!probe(&format!("http://{address}/"), &settings()).await);
    }
}
