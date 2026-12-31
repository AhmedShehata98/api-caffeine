# Streaming: product requirements

_Status: draft, waiting for the owner's review · Last updated: 2026-12-29_

Related: [Backlog](BACKLOG.md) · [UX specification](UI_UX_SPEC.md) · [Prototype](prototype/index.html) ·
[Handoff](FEATURE_HANDOFF.md) · [Implementation plan](IMPLEMENTATION_PLAN.md)

Everything here is a proposal unless it is marked **confirmed**. Confirmed means the owner said so on 2026-12-29.

## 1. Vision

**See your stream the way your users will, and the bytes that made it, side by side.**

Streaming is a section of API Caffeine for connecting to, testing and debugging Server-Sent Events, WebSocket,
Socket.IO and WebRTC servers. A developer pastes a URL, connects, and sees two views of the same traffic: a **preview**
that behaves like the real product (a chat, an AI answer, a call) and the **traffic** behind it: who sent what to whom,
and how long it took. Clicking one shows the other, and both can be wound back to an earlier moment.

| | |
| --- | --- |
| For | Developers and QA engineers who build or use real-time APIs |
| Who | Today read raw frames in a list, or write a throwaway web page to see if the stream works |
| Streaming is | A lab inside the API client they already use |
| That | Shows the stream as the finished product and explains what went wrong |
| Unlike | Clients that stop at a message log |

## 2. Problem

An HTTP request is finished when the response arrives. A stream is not, so a message log answers only the easy question
("did something arrive?"). The questions that cost developers time are different:

1. **Does it work as a product?** A chat server that echoes to the sender but not to the second user looks fine in a
   log with one connection.
2. **What happens when the connection breaks?** Missed events, duplicates after a resume, a silent dead socket.
3. **Is it fast enough?** Time to the first word, silent gaps, delivery time between two users.
4. **Why did it not connect?** This matters most for WebRTC, where four separate steps can fail and browsers report
   little.

These four come from reading competitor docs and from how the protocols work. **No users have been interviewed.** They
are hypotheses until the check in §11.

## 3. Users

| Persona | Job to be done | Protocol |
| --- | --- | --- |
| Backend developer | Prove that a chat or notification server delivers to the right people, in order | WebSocket, Socket.IO, SSE |
| AI application developer | Read an LLM stream as an answer, and measure time to first text | SSE |
| Frontend or mobile developer | Learn the message format, and know what a browser will refuse | All |
| QA engineer | Repeat the same session and get pass or fail | All |
| Real-time or voice developer | Find out which WebRTC step fails, and whether TURN works | WebRTC |

The first four extend personas in [docs/PRD.md](../../PRD.md) §3. The last one is new.

## 4. Competitors

Read on 2026-12-29 from public docs. "Not mentioned" means the pages read do not mention it, not that it is proven
missing.

| Client | SSE | WebSocket | WebRTC | Product-like preview | Checks on a stream |
| --- | --- | --- | --- | --- | --- |
| [Postman](https://learning.postman.com/docs/use/send-requests/protocols/websocket/work-with-websocket-messages) | [Yes, in HTTP requests](https://learning.postman.com/docs/use/send-requests/response-data/responses) | Yes, and Socket.IO. Saved messages, time between two messages, [reconnection settings](https://learning.postman.com/docs/use/send-requests/protocols/websocket/add-details-websocket) | Not mentioned | Message list | Not mentioned on these pages |
| [Insomnia](https://developer.konghq.com/insomnia/requests/) | Yes. Since 13.3 a Summary tab merges chunks and detects OpenAI, Anthropic and Gemini | Yes. Custom subprotocols not supported | Not mentioned | Merged text | No scripts for WebSocket |
| [Apidog](https://docs.apidog.com/sse-debugging-629889m0) | Yes. Merges OpenAI, Gemini, Claude and Ollama formats; shows reasoning; JSONPath rules | [Yes](https://docs.apidog.com/websocket-629877m0), and Socket.IO | Not mentioned | Merged Markdown answer | [Not for WebSocket](https://docs.apidog.com/does-apidog-support-pre-requesttest-scripts-and-assertions-in-websocket-apis-748045m0) |
| [Bruno](https://docs.usebruno.com/send-requests/REST/sse) | Yes, text is appended to the body. Skipped by its collection runner | [Yes](https://docs.usebruno.com/send-requests/websocket/ws-interface), several saved messages per request | Not mentioned | Message list | Test scripts are mentioned |
| [Hoppscotch](https://docs.hoppscotch.io/documentation/features/realtime-api-testing) | Yes | Yes, plus Socket.IO and MQTT | Not mentioned | Log | Not mentioned |
| [Yaak](https://github.com/yaakapp/app) | Yes | Yes | Not mentioned | Not checked | Not checked |

**Socket.IO** is covered by three of the six. [Postman](https://www.postman.com/tools/socketio-client) has a Socket.IO
client. In [Apidog](https://docs.apidog.com/socket-io-865459m0) and
[Hoppscotch](https://docs.hoppscotch.io/documentation/getting-started/realtime/socket-io) one sends events by name.
Apidog also has acknowledgements and several arguments, but shows only the events whose names were added first. Nothing
was found for Insomnia.

WebRTC is covered by separate tools instead: [testrtc connectivity checks](https://github.com/fippo/testrtc),
[WHEP load testers](https://blog.wmspanel.com/2024/05/whep-load-tester-tool.html) and
[MockRTC](https://httptoolkit.com/blog/intercepting-webrtc-traffic/). The MockRTC author wrote in 2022 that
`chrome://webrtc-internals` does not show data channel messages.

### What this means

| | Capability | Decision |
| --- | --- | --- |
| **Must match** | Connect with headers and auth, text/JSON/binary messages, saved messages, search, variables | In the first release of each protocol |
| **Must match** | Merge an LLM stream into one answer, with a custom path | Apidog and Insomnia already do it, so it is expected rather than special |
| **Must beat** | Subprotocols, idle streams, clear failure reasons | Cheap for us, visible to users |
| **Must match** | Socket.IO: events, namespaces, acknowledgements | Three of the six have it; the owner asked for it |
| **Our difference** | Every Socket.IO event is shown, also one nobody listed | Apidog needs the names first |
| **Our difference** | Several users in one chat test, with delivery time between them | No docs read describe it |
| **Our difference** | Preview linked to the exact frame behind it | No docs read describe it |
| **Our difference** | Wind the session back and see the preview as it was | No docs read describe it |
| **Our difference** | Break the connection on purpose and check that it recovers | No docs read describe it |
| **Our difference** | WebRTC in the same client, explained step by step | None of the six mention WebRTC |
| **Not now** | MQTT, mock servers | See §9 |

## 5. Goals and non-goals

**Goals**

1. From an empty section to a live stream in under 30 seconds, without having a server.
2. Test a chat server with two users in one window.
3. Say in plain words why a connection failed or closed.
4. Turn a manual session into repeatable checks.

**Non-goals:** load testing, monitoring that runs in the background, intercepting traffic of other apps, recording
calls, a TURN or media server, running in a browser.

## 6. Scope decisions

| # | Decision | Status |
| --- | --- | --- |
| D1 | Streaming is its own section in the nav rail, with a sub-section for each protocol | **Confirmed** |
| D2 | Each protocol has a preview close to real use, such as a chat for WebSocket | **Confirmed** |
| D3 | Saved connections live in the section, per project, not inside collections. An HTTP request whose response is a stream offers "Open in Streaming" | Proposed, follows from D1 |
| D4 | Order: SSE, then WebSocket, then WebRTC | Proposed; see [Backlog](BACKLOG.md) §2 |
| D5 | Nothing connects or reconnects by itself unless the user turns that on for a connection | Proposed; matches GraphQL FR-24 |
| D6 | Traffic stays in memory on this device. Only settings and saved messages are stored in the project. Chats with a model are the exception: they are kept on the device (D12) | Proposed |
| D7 | GraphQL slice 5 builds the WebSocket client in the Rust core, and Streaming release 2 reuses it | **Confirmed** by the order chosen on 2026-12-29; one engine, not two |
| D8 | WebRTC starts with data channels and connection diagnosis (release 4). Real camera and microphone are a **must** in the call release (release 5) | Second part **confirmed**; order proposed, see §10, R1 |
| D9 | Socket.IO is part of the first WebSocket release. It is a kind of WebSocket connection, not a fourth sub-section | First part **confirmed**; second part proposed, because D1 names three protocols |
| D10 | Calls run **inside the app on Windows and macOS**. On **Linux** they open as a **call page in the user's own browser**, served by the app on `127.0.0.1`. Reasons and options: §10.1 | **Confirmed** 2026-12-29, **to be looked at again**: see the note in §10.1 |
| D11 | macOS releases are signed with **our own certificate, the same one every time** (free), so that the camera permission can survive an update. No Apple Developer ID for now | **Confirmed** 2026-12-29, **to be looked at again**: see the note in §10.1 |
| D12 | **LLM** is a fourth sub-section: a chat with a model over SSE. History stays on the device; answers are Markdown with a plain-text switch; messages hold text and images, no tools; AWS Bedrock through its SSE endpoint only | **Confirmed** 2026-12-31 |

## 7. Functional requirements

Priority inside the release that contains it: **M** must, **S** should, **C** could.
Release numbers are explained in the [Backlog](BACKLOG.md).

### 7.1 Section and connections

| ID | Requirement | Pri | Rel |
| --- | --- | --- | --- |
| FR-1 | "Streaming" is a nav rail section with sub-sections SSE, WebSocket, WebRTC and LLM. Each shows how many of its connections are live | M | 1 |
| FR-2 | Create, rename, duplicate, delete and filter saved connections. Deleting a live one says that it will be closed | M | 1 |
| FR-3 | A new connection starts from the practice server, a URL, or a pasted cURL command | M | 1 |
| FR-4 | `{{variables}}` work in the URL, params, headers, auth, body and messages. A missing variable or secret blocks connecting and names the variable | M | 1 |
| FR-5 | Settings cannot take effect while connected. Edits are kept and the app offers "Reconnect to apply" | M | 1 |
| FR-6 | A connection stays live when the user opens another section. Closing the app, signing out or switching project asks first, then closes it | M | 1 |
| FR-7 | Project editors can save. Viewers can connect and send but not save, as in the rest of the project | M | 1 |
| FR-8 | An HTTP response with `text/event-stream` offers "Open in Streaming" and copies the request over | S | 1 |

### 7.2 Traffic, wave and rewind

| ID | Requirement | Pri | Rel |
| --- | --- | --- | --- |
| FR-9 | **Flow** draws one lane for each user and one for the server. A message is one row: its text, an arrow to the server, and an arrow to everyone who got it, with the time. Runs of chunks become one row with count and rate. Silences are labelled | M | 1 |
| FR-10 | **Raw** lists every message in order. Each shows direction, time, type, size and a one-line extract. Opening it shows formatted JSON, text or hex, and Copy | M | 1 |
| FR-11 | Search and filter by type, direction and participant | M | 1 |
| FR-12 | The list follows new messages until the user scrolls up. Then it holds still and shows how many are new | M | 1 |
| FR-13 | The newest 5,000 messages or 50 MB are kept, whichever comes first, and the app says when older ones were dropped | M | 1 |
| FR-14 | The **wave** in the connection bar draws the last 30 seconds: a ripple for each message, a flat line for silence, a mark for a drop | S | 1 |
| FR-15 | Selecting an item in the preview, Flow or Raw selects it in the others and marks it on the wave | M | 1 |
| FR-17 | **Rewind:** dragging along the wave shows preview and traffic as they were at that moment. New messages are still received. One click returns to live | S | 1 |
| FR-16 | Export a session to a JSON Lines file. Secret values are masked and the app says that message contents are included | S | 3 |

### 7.3 Previews

| ID | Requirement | Pri | Rel |
| --- | --- | --- | --- |
| FR-20 | A preview is linked to the server's message format by field paths. The app suggests them from the messages that arrived | M | 1 |
| FR-21 | Changing a path redraws the messages already received. A path that matches nothing says so and how many messages it was tried on | M | 1 |
| FR-22 | Messages that do not fit the preview are counted, never hidden silently | M | 1 |
| FR-23 | Message content is untrusted: no HTML, no scripts, no remote images. Links open only after a click, in the browser | M | 1 |

### 7.4 SSE

| ID | Requirement | Pri | Rel |
| --- | --- | --- | --- |
| FR-30 | GET, POST and other methods, with headers, auth and body | M | 1 |
| FR-31 | Show `event`, `id`, `retry`, `data` and comments as separate fields, and the raw text | M | 1 |
| FR-32 | A silent stream is not cut off. A warning appears after a chosen silence, 30 s by default | M | 1 |
| FR-33 | Preview **AI answer**: joins the chunks as they arrive. Knows the OpenAI (Chat Completions and Responses), Anthropic and Gemini formats, and takes a custom path. Reasoning is shown apart | M | 1 |
| FR-34 | AI answer shows time to first text, total time and chunk count. Token counts appear only if the server sends them | M | 1 |
| FR-35 | Preview **Notifications**: shows events as an app would, with title, text and level | S | 1 |
| FR-36 | Preview **Live values**: draws numbers from the stream as lines over time | S | 1 |
| FR-37 | Reconnect can be turned on. It then follows `retry` and sends `Last-Event-ID` | M | 1 |
| FR-38 | "Drop and resume" cuts the connection, resumes, and reports lost or repeated IDs | M | 3 |
| FR-39 | A reply that is not an event stream is shown with its status, type and body, and a reason | M | 1 |
| FR-40 | Newline-delimited JSON streams (such as Ollama) are read as events | S | 3 |

### 7.5 WebSocket

| ID | Requirement | Pri | Rel |
| --- | --- | --- | --- |
| FR-50 | `ws` and `wss` with params, headers, auth and subprotocols. The chosen subprotocol is shown | M | 2 |
| FR-51 | Send text, JSON and binary (Base64 or hex). `Ctrl+Enter` sends | M | 2 |
| FR-52 | Save messages with the connection and send them again with one click | M | 2 |
| FR-53 | Messages to send on connect, such as sign-in or subscribe | M | 2 |
| FR-54 | Ping at a chosen interval, with the reply time. A repeated app-level message is possible for servers that need one | S | 2 |
| FR-55 | Preview **Chat**: bubbles, sender, time, typing, and a field to write in. What the user types is put in the server's own message format | M | 2 |
| FR-56 | **Participants**: up to four users in one test, each with its own connection and its own variable values. The preview puts them side by side | M | 2 |
| FR-57 | Each chat message shows which participants received it and after how long. One that was not delivered within a set time is marked | M | 2 |
| FR-58 | Preview **Live values**, shared with SSE | S | 2 |
| FR-59 | Close with a chosen code and reason. Every close code is explained in words | M | 2 |
| FR-60 | A refused handshake shows the HTTP status, headers and body that came instead of the upgrade | M | 2 |

### 7.5.1 Socket.IO

Facts from the [protocol](https://socket.io/docs/v4/socket-io-protocol/) and
[how it works](https://socket.io/docs/v4/how-it-works/): protocol 5 over Engine.IO 4. By default a session starts with
HTTP long-polling and then moves to a WebSocket, so a plain WebSocket client cannot talk to it.

| ID | Requirement | Pri | Rel |
| --- | --- | --- | --- |
| FR-61 | A WebSocket connection can be switched to Socket.IO, with namespace, path, transport (polling then WebSocket, WebSocket only, polling only) and an auth payload | M | 2 |
| FR-62 | Send an event with a name and one or more JSON arguments. Save events and send them again | M | 2 |
| FR-63 | Ask for an acknowledgement. Flow shows it on the same row with its time, or "no ack" after a set time | M | 2 |
| FR-64 | Every event that arrives is shown, without listing names first | M | 2 |
| FR-65 | Each message also shows its packet, such as `42/support,7["message",…]` | M | 2 |
| FR-66 | The app recognises a Socket.IO server behind a plain WebSocket address and offers to switch. A refused namespace is told apart from a refused handshake | M | 2 |
| FR-67 | After a drop the app says whether the server [recovered the session](https://socket.io/docs/v4/connection-state-recovery) and how many missed events followed, or that a new session began | S | 2 |
| FR-68 | Binary arguments can be read and sent | S | 3 |

Rooms exist only on the server, so a client cannot list them. Participants, delivery times and the Chat preview work
as for WebSocket.

### 7.6 WebRTC

| ID | Requirement | Pri | Rel |
| --- | --- | --- | --- |
| FR-70 | Exchange offer and answer by: practice peer, copy and paste, or HTTP POST with an SDP or JSON body | M | 4 |
| FR-71 | Exchange them through a WebSocket, with field paths for offer, answer and candidate | S | 5 |
| FR-72 | [WHIP](https://datatracker.ietf.org/doc/rfc9725/) and [WHEP](https://datatracker.ietf.org/doc/draft-ietf-wish-whep/). WHEP is still a draft and is labelled so | S | 5 |
| FR-73 | STUN and TURN servers per connection. TURN passwords are secrets. "Relay only" proves that TURN works | M | 4 |
| FR-74 | The connection is shown as four steps: signaling, network path, encryption, channels. Each has a state and time; a failed one says why and what to try | M | 4 |
| FR-75 | List the candidates and tried pairs, and mark the one in use | M | 4 |
| FR-76 | Offer and answer can be read, copied and compared, with a short summary | M | 4 |
| FR-77 | Data channels with label, order, retransmit limit and subprotocol. Send text and binary | M | 4 |
| FR-78 | Preview **Messages** for reliable channels, and **Shared pad** that shows what loss does to an unreliable channel | M | 4 |
| FR-79 | Round-trip time, loss and data rate over time | M | 4 |
| FR-80 | Preview **Call**: sends a generated test picture and tone, shows what comes back, with rate, loss and jitter | M | 5 |
| FR-81 | Use the real camera and microphone, together or one of them. Off until the user turns them on in that session | M | 5 |
| FR-82 | Before anything is sent, the user checks picture, microphone level and speaker, and chooses the devices. The peer gets nothing from them until "Send to the peer" | M | 5 |
| FR-83 | During the call: mute, stop the camera, change device, stop sending. The connection stays open. Sound from the peer is off at first, because an echoing peer causes feedback | M | 5 |
| FR-84 | Say what is wrong and what to do when the system blocks the camera or microphone, another app uses it, none is found, or it is unplugged during the call. An unplugged camera does not end the sound | M | 5 |
| FR-85 | Video size, pictures a second, codec, direction, echo removal, noise reduction and volume levelling, saved per connection. The chosen devices stay on this computer | S | 5 |
| FR-86 | On Linux, "Open call in browser" opens the call page. State, steps, numbers and checks still show in the app, and the call can be ended from both sides | M | 5 |

### 7.7 Checks and failure tests

| ID | Requirement | Pri | Rel |
| --- | --- | --- | --- |
| FR-90 | Add checks to a connection: first message within, longest silence, message matching a path arrives within, every message is JSON, delivery within, close code. Results update live | M | 3 |
| FR-91 | A check can be made from a message | S | 3 |
| FR-92 | **Test a failure**, next to the preview: drop without closing, stop answering pings, stop reading, send invalid JSON, send a burst of up to 100 messages. For Socket.IO also: drop and recover, and an event the server does not know | M | 3 |
| FR-93 | In an environment marked as production, failure tests ask first | M | 3 |
| FR-94 | Save a session's sent messages as a script and run it again with its checks | S | 3 |
| FR-95 | Use a script as a pipeline step | C | Later |

### 7.8 Practice server

| ID | Requirement | Pri | Rel |
| --- | --- | --- | --- |
| FR-100 | A small server inside the app gives every preview something real to talk to. It listens on `127.0.0.1` only, and only while a practice connection is open | M | 1 |
| FR-101 | It covers AI answer, notifications and live values (SSE); chat and live values (WebSocket); chat (Socket.IO); and a peer that echoes (WebRTC) | M | 1, 2, 4 |
| FR-102 | It can misbehave on request: refuse, close early, delay, skip an ID | S | 3 |

### 7.10 LLM

| ID | Requirement | Pri | Rel |
| --- | --- | --- | --- |
| FR-110 | Choose a provider from a list with its logo (initial when there is none), or any other server: OpenAI, Anthropic, Google Gemini, AWS Bedrock, Azure OpenAI, OpenRouter, Groq, DeepSeek, xAI, Mistral, Ollama, LM Studio | M | 6 |
| FR-111 | Four API formats: OpenAI Responses, OpenAI Chat Completions, Anthropic Messages, Gemini `generateContent`. Enter a base URL and API key; the address the question goes to is shown | M | 6 |
| FR-112 | The model is picked from the server's list or typed. Typing always works | M | 6 |
| FR-113 | Chat with streamed answers, Stop, Retry, editing the last question, reasoning, and figures (first text, speed, time, tokens) | M | 6 |
| FR-114 | Instructions, temperature, output limit, effort, reasoning, extra headers and extra body fields | M | 6 |
| FR-115 | Up to 10 PNG, JPEG or WebP images per question, by button, paste or drop; large ones are made smaller | S | 6 |
| FR-116 | Several chats per connection, kept on this device, with rename, delete and delete all | M | 6 |
| FR-117 | The request and every event of the latest answer show beside the chat, as in SSE | M | 6 |
| FR-118 | Each failure says what happened and offers one next step | M | 6 |
| FR-119 | A practice model answers without a key or a network | M | 6 |

## 8. Rules and quality

### 8.1 Business rules

| ID | Rule |
| --- | --- |
| BR-1 | Opening the app, a project or a connection never connects |
| BR-10 | A typed API key is used only for the origin it was entered for. If a connection's base URL moves to another host, the key must be entered again. LLM requests follow no redirects |
| BR-11 | Chats and their images are files on this device, not encrypted, never sent to Supabase. Those of an unsaved connection are deleted when the app starts again |
| BR-2 | Automatic reconnection is off until turned on for a connection |
| BR-3 | A proxy in Settings is used for SSE, WebSocket and HTTP signaling. If it cannot be used, connecting fails; it is never bypassed |
| BR-4 | WebRTC sends data straight to the other peer, not through an HTTP proxy, and shows it this computer's network addresses. With a proxy on, connecting asks first and says this |
| BR-5 | Secret values are stored on the device, masked in the traffic view, export and SDP view, and never sent to Supabase or logged |
| BR-6 | At most 10 live connections and 4 participants. This is not a load tool |
| BR-7 | The app says when something works here but not in a browser. Browsers cannot set headers on a WebSocket, and `EventSource` sends only GET without custom headers |
| BR-8 | Camera and microphone are never used without a click in that session, never recorded, and never turned on again by themselves. They turn off when the user leaves the call, disconnects or loses the connection. While one is on, the connection bar and the status bar say so |
| BR-9 | The call page is served on the loopback address only, on a random port, with a one-time token, and only while the call is open. It checks host and origin, so another website cannot use it. It loads nothing from the internet and never gets secret values other than the ones the call needs |

### 8.2 Quality targets

Proposed; to be confirmed by measurement in the first release.

| ID | Target | How to check |
| --- | --- | --- |
| NFR-1 | 1,000 messages a second for 60 s without the UI freezing for more than 100 ms | Automated run against the practice server |
| NFR-2 | Less than 300 MB extra memory with a full message list | The same run |
| NFR-3 | Messages show within 100 ms of arriving at normal rates | Timestamps from the core and the UI |
| NFR-4 | A message over 16 MB closes the connection with a clear reason. The limit can be changed | Core test |
| NFR-5 | Invalid UTF-8, JSON or SSE never crashes the app or ends the session silently | Core tests |
| NFR-6 | WCAG 2.2 AA in both themes. Live regions announce state changes, not every message | Axe, keyboard pass, screen reader |
| NFR-7 | Usable at 1024 × 640 | Manual |
| NFR-8 | Windows, macOS and Linux for SSE, WebSocket and data channels. Media: see R1 | Manual per system |

### 8.3 Data

One new table, `stream_connections`, with the same access rules, versioning and live updates as `mcp_servers`:
`protocol`, `name`, `url`, `settings` (JSON), `messages` (JSON), `preview` (JSON), `checks` (JSON), `secret_keys`.
Secret values use the existing device store. Traffic is never stored on the server. The exact schema is decided with
the first slice.

## 9. Left out for now

| Item | Why | What would change it |
| --- | --- | --- |
| Socket.IO servers of version 2 | They use an older protocol (Engine.IO 3). The app says so when it meets one | Users ask for it |
| MQTT, gRPC streams | A different audience | Requests from users |
| Mock server for the user's own format | The practice server covers learning; mocking is a product of its own | Demand after release 3 |
| Realtime voice agent preview | Needs media first | Release 5 done |
| Command line runs | The app has no command line version | A decision about one |

## 10. Risks

| ID | Risk | Effect | Response |
| --- | --- | --- | --- |
| R1 | **The Linux webview has no WebRTC today.** WebKitGTK 2.54 (September 2026) [disables it](https://webkitgtk.org/2026/09/16/webkitgtk-2.54-highlights.html) while its engine is replaced. Igalia, which develops it, [plans to turn it on by default in 2.56](https://mariospr.org/2026/11/25/igalia-and-webkit-status-update-and-plans-2026/), spring 2027; distributions follow later | Release 4 and 5 | Calls: call page in the browser (D10). Data channels: Rust ([webrtc](https://crates.io/crates/webrtc), [str0m](https://crates.io/crates/str0m)) or the same page, decided by SP-2 |
| R2 | The present HTTP client stops after a silence as long as the request timeout | Quiet streams would be cut | FR-32 needs its own setting in release 1 |
| R3 | Fast streams flood the UI | Freezes | Group updates, draw only visible rows, test early (NFR-1) |
| R4 | Field paths feel like configuration work | Previews unused | Suggest paths; presets for known formats; test with users |
| R5 | LLM formats change | AI answer breaks | Custom path always works; formats covered by saved samples |
| R6 | Three protocols at once spread the work thin | Nothing finished | Each release is useful alone; stop after any of them |
| R7 | **No current Rust library for Socket.IO.** [`rust_socketio`](https://crates.io/crates/rust_socketio) was last released in April 2024 and has 55 open issues. A fork, [`tf-rust-socketio`](https://crates.io/crates/tf-rust-socketio), was updated in December 2026 | Release 2 | Spike SP-4 before release 2. The protocol is small and documented, so a codec of our own on top of the WebSocket engine is a real option |
| R8 | **macOS forgets the camera permission after every update.** macOS ties it to the app's signature, and the app has no fixed signing identity, so every build looks like a new app ([reported by several projects](https://github.com/pathorsAI/parley/issues/75); no Apple source read) | Release 5 | Sign every release with our own fixed certificate (D11). Not tested yet; SP-3 checks it. See §10.1 |

### 10.1 Camera and microphone per system

Researched and decided on 2026-12-29. Nothing here was run on macOS or Linux.

> **IMPORTANT: come back to this decision.** The browser page on Linux is a way around a missing engine, not the goal.
> The goal is calls inside the app on every system. Follow-up: ST-34 in the [backlog](BACKLOG.md).
>
> Look again when **any** of these happens:
>
> 1. WebKitGTK 2.56 is released (planned for spring 2027). Check whether WebRTC is really on by default.
> 2. Release 5 is about to be planned. Read this section again before SP-3: the facts are from December 2026.
> 3. SP-3 fails: the page does not work in Firefox or Chromium, or macOS cannot do the call inside the app.
>    There is no earlier test: the owner skipped it on 2026-12-29 and accepts finding out late.
> 4. The Tauri CEF runtime leaves alpha, or wry can turn on WebRTC on Linux.
>
> Before moving Linux inside the app, check that the distributions we support ship the new version, that camera,
> microphone, echo removal and relay work there, and that the browser page stays for older systems.
>
> **IMPORTANT: come back to macOS signing too (D11).** Our own certificate is the free way, not the best one. macOS still
> warns about an unknown developer, and nobody has tested that the permission survives an update.
>
> Look again when **any** of these happens:
>
> 1. SP-3 shows that the permission is lost although the certificate stayed the same.
> 2. Users report the "unknown developer" warning as a reason not to install.
> 3. There is budget for the Apple Developer Program, or the app needs notarization.
>
> The certificate must never be lost or replaced: a new one makes users grant the permission again. Keep it with a long
> validity, a safe backup and as a CI secret, never in the repository. Moving to an Apple Developer ID later asks users once more.

| System | Decision | What it needs |
| --- | --- | --- |
| Windows | Inside the app (WebView2) | Permission handler in Tauri |
| macOS | Inside the app (WKWebView). The browser page is only the way out if SP-3 fails | `src-tauri/Info.plist` with a camera and a microphone reason, which Tauri [merges into the app](https://v2.tauri.app/distribute/macos-application-bundle/). Every release signed with our own certificate that never changes (D11). With the hardened runtime also two entitlements |
| Linux | Call page in the browser | Nothing from the webview. To move inside the app later (ST-34): 2.56 or newer with WebRTC found, and the app must turn on `enable-webrtc` and `enable-media-stream`, which wry 0.58.2 does not do |

**Why the browser page works.** Browsers treat `127.0.0.0/8` as a [secure address](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts), so camera, microphone and WebRTC are available without HTTPS. Confirmed for camera access and WebRTC being offered in Chromium 156 on Windows, without using a camera. Firefox and Safari still have to be tried; an [old WebKit report](https://bugs.webkit.org/show_bug.cgi?id=173457) from 2017 says Safari accepted only `localhost`. The browser also brings echo removal and its own permission question, and it is the engine that most users of the tested service have.

**What it costs.** The pictures are in another window. The call follows the browser's proxy settings, not the app's, so BR-4 applies.

| Option not chosen | Why |
| --- | --- |
| Chromium inside the app ([Tauri CEF runtime](https://crates.io/crates/tauri-runtime-cef)) | Only alpha versions (3.0.0-alpha.8, December 2026). One team that ships it reports [207 MB on Linux against 61 MB on macOS](https://blogs.lupyd.com/blog/tauri-webrtc-video-calls-linux-cef/) |
| Our own WebKitGTK build | The same team tried it: unreliable with some graphics cards and Wayland. No longer possible with 2.54 |
| Google's WebRTC in Rust ([libwebrtc](https://crates.io/crates/libwebrtc) by LiveKit) | One engine for all systems, usable without LiveKit's server, and it handles microphone and speaker. But the camera needs another library, each picture has to be drawn by us, and [switching echo removal on and off does not work on desktop](https://github.com/livekit/rust-sdks/issues/1883). Second choice if the browser page fails in SP-3 |

## 11. Success

The app collects no usage data, so nothing here can be read from a dashboard.

| Measure | Target | How |
| --- | --- | --- |
| New user reaches a live practice stream | Under 30 s, 4 of 5 people | Watch five developers |
| New user shows their own chat server in the preview | Under 2 min, 4 of 5 people | Same session |
| Finds why a prepared connection fails | 4 of 5, without help | Same session, with the four failure examples |
| Speed and stability | NFR-1 to NFR-5 | Automated |
| Demand | Baseline unknown | GitHub issues and direct feedback, three months after each release |

The owner skipped the prototype test with developers before release 1 (2026-12-29) and accepts the risk. The traffic
view is built first in any case.

## 12. Open questions

| # | Question | Needed before | Recommendation |
| --- | --- | --- | --- |
| Q1 | ~~Is the order SSE, WebSocket, WebRTC right?~~ **Resolved 2026-12-29:** yes | – | SSE carries the least risk and builds the shared parts |
| Q2 | ~~Data channels: Rust or webview?~~ **Resolved 2026-12-31:** Rust, the `webrtc` crate (plan §17) ~~Calls: is the plan in §10.1 accepted?~~ **Calls resolved 2026-12-29:** yes, see D10 | Release 4 | Spike SP-2 |
| Q3 | ~~Does this go before the open GraphQL slices 2 to 5?~~ **Resolved 2026-12-29:** release 1 (SSE) goes before them; release 2 still waits for slice 5 | – | See D7 |
| Q4 | ~~Is Socket.IO needed for the first WebSocket release?~~ **Resolved 2026-12-29:** yes | – | See D9 and §7.5.1 |
| Q5 | Must Socket.IO version 2 servers work too? | Release 2 | No. Say clearly that the version is not supported |
| Q6 | ~~macOS: which fixed signing identity?~~ **Resolved 2026-12-29:** our own certificate that never changes (free). To be looked at again, see §10.1 | – | See D11 |
