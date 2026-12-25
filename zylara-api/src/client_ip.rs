//! Client IP resolution that does not trust arbitrary forwarding headers.
//!
//! Forwarding headers (`X-Forwarded-For`, `X-Real-IP`) are only honoured when
//! the TCP peer is inside an explicitly configured `TRUSTED_PROXY_CIDRS`
//! network. The right-most untrusted hop is returned, so a client cannot spoof
//! its way into a different rate-limit bucket by prepending a fake address.

use std::net::{IpAddr, SocketAddr};

use axum::http::HeaderMap;
use ipnet::IpNet;

fn normalize_ip(ip: IpAddr) -> IpAddr {
    match ip {
        IpAddr::V6(v6) => v6
            .to_ipv4_mapped()
            .map(IpAddr::V4)
            .unwrap_or(IpAddr::V6(v6)),
        v4 => v4,
    }
}

fn is_trusted(ip: IpAddr, trusted: &[IpNet]) -> bool {
    let ip = normalize_ip(ip);
    trusted.iter().any(|network| network.contains(&ip))
}

fn forwarded_hops(headers: &HeaderMap) -> Vec<IpAddr> {
    let mut hops = Vec::new();
    for value in headers.get_all("x-forwarded-for") {
        let Ok(raw) = value.to_str() else { continue };
        for part in raw.split(',') {
            if let Ok(ip) = part.trim().parse::<IpAddr>() {
                hops.push(normalize_ip(ip));
            }
        }
    }
    if hops.is_empty() {
        if let Some(ip) = headers
            .get("x-real-ip")
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.trim().parse::<IpAddr>().ok())
        {
            hops.push(normalize_ip(ip));
        }
    }
    hops
}

pub fn resolve_client_ip(
    headers: &HeaderMap,
    peer: SocketAddr,
    trusted_proxies: &[IpNet],
) -> String {
    let peer_ip = normalize_ip(peer.ip());
    if !is_trusted(peer_ip, trusted_proxies) {
        return peer_ip.to_string();
    }
    let hops = forwarded_hops(headers);
    // Walk from the proxy closest to us backwards; the first address that is
    // not itself a trusted proxy is the real client.
    for hop in hops.iter().rev() {
        if !is_trusted(*hop, trusted_proxies) {
            return hop.to_string();
        }
    }
    if let Some(first) = hops.first() {
        return first.to_string();
    }
    peer_ip.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    fn addr(ip: &str) -> SocketAddr {
        SocketAddr::new(ip.parse().unwrap(), 12345)
    }

    #[test]
    fn ignores_forwarded_headers_from_untrusted_peers() {
        let mut headers = HeaderMap::new();
        headers.insert("x-forwarded-for", HeaderValue::from_static("203.0.113.9"));
        let trusted: Vec<IpNet> = vec!["10.0.0.0/8".parse().unwrap()];
        assert_eq!(
            resolve_client_ip(&headers, addr("198.51.100.7"), &trusted),
            "198.51.100.7"
        );
    }

    #[test]
    fn takes_rightmost_untrusted_hop_behind_trusted_proxy() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-forwarded-for",
            HeaderValue::from_static("203.0.113.9, 198.51.100.7, 10.0.0.2"),
        );
        let trusted: Vec<IpNet> = vec!["10.0.0.0/8".parse().unwrap()];
        assert_eq!(
            resolve_client_ip(&headers, addr("10.0.0.5"), &trusted),
            "198.51.100.7"
        );
    }

    #[test]
    fn ignores_spoofed_prefix_added_by_client() {
        let mut headers = HeaderMap::new();
        headers.insert(
            "x-forwarded-for",
            HeaderValue::from_static("1.2.3.4, 198.51.100.7"),
        );
        let trusted: Vec<IpNet> = vec!["10.0.0.0/8".parse().unwrap()];
        assert_eq!(
            resolve_client_ip(&headers, addr("10.0.0.5"), &trusted),
            "198.51.100.7"
        );
    }
}
