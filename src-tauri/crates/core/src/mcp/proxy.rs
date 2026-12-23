//! Which proxy a server URL goes through. Ports `resolveMcpProxy`: the Settings
//! proxy wins, `NO_PROXY` applies to both, loopback is always direct.

use std::collections::BTreeMap;
use std::net::IpAddr;

use url::Url;

use super::error::McpError;

fn address(host: &str) -> Option<IpAddr> {
    host.trim_start_matches('[')
        .trim_end_matches(']')
        .parse()
        .ok()
}

fn host_of(url: &Url) -> String {
    let host = url.host_str().unwrap_or_default().to_lowercase();
    host.strip_suffix('.').unwrap_or(&host).to_owned()
}

fn in_network(address: IpAddr, network: IpAddr, bits: u32) -> bool {
    match (address, network) {
        (IpAddr::V4(a), IpAddr::V4(n)) => {
            bits <= 32 && u32::from(a).checked_shr(32 - bits) == u32::from(n).checked_shr(32 - bits)
        }
        (IpAddr::V6(a), IpAddr::V6(n)) => {
            bits <= 128
                && u128::from(a).checked_shr(128 - bits) == u128::from(n).checked_shr(128 - bits)
        }
        _ => false,
    }
}

fn bypasses(target: &Url, entry: &str) -> bool {
    if entry.is_empty() {
        return false;
    }
    if entry == "*" {
        return true;
    }
    let host = host_of(target);
    let target_address = address(&host);
    if address(entry).is_some_and(|literal| Some(literal) == target_address) {
        return true;
    }
    if let Some((network, bits)) = entry.split_once('/') {
        return match (address(network), target_address, bits.parse::<u32>()) {
            (Some(network), Some(address), Ok(bits)) => in_network(address, network, bits),
            _ => false,
        };
    }
    // `host`, `host:port` or `[v6]:port`.
    let (name, port) = match entry.rsplit_once(':') {
        Some((name, port)) if !name.contains(':') || name.ends_with(']') => match port.parse() {
            Ok(port) => (name, Some(port)),
            Err(_) if port.is_empty() => (name, None),
            Err(_) => return false,
        },
        _ => (entry, None),
    };
    // Port 80 is the default of the `http://` Dart parses the entry with.
    if port.is_some_and(|port: u16| port != 80 && Some(port) != target.port_or_known_default()) {
        return false;
    }
    let domain = name.to_lowercase();
    let domain = domain.strip_prefix('*').unwrap_or(&domain);
    let domain = domain.strip_prefix('.').unwrap_or(domain);
    let domain = domain.strip_suffix('.').unwrap_or(domain);
    !domain.is_empty() && (host == domain || host.ends_with(&format!(".{domain}")))
}

/// `None` is a direct connection.
pub fn resolve(
    target: &Url,
    settings: Option<&str>,
    environment: &BTreeMap<String, String>,
) -> Result<Option<Url>, McpError> {
    let variable = |name: &str| {
        let get = |name: &str| environment.get(name).map(|v| v.trim());
        get(&name.to_lowercase())
            .filter(|v| !v.is_empty())
            .or_else(|| get(name))
    };
    let host = host_of(target);
    if host == "localhost" || address(&host).is_some_and(|a| a.is_loopback()) {
        return Ok(None);
    }
    let no_proxy = variable("NO_PROXY").unwrap_or_default();
    if no_proxy
        .split(',')
        .any(|entry| bypasses(target, entry.trim()))
    {
        return Ok(None);
    }
    let raw = settings
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            variable(if target.scheme() == "https" {
                "HTTPS_PROXY"
            } else {
                "HTTP_PROXY"
            })
        });
    let Some(raw) = raw.filter(|r| !r.is_empty()) else {
        return Ok(None);
    };
    match Url::parse(raw) {
        Ok(proxy)
            if matches!(proxy.scheme(), "http" | "https")
                && proxy.host_str().is_some_and(|h| !h.is_empty()) =>
        {
            Ok(Some(proxy))
        }
        _ => Err(McpError::invalid(
            "Configure an HTTP(S) proxy URL with a host.",
        )),
    }
}
