# Streaming: backlog

_Status: draft, waiting for the owner's review · Last updated: 2026-12-29_

Requirements (`FR-…`): [PRD.md](PRD.md). Screens (`S…`): [UI_UX_SPEC.md](UI_UX_SPEC.md). How it is built:
[IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## 1. How this is ordered

Value against effort, then dependencies and risk. RICE was not used: it needs reach numbers, and the app collects no
usage data. Sizes compare items with each other (S, M, L). They are the product owner's guess, not an estimate from
whoever builds it.

| Epic | Value | Size | Risk | Why it sits here |
| --- | --- | --- | --- | --- |
| E1 Shared lab | Needed by all | L | Low | Nothing works without it |
| E2 SSE | High: LLM APIs use it | M | Low | HTTP and an SSE reader already exist in the Rust core |
| E3 WebSocket and chat | High: the clearest difference | L | Medium | Engine comes from GraphQL slice 5 |
| E7 Socket.IO | High: the owner asked for it, three competitors have it | M | Medium | Needs the WebSocket engine and the chat preview. No current Rust library |
| E4 Checks and failure tests | High for QA, medium for others | M | Medium | Needs two working protocols to be worth it |
| E5 WebRTC data and diagnosis | Medium reach, high difference | L | High | Engine undecided |
| E6 WebRTC media | High: the owner wants real calls | L | High | Depends on E5, on decoders and on access to camera and microphone |

## 2. Releases

| Release | Goal in one sentence | Contents | Stop here and it is still useful? |
| --- | --- | --- | --- |
| **0** | The owner and a few developers agree on the design | Prototype review, SP-1 | – |
| **1** | Read any SSE stream as a product and as raw events | E1, E2 | Yes |
| **2** | Test a chat server, WebSocket or Socket.IO, with several users in one window | E3, E7 | Yes |
| **3** | Turn a session into a repeatable pass or fail | E4 | Yes |
| **4** | See why a WebRTC connection works or fails | E5 | Yes |
| **5** | Make a real call to your own service, with camera and microphone | E6 | Yes |

Release 1 started on 2026-12-29 (owner); release 2 waits for GraphQL slice 5. The entry gate is in the
[implementation plan](IMPLEMENTATION_PLAN.md) §2.

The smallest version worth releasing is **release 1**. The one that sets the app apart is **release 2**.
Socket.IO makes release 2 larger. If it has to be split, ship E3 first and E7 right after it, not the other way round.

```
E1 shared lab ─► E2 SSE ─► E3 WebSocket ─► E4 checks
                               │
                               ├─► E7 Socket.IO (same release)
                               └─► E5 WebRTC data ─► E6 media
GraphQL slices 2 to 5 (other feature, builds the WebSocket engine) ─► E1
SP-1 speed ─► E1        SP-2 WebRTC engine ─► E5        SP-3 media ─► E6
SP-4 Socket.IO library ─► E7
```

## 3. Ordered backlog

| Order | ID | Item | Epic | Rel | Pri | Size | Depends on |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | SP-1 | Spike: 1,000 messages a second from Rust to the UI | E1 | 0 | M | S | – |
| 2 | ST-1 | Streaming section with three sub-sections | E1 | 1 | M | S | – |
| 3 | ST-2 | Saved connections in the project | E1 | 1 | M | M | ST-1 |
| 4 | ST-3 | Connect to an SSE stream | E2 | 1 | M | M | ST-2, SP-1 |
| 5 | ST-4 | Traffic: Raw list | E1 | 1 | M | M | ST-3 |
| 6 | ST-30 | Traffic: Flow with lanes | E1 | 1 | M | M | ST-4 |
| 7 | ST-5 | Practice server | E1 | 1 | M | M | ST-3 |
| 8 | ST-6 | AI answer preview | E2 | 1 | M | M | ST-4 |
| 9 | ST-7 | Link a preview to my message format | E1 | 1 | M | M | ST-6 |
| 10 | ST-8 | Know why it did not connect or why it stopped | E1 | 1 | M | S | ST-3 |
| 11 | ST-9 | Reconnect and resume | E2 | 1 | M | S | ST-3 |
| 12 | ST-10 | Wave and rewind | E1 | 1 | S | S | ST-4 |
| 13 | ST-11 | Notifications and live values | E2 | 1 | S | M | ST-7 |
| 14 | ST-12 | Open an HTTP response in Streaming | E1 | 1 | S | S | ST-3 |
| 15 | ST-13 | Connect to a WebSocket and send messages | E3 | 2 | M | L | ST-4 |
| 16 | ST-14 | Saved messages and messages on connect | E3 | 2 | M | S | ST-13 |
| 17 | ST-15 | Chat preview | E3 | 2 | M | M | ST-13, ST-7 |
| 18 | ST-16 | Several participants | E3 | 2 | M | M | ST-15 |
| 19 | ST-17 | Delivery between participants | E3 | 2 | M | S | ST-16 |
| 20 | ST-18 | Close and ping | E3 | 2 | M | S | ST-13 |
| 21 | SP-4 | Spike: Socket.IO library or our own codec | E7 | 2 | M | S | ST-13 |
| 22 | ST-31 | Connect to a Socket.IO server | E7 | 2 | M | M | SP-4 |
| 23 | ST-32 | Events and acknowledgements | E7 | 2 | M | M | ST-31, ST-17 |
| 24 | ST-33 | Recovery after a drop | E7 | 2 | S | S | ST-31 |
| 25 | ST-19 | Checks | E4 | 3 | M | M | ST-13 |
| 26 | ST-20 | Test failures on purpose | E4 | 3 | M | M | ST-19 |
| 27 | ST-21 | Run a session again | E4 | 3 | S | M | ST-19 |
| 28 | ST-22 | Export a session | E4 | 3 | S | S | ST-4 |
| 29 | SP-2 | Spike: WebRTC engine | E5 | 4 | M | M | – |
| 30 | ST-23 | Connect to a WebRTC peer | E5 | 4 | M | L | SP-2 |
| 31 | ST-24 | See which step failed | E5 | 4 | M | M | ST-23 |
| 32 | ST-25 | Prove that TURN works | E5 | 4 | M | S | ST-24 |
| 33 | ST-26 | Data channels and shared pad | E5 | 4 | M | M | ST-23 |
| 34 | SP-3 | Spike: video, sound, camera and microphone on three systems | E6 | 5 | M | M | SP-2 |
| 35 | ST-27 | Call preview with a test picture | E6 | 5 | M | L | SP-3 |
| 36 | ST-29 | Real camera and microphone | E6 | 5 | M | L | ST-27 |
| 37 | ST-28 | WHIP, WHEP and WebSocket signaling | E6 | 5 | S | M | ST-23 |
| 38 | ST-35 | Choose a provider and a model | E8 | 6 | M | M | ST-3 |
| 39 | ST-36 | Chat with streamed answers and see the traffic | E8 | 6 | M | L | ST-35 |
| 40 | ST-37 | Keep chats on this device | E8 | 6 | M | M | ST-36 |
| 41 | ST-38 | Images and Markdown | E8 | 6 | S | M | ST-36 |

Release 6 (epic E8, LLM) is built; its requirements are [PRD](PRD.md) §7.10. **Left out:** tools, PDF and audio, the Gemini
Interactions API, Bedrock ConverseStream and SigV4, Cohere's own format, cost, comparing models side by side, sharing chats.

**Important, come back to it:** ST-34, move Linux calls from the browser into the app. Not in a release yet, because it waits for
WebKitGTK 2.56. When to look again: [PRD](PRD.md) §10.1. The same section says when to
look again at the free macOS certificate (D11). Creating it and adding it to the release workflow is part of ST-29.

**Later, not ordered:** Socket.IO version 2, scripts as pipeline steps, MQTT, a mock server for the user's own format, a voice
agent preview.

## 4. Stories, releases 1 and 2

Ready to discuss with whoever builds them.

### ST-1 Streaming section
As a developer, I want streaming tools in one place, so that I do not look for them among HTTP requests.
FR-1 · S1, S2

- Given any project, when I choose Streaming in the nav rail, then I see SSE, WebSocket and WebRTC, and the one I used last is open.
- Given two live WebSocket connections, when I am in SSE, then WebSocket shows "2 live".
- Given a protocol from a later release, then it has no tab. No "coming soon" entries.

### ST-2 Saved connections
As a team member, I want to save a connection in the project, so that my colleagues can use it.
FR-2, FR-3, FR-4, FR-7 · S1, S2, S6

- Given I am an editor, when I save a connection, then others in the project see it without reloading.
- Given I am a viewer, then I can connect, and Save is missing with a note that says why.
- Given a header marked secret, when a colleague opens the connection, then they see "Not set on this device" and not the value.
- Given a colleague changed the connection while I was editing it, when I save, then I choose between Load theirs and Overwrite.
- Given a cURL command with headers and a body, when I paste it, then method, URL, headers and body are filled in and anything skipped is listed.

### ST-3 Connect to an SSE stream
As a developer, I want to connect with my own headers and body, so that I can test endpoints that need them.
FR-4, FR-5, FR-6, FR-30, FR-32 · S2, S3

- Given a POST endpoint with a Bearer token, when I connect, then events appear as they arrive and Connect becomes Disconnect.
- Given `{{token}}` has no value, when I press Connect, then nothing is sent and the message names `token`.
- Given a stream that is silent for 45 s, then it stays connected and a notice says how long it has been silent.
- Given a live stream, when I change a header, then the stream continues and "Reconnect to apply" appears.
- Given a live stream, when I switch project, then I am asked first; if I agree, it is closed.
- Given a proxy that does not answer, then connecting fails with a proxy message and no direct connection is made.

### ST-4 Raw list
As a developer, I want to see every message exactly as it came, so that I can trust what the preview shows.
FR-10 to FR-13, FR-15, FR-31 · S4

- Given an event with `id`, `event`, two `data` lines and a comment before it, then each is shown as its own field, and Raw shows the original text.
- Given I scrolled up, when messages arrive, then my place does not move and a button says "12 new".
- Given 5,001 messages, then the oldest is dropped and a line at the top says so.
- Given I select a message, then its item in the preview is marked and brought into view.
- Given a message that is not valid JSON, then it is shown as text without an error dialog.

### ST-30 Flow
As a developer, I want to see who sent what to whom, so that I understand a conversation without reading JSON.
FR-9 · S4

- Given Ali sends a message that the server passes to Sara, then one row shows the text, an arrow from Ali to Server, and arrows from Server to each user with the time.
- Given 118 chunks of an answer arrive in a row, then they are one row that says "118 chunks" and the rate.
- Given 5 s pass without a message, then a label says "5.0 s quiet".
- When I open a row, then I see what was sent and what each user received.
- Given a screen reader, then each row is a button whose text includes the times, not only arrows.

### ST-5 Practice server
As a new user, I want a stream that works at once, so that I learn the tool before I bring my own server.
FR-100, FR-101 · S1

- Given an empty section, when I choose a practice example, then I see messages with no further step.
- Given no practice connection is open, then nothing listens on a port.
- Given another device on the network, then it cannot reach the practice server.
- Given the port is taken, then another one is chosen without asking me.

### ST-6 AI answer preview
As an AI application developer, I want the chunks joined into an answer, so that I can read it like my users do.
FR-23, FR-33, FR-34 · S5

- Given a stream in the OpenAI, Anthropic or Gemini format, then the text grows as chunks arrive without any setup.
- Given a stream with reasoning, then it is shown apart from the answer and can be folded.
- Given the text contains `<img src="https://…">`, then it is shown as text and no request is made.
- Given the server closes before its end marker, then the answer is marked "Ended early".
- Given the server sends no usage data, then no token count is shown.

### ST-7 Link a preview to my format
As a developer with my own message format, I want to say which field is the text, so that the preview works for my API.
FR-20 to FR-22 · S6

- Given messages `{"body":{"txt":"Hi"},"user":"Ali"}`, when I open Fields, then `$.body.txt` and `$.user` are suggested with a sample value.
- When I pick a path, then messages already received are redrawn.
- Given a path that matches nothing, then the preview says "Nothing found at $.body.text in 6 messages".
- Given 3 of 10 messages do not fit, then the preview says "3 other messages not shown" and links to them in Raw.

### ST-8 Know why
As a developer, I want the reason for a failure in plain words, so that I know what to fix.
FR-39, FR-60 · S9

- Given a 401, then I see "The server answered 401 Unauthorized", the body, and "Open Auth".
- Given an HTML page instead of a stream, then I see the content type that came and the one expected.
- Given a DNS failure, a refused connection, a timeout and a certificate error, then each has its own sentence.
- In every case the URL and settings stay as they were.

### ST-9 Reconnect and resume
As a developer, I want to see reconnection happen, so that I can check that my server continues where it stopped.
FR-37 · S3

- Given a new connection, then reconnecting is off, and a lost connection says "Connection lost" with a Reconnect button.
- Given it is on and the server sent `retry: 3000` and ID 14, when the connection is lost, then the app waits 3 s, sends `Last-Event-ID: 14`, and Flow shows the drop, the wait and the resume.
- Given the server answers 204, then the app stops reconnecting and says that the server asked for it.

### ST-10 Wave and rewind
As a developer, I want to see the rhythm of the stream and go back in it, so that I can look at the moment something went wrong.
FR-14, FR-15, FR-17 · S3

- Given 4 s without messages in a busy stream, then the gap is marked with its length.
- When I drag to 14 s ago, then preview and traffic show that moment and a notice says so. Messages that arrive are kept, not lost.
- When I press Back to live, `End` or `Esc`, then I am at the newest message.
- Given only a keyboard, then the arrow keys move one second and Page Up five.
- Given a screen reader, then the wave is a slider that says "14 s ago" or "Now".

### ST-11 Notifications and live values
As a developer, I want to see events as notifications or lines, so that I can judge them as a user would.
FR-35, FR-36 · S5

- Given a title and a text path, then each event appears as a notification with its time.
- Given a number path, then a line is drawn for each series and the latest value is shown as text.
- Given a value that is not a number, then it is counted as not shown.

### ST-12 Open an HTTP response in Streaming
As a developer, I want to move a request over, so that I do not type it again.
FR-8

- Given an HTTP request whose response is `text/event-stream`, then the response pane offers "Open in Streaming".
- When I accept, then method, URL, headers, auth and body are the same and the original request is unchanged.

### ST-13 Connect to a WebSocket and send
As a developer, I want to connect and send any kind of message, so that I can try my server by hand.
FR-50, FR-51, FR-60 · S6, S7

- Given a server that needs the subprotocol `chat.v2`, when I add it and connect, then the chosen subprotocol is shown.
- Given a server that answers 403 to the handshake, then I see 403 with its headers and body.
- Given a binary message, then I can read it as hex and send one as Base64 or hex.
- Given an `Authorization` header, then a note says that a web page could not send it.

### ST-14 Saved messages
As a developer, I want to keep messages I send often, so that I do not type them again.
FR-52, FR-53 · S7

- Given a saved message with `{{room}}`, when I send it, then the current value is filled in.
- Given a message set to send on connect, then it is the first message after "Connected".
- Given a message in the traffic view, when I choose Save, then it is saved with a name I can change.

### ST-15 Chat preview
As a chat developer, I want to use my server through a chat window, so that I test what users will see.
FR-55, FR-58 · S8

- When I type "Hello" and send, then the message goes out in the format set in Fields.
- Given a server that sends my own message back, then it is shown once, not twice, if it carries an ID or a client ID.
- Given a typing message, then "Sara is typing…" is shown for up to 5 s.
- Given a server that sends numbers instead of chat messages, then I can switch to Live values, which works as in ST-11.

### ST-16 Several participants
As a chat developer, I want two users in one window, so that I can test the conversation and not just the connection.
FR-56 · S8

- Given participants Ali and Sara with their own `{{token}}`, when I connect, then two connections open, each with its own token.
- When Sara is disconnected, then Ali stays connected and Sara's side says so.
- Given a fifth participant, then the app says that four is the limit.

### ST-17 Delivery between participants
As a QA engineer, I want to see who received a message and when, so that I find lost messages.
FR-57 · S8

- Given Ali sends a message that Sara receives 42 ms later, then the message says "Sara · 42 ms".
- Given Sara does not receive it within 5 s, then it says "Not received by Sara" and does not rely on colour.
- Given Sara was not connected when it was sent, then it says "Sara was offline".

### ST-18 Close and ping
As a developer, I want to control how the connection ends, so that I can test how my server cleans up.
FR-54, FR-59 · S3, S7

- When I close with 4001 and "Session ended", then the server receives exactly that.
- Given the connection ends with 1006, then I see "Connection lost without a goodbye (1006)".
- Given a ping every 20 s, then each reply time is shown; after a missing reply the connection is marked as unresponsive.

### ST-31 Connect to a Socket.IO server
As a Socket.IO developer, I want to connect with my namespace and auth, so that I reach the same handlers as my app.
FR-61, FR-66 · S7

- Given namespace `/support` and the default transport, when I connect, then the session starts with polling, moves to a WebSocket, and Handshake shows both steps.
- Given "WebSocket only", then no polling request is sent.
- Given a plain WebSocket connection to a Socket.IO server, then I see "This is a Socket.IO server" and one button switches and connects.
- Given the server refuses the namespace, then I see its message and that the connection itself worked.
- Given a version 2 server, then I see that this version is not supported.

### ST-32 Events and acknowledgements
As a Socket.IO developer, I want to send events and see their answers, so that I can test each handler.
FR-62 to FR-65 · S8

- When I send `message` with two arguments and ask for an acknowledgement, then the row shows "ack 32 ms" and opening it shows the answer.
- Given no handler answers within the set time, then the row says "no ack", also in words.
- Given the server sends an event I never mentioned, then it appears in Flow, in Raw and as a filter.
- Given any message, then I can read its packet as it was sent.

### ST-33 Recovery after a drop
As a Socket.IO developer, I want to test connection state recovery, so that I know users miss nothing.
FR-67, FR-92 · S8

- Given recovery is on at the server, when I drop Sara for 3 s while Ali writes, then Sara's side says "recovered the session, 1 missed event" and the message shows how late it was.
- Given recovery is off, then it says that a new session began, and the message stays "Not received by Sara".

## 5. Stories, releases 3 to 5

Short on purpose. Refine each group after the release before it.

| ID | Story | Main acceptance criterion |
| --- | --- | --- |
| ST-19 | As a QA engineer, I want checks on a connection, so that I get pass or fail | A check "message where `$.type` is `ready` within 2 s" passes, fails, or says it is still waiting |
| ST-20 | As a backend developer, I want to break the connection on purpose, so that I know my server recovers | "Drop and resume" lists every lost or repeated ID, or says there are none |
| ST-21 | As a QA engineer, I want to run a session again, so that I can test after each change | The same messages are sent with the same gaps, and the checks run |
| ST-22 | As a developer, I want to export a session, so that I can attach it to a bug report | The file has every message kept, and secret values are masked |
| ST-23 | As a real-time developer, I want to connect to my peer, so that I can test it without a web page | Offer and answer are exchanged by copy and paste or by HTTP, and a channel opens |
| ST-24 | As a real-time developer, I want to see which step failed, so that I stop guessing | With wrong ICE servers, "Network path" is marked failed and says which pairs were tried |
| ST-25 | As a real-time developer, I want to force the relay, so that I know TURN works before my users need it | With "Relay only", the connection uses a relay candidate or fails with the TURN server's reason |
| ST-26 | As a game or whiteboard developer, I want to compare channel types, so that I choose the right one | The shared pad shows lost and late positions on an unreliable channel |
| ST-27 | As a media developer, I want to see what comes back, so that I can judge quality | The test picture returns with rate, loss and jitter beside it |
| ST-28 | As a broadcast developer, I want WHIP and WHEP, so that I can test my media server | Publishing and playing work against one public open-source server |
| ST-29 | As a media developer, I want to use my own camera and microphone, so that I can test real conditions | See below |
| ST-34 | As a media developer on Linux, I want the call inside the app, so that I have pictures and numbers in one window | With WebRTC found in the webview, Call opens in the app. Without it, "Open call in browser" still works |

### ST-29 Real camera and microphone
FR-81 to FR-86, BR-8, BR-9 · S14, S15

- Given a live connection, when I open Call, then the test picture is sent and my camera light is off.
- Given I turned camera and microphone on, when I see the check, then I see myself and the level of my voice, and the peer still gets the test picture.
- Given I chose "Send to the peer", then the peer gets both, and the connection bar says "Camera and mic on" until I stop.
- Given a call, when I mute, stop the camera or change device, then the connection stays open.
- Given a call, when I open another connection or another section, then camera and microphone turn off, and stay off when I come back.
- Given the camera is blocked, in use, missing or unplugged, then I read what is wrong and what to do, and sound goes on where it can.
- Given no camera or no microphone, then I can call with the other one.
- Given Linux, when I open Call, then "Open call in browser" opens the call page, and the app shows its state, steps and numbers.
- Given Windows or macOS, when I open Call, then it runs inside the app.
- Given the call page, when I end the call on either side, then both end and the camera light goes off.
- Camera light checked by eye on Windows, macOS and Linux: off after each way of ending the call.

## 6. Spikes

| ID | Question | Done when |
| --- | --- | --- |
| SP-1 | Can Rust hand 1,000 messages a second to the UI without freezing it? | Measured in a release build, with the grouping interval that works |
| SP-2 | Which WebRTC engine? Rust (`webrtc`, `str0m`) or the webview | A data channel echo and a relay-only connection on Windows, macOS and Linux; size added to the app; written recommendation |
| SP-3 | Does the decision in PRD §10.1 work? Windows and macOS inside the app; Linux with the call page in Firefox and Chromium. First check whether the facts there are still true | Own picture and voice sent and returned without echo on each. On Linux: a second connection to the same peer works beside the first one. On macOS: permission survives an update signed with the same certificate. What fails is written down with the cost of fixing it |
| SP-4 | `rust_socketio`, its fork `tf-rust-socketio`, or our own codec on the WebSocket engine? | Each tried against a Socket.IO 4 server: polling then upgrade, namespace, ack, unknown events, recovery, proxy; written recommendation |

**No early test of the call decisions.** The owner skipped the early tests of the Linux call page and the macOS certificate (SP-5 and
SP-6, 2026-12-29). SP-3 is now the first time they are tried, just before release 5. If one fails there, see PRD §10.1.

## 7. Ready and done

**Ready to build:** acceptance criteria agreed, screen in the approved prototype, open questions answered, dependency
finished.

**Done:** acceptance criteria checked one by one, checks in [agents.md](../../../agents.md) pass, both themes and
1024 × 640 looked at, keyboard pass, tests against the practice server, docs updated, and what was not checked is
written down.
