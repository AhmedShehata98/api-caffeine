# Tauri shell: layout, IPC, security, tests

## Layout

```
tauri/
├── package.json, src/            # web UI
│   ├── lib/ipc/                  # generated types + typed wrappers (only place using invoke)
│   └── modules/<name>/           # same names as the Flutter modules
└── src-tauri/
    ├── Cargo.toml                # workspace: the shell and crates/core
    ├── capabilities/
    ├── crates/core/              # ported logic, no tauri dependency
    └── src/{lib.rs, commands/}
```

Scaffold with `npm create tauri-app@latest`, then add the core crate.

## Commands

Keep wrappers thin: take input, call core, map the error. This example has the three things
most Flutter apps need: typed errors, progress and cancellation.

```rust
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, sync::Mutex};
use tauri::{ipc::Channel, State};
use tokio_util::sync::CancellationToken;

#[derive(Debug, thiserror::Error, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum AppError {
    #[error("{message}")]
    Network { message: String },
    #[error("cancelled")]
    Cancelled,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchInput {
    pub id: String,
    pub url: String,
}

#[derive(Clone, Serialize)]
#[serde(tag = "event", rename_all = "camelCase")]
pub enum FetchEvent {
    Started { status: u16 },
    Progress { received: usize },
}

#[derive(Default)]
pub struct InFlight(Mutex<HashMap<String, CancellationToken>>);

impl InFlight {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, CancellationToken>> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

#[tauri::command]
async fn fetch_start(
    input: FetchInput,
    on_event: Channel<FetchEvent>,
    client: State<'_, reqwest::Client>,
    in_flight: State<'_, InFlight>,
) -> Result<String, AppError> {
    let token = CancellationToken::new();
    in_flight.lock().insert(input.id.clone(), token.clone());
    let result = tokio::select! {
        _ = token.cancelled() => Err(AppError::Cancelled),
        done = download(&client, &input.url, &on_event) => done,
    };
    in_flight.lock().remove(&input.id);
    result
}

#[tauri::command]
fn fetch_cancel(id: String, in_flight: State<'_, InFlight>) {
    if let Some(token) = in_flight.lock().get(&id) {
        token.cancel();
    }
}

async fn download(
    client: &reqwest::Client,
    url: &str,
    on_event: &Channel<FetchEvent>,
) -> Result<String, AppError> {
    let network = |e: reqwest::Error| AppError::Network {
        message: e.to_string(),
    };
    let mut response = client.get(url).send().await.map_err(network)?;
    // `send` fails once the window is gone; that is no reason to fail the request.
    let _ = on_event.send(FetchEvent::Started {
        status: response.status().as_u16(),
    });
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(network)? {
        body.extend_from_slice(&chunk);
        let _ = on_event.send(FetchEvent::Progress {
            received: body.len(),
        });
    }
    Ok(String::from_utf8_lossy(&body).into_owned())
}

pub fn run() -> tauri::Result<()> {
    tauri::Builder::default()
        .manage(reqwest::Client::new())
        .manage(InFlight::default())
        .invoke_handler(tauri::generate_handler![fetch_start, fetch_cancel])
        .run(tauri::generate_context!())
}
```

Rules that cost the most time when missed:

- A command without `async` runs on the **main thread** and freezes the window. Make anything
  that does I/O `async`.
- An `async` command with borrowed arguments, including `State<'_, T>`, must return a `Result`.
- Commands written directly in `lib.rs` can't be `pub`; in a `commands` module they must be.
- JS arguments are camelCase, Rust parameters snake_case: `on_event` is `onEvent`. This covers
  top-level arguments only; struct fields need `rename_all`.
- `rename_all` on an enum renames variants, not the fields inside them. Add `rename_all_fields`
  for those.
- Commands must be listed in `generate_handler!`. A missing one fails at run time.
- JSON is slow for megabytes. Return `tauri::ipc::Response` for bytes, and keep large bodies in
  Rust, sending the view only the part it shows.
- Use `Channel` for streams and progress. Events are for small broadcasts.

For types, `tauri-specta` generates types and wrappers, but its v2 line has long been release
candidates: pin `tauri-specta` and `specta` to exact matching versions. `ts-rs` generates types
only and is the calmer choice.

## Permissions and CSP

A Flutter app's UI and native code are one trusted program. In Tauri the webview is the less
trusted side, so a rendering bug that injects script must not reach the disk.

- Capabilities in `src-tauri/capabilities/` cover **plugin and core** commands. Your own commands
  are callable from every window by default; with several windows, restrict them with
  `AppManifest::commands` in `build.rs`.
- Grant single permissions, not whole plugins. If Rust does the file and network work, the
  webview needs no `fs`, `http` or `shell` permission at all.
- Validate every argument in Rust: paths, URLs, ids, sizes. Never expose a general "run this
  command" or "read this path" function.
- Never leave `csp` as `null`. Start here and add only what's needed:
  `default-src 'self'; connect-src 'self' ipc: http://ipc.localhost; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'`
- `devCsp` can differ from `csp`, and dev serves from another origin, so a release build can break
  where `tauri dev` worked. Test the packaged app.
- Show untrusted HTML only in a sandboxed `iframe`. Flutter text widgets never ran scripts;
  `innerHTML` does.
- Secrets stay in Rust. Send the UI "is set", not the value, unless the user reveals it.

## Deep links and single instance

On Windows and Linux a link starts a second process. Register `tauri-plugin-single-instance`
**first**, with its `deep-link` feature, and handle both the cold start and the running case.
Treat link contents as untrusted. For OAuth use the system browser with PKCE, and keep the
redirect URL already registered with the provider.

## Tests

| Level | Tool | Covers |
|---|---|---|
| Core | `cargo test` in `crates/core` | Logic, fixtures, HTTP against a local mock server |
| Commands | `tauri::test` mock runtime | Argument names, managed state, error shape |
| UI | Vitest + `mockIPC` from `@tauri-apps/api/mocks` | Screens and states |
| End to end | WebdriverIO with `@wdio/tauri-service` | The real app; a few critical flows |

Prerequisites: WebView2 and MSVC build tools on Windows, Xcode tools on macOS, WebKitGTK 4.1
development packages on Linux. `npm run tauri info` reports what's missing.
