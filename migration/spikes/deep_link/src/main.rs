//! Spike: a second launch with an `api-caffeine-beta://` URL must reach the running instance.
//! Every event is appended to $SPIKE_OUT as one JSON line.
use std::io::Write;
use std::sync::OnceLock;
use std::time::Instant;

use serde_json::json;
use tauri::Manager;
use tauri_plugin_deep_link::DeepLinkExt;

static START: OnceLock<Instant> = OnceLock::new();

fn log(event: &str, detail: serde_json::Value) {
    let line = json!({ "pid": std::process::id(), "ms": START.get().map(|s| s.elapsed().as_millis()), "event": event, "detail": detail });
    if let Ok(path) = std::env::var("SPIKE_OUT") {
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(f, "{line}");
        }
    }
}

fn main() {
    START.set(Instant::now()).ok();
    log("start", json!({ "argv": std::env::args().skip(1).collect::<Vec<_>>() }));
    tauri::Builder::default()
        // Must be the first plugin. With the `deep-link` feature it forwards URLs from a second launch.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            log("single-instance-callback", json!({ "argv": argv }));
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.show();
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .setup(|app| {
            let urls: Vec<String> = app.deep_link().get_current()?.unwrap_or_default().iter().map(|u| u.to_string()).collect();
            log("cold-start-urls", json!(urls));
            app.deep_link().on_open_url(|event| {
                let urls: Vec<String> = event.urls().iter().map(|u| u.to_string()).collect();
                log("on-open-url", json!(urls));
            });
            log("ready", json!(null));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("run");
}
