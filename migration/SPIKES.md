# Slice 2: risk spikes

Run 2026-12-19 on Windows 11 (WebView2 159). Code is in `migration/spikes/`, standalone, outside `tauri/`. Each spike answers one question that could change the plan. **Only Windows was run here**; macOS and Linux results are written as "not run".

| # | Question | Result |
|---|---|---|
| 1 | Can reqwest behave like Dio? | **Go, with a custom redirect loop and three decisions for you.** 61 of 62 scenarios match; the 62nd differs only in an error label |
| 2 | Does a 5 MB JSON response stay usable? | **Go.** About 0.3 s from Rust to a painted editor, 60 fps scrolling |
| 3 | Can we always kill a server's whole process tree? | **Go on Windows** (5 of 5 tests). Unix not run; one open question |
| 4 | Does a deep link reach the running app? | **Go for forwarding on Windows.** Registration, macOS, Linux and the real GitHub sign-in are not tested |
| 5 | Can the new app read v2.0's secrets? | **Go on Windows.** Decrypts a real v2.0 profile; macOS and Linux readers not tested |

## 1. HTTP fidelity (reqwest 0.13.5 vs Dio over dart:io)

`migration/spikes/http/`: a Node echo server (also usable as a proxy), 62 scenarios in `scenarios.json`, a Dio client built like `lib/core/network/dio_provider.dart`, a reqwest client, and `compare.py`. Raw results: `migration/spikes/results/`.

| Run | Scenarios that differ |
|---|---|
| reqwest with its defaults | **43 of 62** |
| reqwest set up as below | **1 of 62** (non-ASCII header value: both reject it, the error label differs) |

What Dio really does, found by running it (reqwest differs in each):

| Behaviour | Dio / dart:io | reqwest default | Port |
|---|---|---|---|
| Redirects | GET and HEAD follow 301/302/303/307/308. POST follows **only 303**, and becomes GET (it keeps `Content-Type`). PUT, PATCH, DELETE and POST with 301/302/307/308 are **not followed**: the 3xx is returned | Follows all, rewrites POST to GET on 301/302 | Manual redirect loop with these rules |
| Redirect limit | 5. The 6th is an error, "Redirect limit exceeded" | 10 | 5, same error |
| Redirect with no `Location` | An error | Returns the 3xx | Error |
| Redirect headers | Same host keeps every header. A different host drops `Authorization` and `Cookie` only | Drops more, adds `Referer` | Same as Dart; no `Referer` |
| `User-Agent` | `Dart/3.13 (dart:io)` | none | **Decision A** |
| `Accept` | not sent | `*/*` always (cannot be removed) | **Decision B** |
| Empty body | `content-length: 0` for POST, PUT, PATCH, OPTIONS; none for GET, HEAD, DELETE | none | Set it explicitly |
| String body, no `Content-Type` | `application/json` | none | Add it (the request builder normally sets it already) |
| gzip | Decodes the body, **keeps** the `content-encoding: gzip` header | Decodes and removes the header | Don't use reqwest's `gzip` feature: send `accept-encoding: gzip` and decode ourselves |
| Timeouts | connect and "receive" timeouts each equal the setting. Receive means no data for that long: a slow stream that keeps sending succeeds (2.4 s with a 1 s timeout) | `connect_timeout` + `read_timeout` | Same two settings; matches (verified) |
| Proxy | `PROXY host:port`, absolute-form request, no extra header. Also honours `HTTP_PROXY` and `NO_PROXY` from the environment | Same on the wire. Also reads the **Windows registry proxy** | Leave reqwest's `system-proxy` feature off: Dart never used the registry |
| HTTP version | 1.1 only | h2 over TLS | `http1_only()` |
| Non-UTF-8 body | decoded with U+FFFD, flagged | n/a | Same (already in the Dart repository) |
| Duplicate request header, different case | last one wins | n/a | Same |
| Header order on the wire | differs | differs | Not preserved: no visible effect |

Not tested: HTTPS (no TLS echo server), cookies (neither side keeps a cookie jar), multipart (Dio's boundary format differs by design), HTTP/2.

**Decisions for you (these become `change` rows if approved):**
- **A. User-Agent. Decided 2026-12-19: follow reqwest's defaults** (no `User-Agent` header unless the user adds one), not `API Caffeine/3.0.0`. Dio sent `Dart/3.13 (dart:io)`. A few servers behave differently by agent; Postman and Insomnia send their own names too.
- **B. `Accept: */*`.** reqwest always sends it. A missing `Accept` means the same as `*/*` (RFC 9110), so no server should notice. Proposed: accept the difference.
- **C. Redirect rules.** I ported the Dart rules exactly, including that a POST that gets a 307 is not followed. Many users would expect it to be. Proposed: keep Dart's behaviour for v3.0 and log it in `BUGS.md` for you to decide later.

## 2. Large JSON (5 MB)

Two measurements: CodeMirror 6.0.2 in a browser page (`migration/spikes/json-editor/`) and moving the data from Rust to a webview in a packaged Tauri app (`migration/spikes/ipc_big/`).

| Step | Result |
|---|---|
| Body | 5.0 MB compact, 8.7 MB pretty, 466,720 lines |
| Rust: parse / pretty-print | 46 ms / 14 ms (serde_json, release) |
| Rust to webview as raw bytes (`ipc::Response`) | 66 ms; plus 13 ms to decode to a string |
| Rust to webview as a JSON string | 115 to 135 ms |
| 64 KB slice | 2 to 4 ms |
| CodeMirror: create the editor to first paint | 228 ms (257 and 281 ms in two other runs) |
| Lines rendered at once | 71 |
| Scrolling the whole document | 8.6 ms per frame at p95; one frame above 33 ms in 150 |
| Heap growth | about 34 MB |
| Search in the document (main thread) | 350 ms for one hit near the end, 400 ms for 12,614 matches |
| One 5 MB line (minified, no line breaks) | first paint 15 ms |
| UI thread during the transfers | largest gap between frames 39 ms |

Conclusion: send the whole body as raw bytes; no windowing is needed at 5 MB. Parse and format in Rust (60 ms) rather than in the webview. Searching is the only slow step; do it in Rust for big bodies (the response search is a `RSP` row). A 50 MB body was not tried.

## 3. Process tree kill (process-wrap 11.1.0)

`migration/spikes/process_kill/`, `cargo test`. The fixture is a server that starts a helper, like `npx` starting `node`.

| Test | Windows |
|---|---|
| Control: a plain kill leaves the helper running (proves the harness can fail) | pass |
| Kill takes down parent and helper | pass |
| Server exits on stdin EOF but forgets its helper; the kill still reaches it | pass |
| Dropping the handle kills the tree | pass |
| The app is hard-killed while a server runs | pass: both processes died (Job Object `KILL_ON_JOB_CLOSE`) |

- Windows setup that works: `JobObject` + `KillOnDrop`. Unix: `ProcessGroup::leader()` + `KillOnDrop`.
- Two Windows facts: libuv (Node) already puts non-detached children in a kill-on-close job, so test fixtures must detach to prove anything; and a helper that detaches still stayed inside our job.
- **Not run: macOS and Linux.** `.github/workflows/build-tauri.yml` runs this spike on all three. **Open question:** on Unix a process group is not killed when the app crashes. The last test prints what happens (`CRASH-RESULT`) instead of failing there; if the helpers survive, we need a watchdog or accept orphans after a crash. **Answered 2026-12-23:** they survive, so the app has a watchdog (D26). This spike still shows process-wrap alone; the app is tested in `tests/mcp_stdio.rs`.

## 4. Deep link and single instance (plugins 2.5.5 and 2.x)

`migration/spikes/deep_link/`. Tested by launching the app with a URL as an argument, which is how Windows and Linux deliver deep links. **No registry entry was written.**

| Case | Result |
|---|---|
| Cold start with `api-caffeine-beta://auth-callback?code=...` | URL available at startup (343 ms) |
| Second launch while the first runs | Second process exits in 361 ms; the first gets the URL in `on_open_url` |
| `invite/<token>` path, and `#fragment` URLs | Arrive unchanged |
| Instances left running | 1 |

Not tested, and needed before sign-in can be called done:
- Registering the scheme with the OS (the installer does it; not run).
- macOS (URLs arrive as an Apple event, not as an argument) and Linux.
- The real GitHub flow through your Supabase project: `signInWithOAuth` with `skipBrowserRedirect`, opening the URL in the browser, and `exchangeCodeForSession` with the code that comes back.
- **Your action:** add `api-caffeine-beta://auth-callback` to the redirect URL list in the Supabase project.

## 5. Reading v2.0 data

`migration/spikes/old_secrets/` ran against the real profile in `%APPDATA%\com.example\API Caffeine`. It works on copies, writes nothing there and prints no values.

- **`flutter_secure_storage.dat`** is one DPAPI blob (`CryptProtectData`, no entropy, current user) holding UTF-8 JSON, a map of key to string. `CryptUnprotectData` read it first try: 1 entry, `mcp-server-secrets:<id>:<id>`, whose value is itself JSON.
- **Legacy `*.secure` files:** none here. The plugin moves those into the `.dat` file the first time a key is read, so only a profile that never read a key could still have them.
- **`shared_preferences.json`** is plain JSON: `settings.*`, `mcp-lab.*`, `last_project_id` and two Supabase sessions (`sb-<ref>-auth-token`, one for the hosted project and one local). The sessions are not imported (D11).
- **Never give the original `.dat` to the Flutter plugin.** It deletes the file when it cannot decrypt it. The importer must read a copy through DPAPI directly.
- Not covered: this profile has no `environment-secrets:*` or `mcp-trust*` keys, so those prefixes are untested against real data. macOS Keychain and Linux libsecret readers are not written.

## What this changes in the plan

- Slice 5 (requests) gets a concrete HTTP design: the table in spike 1, and a Rust test that replays `scenarios.json` against the echo server and expects the saved Dio results.
- No change to the response viewer design (raw bytes, CodeMirror, Rust-side search).
- The MCP launcher design stands. Unix crash cleanup is the one open question.
- Sign-in needs the Supabase redirect entry and a real run before slice 3 can be called done.
