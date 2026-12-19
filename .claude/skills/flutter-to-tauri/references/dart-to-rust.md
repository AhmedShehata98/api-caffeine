# Porting Dart logic to Rust

Contents: differences that compile and are wrong · HTTP defaults · language mapping · async,
cancellation and isolates · what not to copy

## Differences that compile and are wrong

Search the Dart source for each of these before porting. Make a fixture for every hit that
reaches users, storage or the network.

| Dart | Rust trap | Use |
|---|---|---|
| `a % b` is never negative | `-7 % 3` is `-1`; Dart gives `2` | `rem_euclid` |
| `int` wraps at 64 bits | Overflow panics in debug, wraps in release | `checked_*` or `wrapping_*`, chosen on purpose |
| `s.length`, `substring`, `[i]` and regex offsets count UTF-16 units | `len()` counts bytes; slicing inside a character panics | For limits, `encode_utf16().count()`. For offsets shared with the UI, pass UTF-16, since JS uses it too |
| `substring` can cut an emoji in half, and `jsonEncode` writes the half as `\ud83d` | A `String` can't hold half a pair; `from_utf16_lossy` turns it into `�` | Keep `Vec<u16>` where stored values must match, or agree a `change` that cuts at whole characters |
| `Map`/`Set` literals keep insertion order | `HashMap` order is random per run | `IndexMap`, or `BTreeMap` if sorted |
| `jsonEncode` keeps key order | `serde_json::Value` sorts keys | Enable `preserve_order` |
| `jsonEncode(1.0)` gives `1.0` | Survives in Rust, but becomes `1` after passing through JS | Send raw text when bytes matter |
| JSON integers above 2^53 | Fine in Rust, rounded silently in the webview | Send as strings |
| Null and absent keys can differ | `Option` merges them | `skip_serializing_if`, or `Option<Option<T>>` for PATCH bodies |
| `fromJson` with defaults and `as num` casts is lenient | serde coerces nothing: `1` is not a `String`, a missing field is an error | `#[serde(default)]` and custom deserializers where the app was lenient |
| `RegExp` supports lookaround and backreferences | The `regex` crate rejects them | `fancy-regex`, or rewrite. Backtracking on user input can be very slow |
| `DateTime.toIso8601String()` has no offset for local times | `chrono` adds one | Match the stored format exactly |
| `DateTime(2024, 1, 32)` rolls over | Constructors return `None` | Add durations explicitly |
| `double.toString()`, `toStringAsFixed` | Formatting differs (`1.0` prints as `1`) | Fixture every formatted number |
| `List.sort` isn't guaranteed stable | Rust's `sort` is stable | Usually an improvement; note it if order shows |
| `Uri.encodeComponent` vs `encodeQueryComponent` (space is `%20` vs `+`) | Each crate picks one | Fixture both; signed URLs break on this |
| `int.parse` accepts surrounding spaces and `0x` | `str::parse` rejects both | Trim and branch |
| `!`, `late` and uncaught exceptions reach an error handler | `unwrap` panics | Return errors; no `unwrap` on input |

## HTTP defaults (dio / dart:io to reqwest)

| | Dart | reqwest |
|---|---|---|
| Non-2xx status | dio throws unless `validateStatus` allows it | Not an error until `error_for_status()` |
| Redirect limit | 5 | 10 |
| Timeouts | Separate connect, send and receive | `timeout` covers the whole request; also set `connect_timeout` and `read_timeout` |
| Decompression | gzip is automatic | Needs crate features |
| Proxy | `HttpClient` reads environment variables | Can also read OS settings; call `no_proxy()` when the app says "Off" |
| Certificates | What dart:io trusts | Depends on TLS features. Test behind a corporate proxy |

Build one `reqwest::Client` per configuration and reuse it. Creating one per request throws
away the connection pool.

Make app-defined requests in Rust, not `fetch`. The webview enforces CORS and drops headers
such as `Host`, `Cookie` and `Origin`, which Dart never did.

## Language mapping

| Dart | Rust |
|---|---|
| `abstract interface class XRepository` | `trait XRepository: Send + Sync` |
| `Result<T>` with a sealed `Failure` | `Result<T, AppError>` with a `thiserror` enum |
| Sealed class or freezed union | `enum` with `match` |
| `copyWith` | Struct update syntax `..old`, or mutate an owned value |
| Nullable `T?` | `Option<T>` |
| Extension method | Free function or extension trait |
| Mixin, base class | Trait with default methods, or composition |
| Riverpod `Provider` wiring | Construct once in `setup`, store with `app.manage()` |
| `Notifier` state | Web store if only the view needs it; `Mutex`/`RwLock` in Rust if several windows or tasks do |
| `Stream<T>` | `impl Stream`, sent to the UI over a `Channel` |
| `Timer.periodic`, debounce | `tokio::time`. Keep UI debounces in the web code |

For async traits used as `dyn`, use the `async-trait` crate; native async traits aren't
dyn-compatible. If there will only ever be one implementation and tests don't need a fake,
skip the trait.

## Async, cancellation and isolates

- Dart runs without interruption between `await`s, and its code often relies on that. Tauri
  commands run in parallel. Look for check-then-act code (token refresh, "already saving"
  flags) and protect it with a lock held across the whole step. Use `tokio::sync::Mutex` if
  the guard must live across an `await`.
- `Isolate.run` and `compute` become `tokio::task::spawn_blocking`. Heavy work in a plain
  `async fn` stalls other tasks.
- A `CancelToken` becomes a `tokio_util::sync::CancellationToken` in managed state, by request
  id, with a `cancel` command. Dropping a JS promise cancels nothing in Rust.
- `Process.start`: use `tokio::process::Command` with `kill_on_drop(true)`. On Windows set
  `CREATE_NO_WINDOW` or a console flashes up, and end the whole process tree, since children
  can outlive their parent. `.cmd` shims such as `npx` need their full name.

## What not to copy

- One Rust file per Dart file. A Rust module can hold a type, its errors and its logic.
- `*.g.dart` and `*.freezed.dart`: derives replace them.
- `Arc<Mutex<_>>` around everything to imitate Dart references. Pass owned data in and results
  out; share only what's really shared.
- Provider graphs that exist for widget rebuilds.
