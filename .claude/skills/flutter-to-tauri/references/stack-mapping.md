# Package and platform mapping

`scripts/inventory.py` reads the Packages table to propose replacements, so keep its format:
package names in backticks in column one. "Where" says which side owns the job. These are
starting points; confirm that each is maintained before adding it.

## Packages

| Flutter package | Where | Replacement | Watch for |
|---|---|---|---|
| `flutter_riverpod`, `riverpod`, `hooks_riverpod`, `provider`, `flutter_bloc`, `bloc`, `get`, `mobx`, `flutter_mobx` | Web + Rust | Async state: TanStack Query. View state: Zustand, signals or stores. Shared app state: Rust `State` | Don't recreate every provider; most are dependency injection, which becomes plain constructors in Rust |
| `go_router`, `auto_route` | Web | The framework's router | Redirect guards, nested shells, state kept alive between tabs |
| `freezed`, `freezed_annotation`, `equatable` | Rust | `struct`/`enum` with derives | Unions become enums; check the JSON tag name (`runtimeType` by default) |
| `json_serializable`, `json_annotation` | Rust | `serde`, `serde_json` | Null vs absent keys, defaults, unknown enum values, key order |
| `build_runner`, `flutter_lints`, `lints`, `very_good_analysis` | Tooling | `cargo clippy`, `tsc`, ESLint | |
| `flutter_test`, `test`, `integration_test` | Tooling | `cargo test`, Vitest, WebdriverIO | Goldens can't be compared pixel by pixel |
| `mocktail`, `mockito` | Tooling | Trait fakes in Rust; `mockIPC` in web tests | |
| `dio`, `http`, `chopper`, `retrofit` | Rust | `reqwest` | Defaults differ for redirects, status errors, timeouts, proxies and gzip; see dart-to-rust.md |
| `web_socket_channel` | Rust | `tokio-tungstenite` | Reconnect logic is yours |
| `supabase_flutter`, `supabase` | Web | `@supabase/supabase-js` behind repository interfaces | No official Rust client. Give it a custom auth storage adapter; add the project's https and wss origins to the CSP |
| `firebase_core`, `firebase_auth`, `cloud_firestore` | Web | Firebase JS SDK | Popup sign-in is unreliable in webviews; use the system browser |
| `shared_preferences` | Rust | `tauri-plugin-store` or a JSON file | Existing values need importing |
| `flutter_secure_storage` | Rust | `keyring`, or `keyring-core` plus a platform store crate | Existing secrets need importing. Windows Credential Manager limits entry size. Stronghold needs a password and is not a drop-in |
| `hive`, `hive_flutter`, `hive_ce`, `isar`, `objectbox` | Rust | `rusqlite`, `sqlx` or `redb` | Dart-specific binary formats; export from a last Flutter release |
| `sqflite`, `sqflite_common_ffi`, `drift`, `sqlite3` | Rust | `rusqlite` or `sqlx` | The database file can be reused. Keep `user_version` and the migration chain |
| `path_provider` | Rust | `app.path()` | Different folders from Flutter; see data-cutover.md |
| `path` | Rust | `std::path` | |
| `file_picker`, `file_selector` | Rust | `tauri-plugin-dialog` | Returns paths; read files in Rust |
| `url_launcher` | Rust | `tauri-plugin-opener` | Allow only the schemes you need |
| `app_links`, `uni_links` | Rust | `tauri-plugin-deep-link` + `tauri-plugin-single-instance` | Register single-instance first, with its `deep-link` feature. macOS schemes only work from a bundled, installed app |
| `window_manager`, `bitsdojo_window`, `desktop_window` | Rust | Tauri window config and API; `tauri-plugin-window-state` | Custom title bars need a drag region and their own permissions |
| `desktop_multi_window` | Rust | `WebviewWindowBuilder` | Each window is a separate JS context; keep shared state in Rust |
| `tray_manager`, `system_tray` | Rust | `tauri::tray` | |
| `hotkey_manager` | Rust | `tauri-plugin-global-shortcut` | |
| `launch_at_startup` | Rust | `tauri-plugin-autostart` | |
| `local_notifier`, `flutter_local_notifications` | Rust | `tauri-plugin-notification` | |
| `auto_updater` | Rust | `tauri-plugin-updater` | Signatures are mandatory; losing the key ends updates |
| `package_info_plus`, `device_info_plus` | Rust | `app.package_info()`, `tauri-plugin-os` | |
| `connectivity_plus` | Web | `navigator.onLine` as a hint, real request errors as truth | |
| `logger`, `logging` | Rust | `tracing` or `tauri-plugin-log` | Keep the same redaction |
| `sentry_flutter` | Both | `sentry` crate and `@sentry/browser` | |
| `intl`, `flutter_localizations`, `easy_localization` | Web | `Intl` plus an ICU message library | ARB files use ICU syntax, so they can be converted |
| `crypto`, `pointycastle`, `cryptography`, `encrypt` | Rust | RustCrypto crates (`sha2`, `hmac`, `aes-gcm`) | Pin with known vectors; stored digests must still match |
| `uuid` | Rust | `uuid` | |
| `xml` | Rust | `quick-xml` or `roxmltree` | Whitespace and entity handling |
| `ffi`, `win32`, `flutter_rust_bridge` | Rust | Direct crates (`windows`, `objc2`) or the same Rust crate | Existing Rust is reusable as is |
| `flutter_svg`, `cached_network_image`, `cupertino_icons` | Web | Native browser support, an icon package | Remote images need `img-src` in the CSP |
| `google_fonts` | Web | Bundled font files with `@font-face` | |
| `re_editor`, `re_highlight`, `code_text_field`, `flutter_code_editor` | Web | CodeMirror 6 (Monaco if IDE features are needed) | Monaco is large and uses workers (`worker-src`). Test with your largest document |
| `multi_split_view`, `split_view` | Web | `react-resizable-panels` or the framework's equivalent | Import saved ratios |
| `fl_chart`, `syncfusion_flutter_charts` | Web | ECharts, uPlot or Recharts | |
| `mcp_dart` | Rust | `rmcp` (official Rust MCP SDK) | Confirm the protocol versions and transports you support |
| `flutter_animate`, `lottie`, `rive` | Web | CSS/WAAPI, `lottie-web`, Rive web runtime | |

## Platform features

| Flutter | Tauri |
|---|---|
| `MethodChannel` | `#[tauri::command]`, or a Tauri plugin for Swift/Kotlin code |
| `EventChannel` | `tauri::ipc::Channel` |
| `--dart-define` / `String.fromEnvironment` | `env!()`/`option_env!()` in Rust, `import.meta.env.VITE_*` in Vite. Both end up in the binary, so only public values |
| Flavors | `tauri build --config <file>` merges a config override |
| `assets:` | Bundler assets for the UI, `bundle.resources` for files Rust reads |
| `windows/`, `macos/`, `linux/` runners | The `bundle` section of `tauri.conf.json`. Read each runner for custom code first |
| Android, iOS | Supported by Tauri v2 with fewer plugins. Treat mobile as its own decision and spike it |

## When a package is unmapped

Find out what the app really uses from it (often one function), then choose in this order: a
web platform feature, an official Tauri plugin, a maintained crate, code you write. Record the
choice and reason in `DECISIONS.md`.
