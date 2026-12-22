//! Which URLs the app accepts from the OS and which it may open in a browser.

/// Schemes the app answers to: the beta build and the links that v2.0 made.
const APP_SCHEMES: [&str; 2] = ["api-caffeine-beta", "api-caffeine"];

/// True for `api-caffeine://...` and `api-caffeine-beta://...` links. Anything
/// else that reaches the app (a stray argument) is ignored.
pub fn is_app_link(url: &str) -> bool {
    APP_SCHEMES.iter().any(|scheme| {
        url.strip_prefix(scheme)
            .is_some_and(|rest| rest.starts_with("://"))
    })
}

/// What the webview may ask the OS to open: web pages only, and plain `http`
/// only for this machine (the local Supabase used in development).
pub fn is_safe_external(url: &str) -> bool {
    let Some((scheme, rest)) = url.split_once("://") else {
        return false;
    };
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
    if host.is_empty() || host.contains('@') {
        return false;
    }
    let host_only = host.rsplit_once(':').map_or(host, |(h, port)| {
        if port.chars().all(|c| c.is_ascii_digit()) {
            h
        } else {
            host
        }
    });
    match scheme {
        "https" => true,
        "http" => matches!(host_only, "127.0.0.1" | "localhost" | "[::1]"),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_links() {
        assert!(is_app_link("api-caffeine://invite/abc"));
        assert!(is_app_link("api-caffeine-beta://auth-callback?code=1"));
        assert!(!is_app_link("api-caffeinex://invite/abc"));
        assert!(!is_app_link("https://api-caffeine.com"));
        assert!(!is_app_link("--flag"));
    }

    #[test]
    fn external_urls() {
        assert!(is_safe_external(
            "https://github.com/login/oauth/authorize?x=1"
        ));
        assert!(is_safe_external("http://127.0.0.1:54321/auth/v1/authorize"));
        assert!(is_safe_external("http://localhost/x"));
        assert!(!is_safe_external("http://example.com"));
        assert!(!is_safe_external("file:///c:/windows/system32/calc.exe"));
        assert!(!is_safe_external("javascript:alert(1)"));
        assert!(!is_safe_external("https://user@evil.com"));
        assert!(!is_safe_external("https://"));
        assert!(!is_safe_external("calc.exe"));
    }
}
