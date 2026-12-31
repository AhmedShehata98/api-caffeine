# Streaming: UX specification

_Status: second design, waiting for the owner's review · Last updated: 2026-12-29_

Related: [PRD](PRD.md) · [Backlog](BACKLOG.md) · [UI guidelines](../../design/ui-guidelines.md), which win where this
file is silent.

**Look first:** [prototype/index.html](prototype/index.html), one file, opens in any browser. All traffic in it is
simulated. It shows all releases together; what ships when is in the backlog.

## 1. Idea

A stream is a conversation over time. The design has one place for each half of that sentence.

| Part | Question it answers |
| --- | --- |
| **Preview** (left, large) | What will my users see? |
| **Flow** (right) | Who sent what to whom, and how long did it take? |
| **Wave** (above both) | When did it happen? Drag it to go back to that moment |

Selecting something in one part selects it in the others. The layout is the same for all protocols, so learning one
teaches the rest.

### What changed since the first design

| First design | Problem | Now |
| --- | --- | --- |
| Six stacked bars above the content | The stream got what was left | One connection bar |
| Side list, preview and message list at once | Three panes in a 1024 px window | Two panes; connections moved to a home page and a switcher |
| Raw JSON as the main view on the right | Had to be read line by line | Flow: lanes and arrows with times. Raw is the second tab |
| A strip of bars that one could only look at | Decoration | The wave is also the control for going back in time |
| Orange on every active thing | Nothing stood out | Orange for the main action and the active tab. A person has one colour everywhere |
| Setup always visible | Took space while the stream was running | A side sheet, opened when needed |
| Empty screens before connecting | No guidance | "Ready when you are" lists what Connect will do |

## 2. What Material 3 says, and what was done with it

Read on m3.material.io on 2026-12-29.

| Guidance | Used here |
| --- | --- |
| [Desktop](https://m3.material.io/foundations/desktop/layout): several panes, side sheets without a scrim for tools beside the content, right-click menus, hover never the only way | Preview and traffic side by side; Set up and Fields are side sheets; context menus repeat actions that also have a button |
| [Panes](https://m3.material.io/foundations/layout/scaffold/panes) and [supporting pane](https://m3.material.io/foundations/layout/canonical-examples/supporting-pane): two panes are recommended, the main one about two thirds, a handle that snaps | Two panes, 400 px on the right, handle snaps at 360 and 412 px |
| [Segmented buttons](https://m3.material.io/components/segmented-buttons) are no longer recommended; use [connected button groups](https://m3.material.io/components/button-groups) | Preview switch and the WebSocket / Socket.IO switch |
| [Tabs](https://m3.material.io/components/tabs): primary for main destinations, secondary inside content | Protocols are primary tabs, the traffic pane has secondary ones |
| [Toolbars](https://m3.material.io/components/toolbars) for actions that belong to the page | "Test a failure" below the preview |
| [Split button](https://m3.material.io/components/split-button) for one action with variants | Disconnect, with ways to close |
| [Lists](https://m3.material.io/components/lists): segments with gaps, few dividers | Connections, setup, checks, network paths |
| [Colour roles](https://m3.material.io/styles/color/roles): primary for the most prominent, secondary container for selection | See the table above |
| [Shape](https://m3.material.io/styles/shape/corner-radius-scale): decorative shapes for avatars and images, not for text | Avatars, state icons and the loading indicator |
| [Motion](https://m3.material.io/styles/motion/overview): springy for small parts, calm for large ones | Bubbles and buttons spring; panes and text do not |
| [Type](https://m3.material.io/styles/typography/applying-type): display sizes for short text and numbers | Measured values, headings of a home page |

### Where this departs from the guidance

| Departure | Why |
| --- | --- |
| Buttons are 32 to 48 px, not 48 px everywhere | The app is dense and mouse-first; the UI guidelines set 40 and 32. M3 calls [density](https://m3.material.io/foundations/layout/grids-spacing/density) something to choose with care |
| Bubble avatars and times are smaller than body text | They repeat what Flow shows |

### Where this departs from the app's own guidelines

**Decided by the owner on 2026-12-29: these changes stay in Streaming.** The shared components and the
guidelines do not change.

| Now in the app | Here | In Streaming |
| --- | --- | --- |
| `SegmentedControl` | Connected button group | A local `ConnectedButtonGroup`; `SegmentedControl` stays as it is |
| Selected item: primary container | Selected chip or switch: secondary container. The nav rail and the open connection keep primary container | Used in this section only; not added to the guidelines |
| Panes meet at a line | Panes with 24 px corners and a gap | Used in this section only |

## 3. Structure

```
Nav rail: … MCP Lab · Streaming · Settings
Streaming
├── SSE        home ─► connection   Preview: AI answer · Notifications · Live values
├── WebSocket  home ─► connection   Preview: Chat · Live values      (WebSocket or Socket.IO)
└── WebRTC     home ─► connection   Preview: Messages · Shared pad · Call
```

- Routes: `/streaming/sse`, `/streaming/websocket`, `/streaming/webrtc` are the home pages; the open connection follows.
- A protocol tab returns to the connection that was open there. Clicking the active tab goes to its home.
- **Socket.IO is a kind of WebSocket connection.** Its previews, participants and delivery times are the same; only the setup and the packets differ. A fourth tab would repeat a whole section.

```
┌──────┬────────────────────────────────────────────────────────────────┐
│ Rail │  SSE   WebSocket 2 live   WebRTC              + New connection │
│      │ ╭────────────────────────────────────────────────────────────╮ │
│      │ │ ←  Support chat ▾   ∿∿──────∿∿∿────∿∿──●  ↑8 ↓13  ⚙ ⋮ [Disconnect ▾]
│      │ │    ● Live 0:36                                             │ │
│      │ ╰────────────────────────────────────────────────────────────╯ │
│      │ ╭ Preview ──────────────────────────╮ ┃ ╭ Traffic ───────────╮ │
│      │ │  Ali            │  Sara           │ ┃ │ Flow Raw Checks …  │ │
│      │ │       Hi! ▏     │ ▕ Hi!           │ ┃ │  Ali  Server  Sara │ │
│      │ │                 │                 │ ┃ │   ●─────►          │ │
│      │ │ [Write as Ali]  │ [Write as Sara] │ ┃ │   ◄22ms──●──38ms─► │ │
│      │ │      ( Test a failure: … )        │ ┃ │                    │ │
│      │ ╰───────────────────────────────────╯ ┃ ╰────────────────────╯ │
└──────┴────────────────────────────────────────────────────────────────┘
```

| Width of the section | Layout |
| --- | --- |
| 860 px or more, so also a 1024 × 640 window | Both panes |
| 1080 px or less | "Test a failure" becomes one button with a menu |
| Under 860 px | One pane at a time, switched with Preview / Traffic |

The app's minimum window stays 1024 × 640. The prototype adapts to smaller screens only so that it can be reviewed on a
phone.

## 4. Screens

Open a state directly by adding the name after `#` to the prototype's address.

| ID | Screen | See it in the prototype |
| --- | --- | --- |
| S1 | Home of a protocol | `#sse`, `#websocket`, `#webrtc` |
| S2 | Ready to connect | Any connection that is not live |
| S3 | Connection bar, wave, rewind | `#ws-chat`, drag the wave |
| S4 | Traffic: Flow and Raw | Right pane of any live connection |
| S5 | SSE previews | `#sse-answer`, `#sse-orders`, `#sse-metrics`, then Connect |
| S6 | Set up and Fields | The sliders button; "Fields" |
| S7 | WebSocket and Socket.IO: setup, sending | `#ws-prices`, `#io-chat` |
| S8 | Chat with participants | `#ws-chat`, `#io-chat` |
| S9 | Failures | `#sse-wrong-address`, `#sse-expired`, `#ws-refused`, `#ws-is-io`, `#rtc-no-relay` |
| S10 | WebRTC: way to the peer | `#rtc-practice`, Connect; then Path |
| S11 | Shared pad and call | `#rtc-practice`, preview switch |
| S12 | Checks | "Checks" on the right |
| S13 | Test a failure | Below the preview while live |
| S14 | Camera and microphone | `#rtc-camera`, `#rtc-camera-blocked`, Connect, then "Camera and mic" |
| S15 | Call in the browser (Linux) | `#rtc-linux`, Connect, "Open call in browser" |

### S1 Home of a protocol
- A heading, one sentence, and one large field: "Paste an address or a cURL command". Below it the app says what it recognised while the user types: "Socket.IO · GET, 2 headers from cURL · opens under WebSocket".
- Three practice cards. One click opens **and** connects, because the card says what will run and it stays on this computer.
- "Your connections": state, name, address, kind. The state mark differs in shape: filled is live, ring is idle, square is failed.
- Opening a pasted address does not connect.
- "New connection" in the top row leads here from anywhere. There is no dialog.

### S2 Ready to connect
- The preview shows what Connect will do: "Opens 2 connections, Ali and Sara, to …", "Sends a Bearer token for each", "Sends nothing until you write".
- Set up is open on the right; the address is in the connection bar.

### S3 Connection bar, wave and rewind
- **Name** opens a list of all connections with a search field (`Ctrl+K`). The current protocol comes first.
- **Wave:** the last 30 seconds. A ripple for each message, orange for sent and blue for received, larger for larger messages. Silence is a flat line with its length above it. A drop is a red cross. Dots mean "before the start". While connecting, one wave travels through.
- **Rewind:** drag, or use the arrow keys. The preview and the traffic show that moment, and a notice says "You see the preview as it was at 13:04:37" with "Back to live". The connection stays live and nothing is lost.
- **Numbers:** sent and received. Everything else is under Checks.
- **Disconnect** has a second half with ways to close: 1000, 1001, an own code, or dropping without closing.

### S4 Traffic
- **Flow:** a lane for each user and one for the server. For SSE: You and Server. For WebRTC: You, Signaling, Peer; messages between peers skip the signaling lane.
- One exchange is one row: the text, then the arrow to the server, then an arrow to each receiver with the time. An acknowledgement is a green arrow back with "ack 32 ms". One that is missing is a dashed red arrow that says "lost" or "no ack".
- Chunks of the same kind that follow each other are one row: "118 chunks · 18/s". Silences over 4 s are labelled.
- A row opens in place: what was sent, what each user received, the Socket.IO packet, and Copy, Send again, Save.
- **Raw:** every message on its own line with search. For protocol questions.
- Chips above filter by type or event, with counts.
- Both follow new messages until the user scrolls up, then show "12 new".

### S5 SSE previews
- **AI answer:** three large numbers that stay visible (to first text, chunks a second, total). Below them the question, the reasoning (open while thinking, stays foldable) and the text. A pause in the stream is marked inside the text where it happened: "1.4 s pause". The field at the bottom puts a new question in the body and connects again.
- **Notifications:** newest first. Level has a shape, an icon and a colour. Comments such as keep-alive are counted, not shown.
- **Live values:** one chart for each series with its own scale, and the latest value large.

### S6 Set up and Fields
- Side sheets in the right pane, so the preview stays visible. `Esc` closes them and focus returns.
- **Set up** is a list of sections. Each shows its present value ("/support · polling, then WebSocket"), so most questions are answered without opening one.
- Changing something while live shows "Used from the next connection" with "Reconnect to apply".
- **Fields:** one row for each field, with the value it finds now under it. "Send as" is the message template for the chat field. The preview redraws while typing. A path that finds nothing says "Nothing found in 15 messages".

### S7 WebSocket and Socket.IO
- A switch at the top of Set up: WebSocket or Socket.IO. Switching converts the address and keeps everything else.
- **WebSocket sections:** Participants, Params, Headers, Auth, Messages, Options (subprotocols, ping, largest message, close code, reconnect).
- **Socket.IO sections:** Participants, Socket.IO (namespace, path, transport, time to wait for an acknowledgement), Params, Headers, Auth payload, Saved events, Options.
- **Sending by hand:** below the traffic. Who, event name, arguments, "Ask for ack", saved events. For WebSocket only the text.
- **Handshake** for Socket.IO says how the session moved from polling to WebSocket.
- A note appears when a header is set: "Works here, not in a browser. A web page cannot set headers on a WebSocket."

### S8 Chat
- One window for each participant, side by side, up to four, each with its own field and Disconnect.
- Each person has a colour and an avatar shape, used in the chat, the lanes and Raw.
- Under an own message: the avatar of each receiver with the time, or in words "Waiting for Sara", "Not received by Sara" (after 5 s).
- A message shows once: the server's copy replaces the local one when the ID in "Send as" comes back.

### S9 Failures
A shape with an icon, the reason as a heading, an explanation, one main action, then the server's reply. The setup stays
as it was.

| Case | Heading | Main action |
| --- | --- | --- |
| Not a stream | This address does not return an event stream | Edit address |
| 401 or 403 (SSE) | The server answered 401 Unauthorized | Open Auth |
| WebSocket refused | The server refused to open a WebSocket | Depends on the reply; "Open Auth" by default |
| Socket.IO server, plain WebSocket | This is a Socket.IO server | Switch to Socket.IO |
| No WebRTC path | The two peers found no path to each other | Add a TURN server |
| Namespace refused | The server refused the namespace `/support` | Open Socket.IO settings |
| Not found (DNS) | The address could not be found | Edit address |
| Refused or timeout | The server did not answer | Connect again |
| Certificate | The server's certificate is not trusted | Connect again |
| Missing variable | `token` has no value in Development | Open Environments |
| Proxy | The proxy did not answer | Open Settings |

The last six are not in the prototype.

### S10 Way to the peer
- While connecting, the preview shows the four steps: Signaling, Network path, Encryption, Channels, each with time and result. A failed step stays there with the reason below it.
- **Path** keeps the steps, and lists each way with its result: In use, Works, No answer, Not tried. A missing TURN server is a row, not an absence.
- Offer and answer can be opened as text. Passwords in them are masked.

### S11 Shared pad and call
- **Shared pad:** what the user draws goes over an unreliable channel; the other side shows what arrived. Lost positions are red rings. "Simulated loss" goes from 0 to 60%. "Draw for me" does the same without a pointer.
- **Call:** a generated test picture with a clock, so delay is visible by comparing two times. No camera needed. A switch above it changes to the user's own camera and microphone (S14).

### S12 Checks
"2 of 3" as a large number, then each check with Passed, Failed or Waiting and the measured value. The tab shows "3/3" or
"1 failed". New connections start with checks that suit their type.

### S13 Test a failure
A toolbar below the preview, only while live. Each entry has a sentence that says what will happen and what to look for.
For Socket.IO: Drop and recover, Lose next, Unknown event, Burst of 50, Drop all.

### S14 Camera and microphone
In the prototype the person is a drawing, and no camera or microphone is used. Only "Play a sound" is real.

| Step | What the user sees |
| --- | --- |
| 1. Before | One button, "Turn on camera and mic", and three promises: only you see the check, never recorded, off when you leave |
| 2. Permission | "Waiting for permission", with what to choose if the system asks |
| 3. Check | Own picture, mirrored, marked "Only you see this". Camera, microphone with a moving level and "We can hear you", speaker with a test sound. "Send to the peer" is the only filled button |
| 4. Call | "You send" and "Came back" side by side, not mirrored, each with its sound level and a clock. Below: Mute, Stop camera, Hear the peer, Stop sending. Then round trip, loss, jitter, video and sound rate |

- **Side by side, not picture in picture.** This is a test tool: the two pictures are there to be compared.
- **The sign that the camera is on** is in the connection bar on every preview, with a red dot, an icon and, where there is room, words. A click goes to the call. The status bar says it too.
- **Mute and Stop camera** are split buttons: the arrow lists the devices. The label says what a click will do; the tile shows the state.
- **Hear the peer is off at first.** An echoing peer returns the user's own voice, and speakers would feed it back.
- **Leaving the call** turns both off and says so. Coming back shows "Your camera and mic are off" with one button. Using another program does not turn them off, because the app under test may be there.
- **Set up → Camera and sound:** size, pictures a second, codec, direction, clock, echo, noise, volume.
- **Rewind** shows the numbers of that moment, and says that video and sound are not recorded.

| Problem | Message | Action |
| --- | --- | --- |
| Blocked by the system | This computer does not let the app use the camera | Open system settings, Try again, Use the test picture |
| In use, before the call | Another app is using the camera | Choose another camera, Try again, Use the test picture |
| Unplugged or taken during the call | Integrated Camera was unplugged. Sound goes on, but the peer gets no picture | Use USB Camera |
| No device | "No camera" or "No microphone" in the list; the other one still works | – |

"Test a failure" adds "Camera taken" during the check and the call, and "Unplug camera" during the call.

On Linux the same check and call are in the user's browser: see S15.

At 1024 × 640 both pictures, the controls and the numbers fit without scrolling. In the check, "Send to the peer" moves
below the picture so that it stays in view.

### S15 Call in the browser (Linux)
FR-86, BR-9. Only Linux shows this; Windows and macOS have the call in the app (S14). In the prototype the browser window
is drawn. **"Prototype: look at The app / The browser"** switches between the two windows and is not part of the design.

| Step | In the app | In the browser |
| --- | --- | --- |
| 1. Before | "Calls open in your browser", why, and three promises: starts with the test picture, only this computer can open it, numbers stay here. "Open call in browser", "Copy link" for another browser | – |
| 2. Opening | "Waiting for your browser", with Copy link, Open again and Cancel | – |
| 3. Open | "The call is open in your browser" with the name of the tab, what is sent, what came back, End call, numbers | The test picture, sent and returned, with a switch to "Camera and mic" |
| 4. Permission | "The browser asks for permission" | The browser's own question. The page says "Choose Allow" |
| 5. Check | "You are checking picture and sound" | As S14, step 3 |
| 6. Call | "Your camera and mic" with the device names, Mute, Stop camera, End call, numbers | As S14, step 4, and End call |
| 7. End | "The call has ended", Open again | "The call has ended. You can close this tab" |

- **The app never looks as if it had the picture.** It names the tab, because an app cannot reliably bring a browser tab to the front.
- **Devices are chosen in the page only.** The app can mute and stop the camera, so that the user can do it without looking for the tab.
- **End call** ends the call on both sides. The connection itself stays open; Disconnect closes that too.
- **Stop sending** in the page goes back to the test picture; the call goes on.
- **Leaving the call in the app** turns camera and microphone off, as in S14. The page stays open and says why.
- The page uses the app's colours, theme and components, has one column and no navigation. The address shows no token.

| Problem | Message | Action |
| --- | --- | --- |
| The browser does not open | Your browser did not open. Copy the link and paste it into a browser on this computer | Copy link, Try again |
| Permission refused | Page: the browser does not let this page use the camera. App: the browser blocks camera and mic | Try again, Use the test picture |
| Tab closed or reloaded | App: The call page was closed. Camera and mic are off | Open again |
| Link opened a second time | Page: This link was already used | Go to the app, Open again |
| Camera unplugged | Page: as S14. App: "Integrated Camera was unplugged" | Choose another camera in the page |
| The app closes (not drawn) | Page: API Caffeine was closed. Camera and mic are off | – |

"Test a failure" adds "Browser does not open" before the call and "Close the tab" during it.

**To confirm in SP-2 and SP-3:** the design assumes that the call page makes its own connection to the peer, beside the one for
messages and the shared pad. The peer then sees two connections, and signaling by copy and paste is needed twice.

## 5. States

| State | Mark | Main button | Body |
| --- | --- | --- | --- |
| Not connected | ring, grey | Connect | What Connect will do, and Set up |
| Connecting | ring, blue, travelling wave | Cancel | Loading indicator, or the four WebRTC steps |
| Live | filled, green | Disconnect | Preview and traffic |
| Reconnecting | ring, amber, travelling wave | Disconnect | Nothing cleared, a notice above the preview |
| Closed | ring, grey | Connect again | Everything stays until the next connect; rewind still works |
| Connection lost | square, red | Connect again | The same, with the reason in a notice |
| Could not connect | square, red | Connect again | Failure (S9) |

### S16 to S21: LLM

Added with release 6, after the prototype; these screens are not in it.

- **S16 Home:** "Chat with a model" and providers as cards in three groups (Cloud, On this computer, Any other server),
  each with its logo or initial. One click opens a new chat. Then the practice model and "Your connections".
- **S17 Chat:** connection bar with the model field; a 66-character column; the question in a secondary bubble, the answer
  without one; under it the figures, Plain text, Copy and Retry. A floating toolbar holds the message field, Attach and
  the one filled button, Send, which changes shape and becomes Stop. `Enter` sends, `Shift+Enter` is a new line, `Esc` stops.
  Side pane "Set up | Traffic | Chats"; one pane at a time under 860 px.
- **S18 Set up:** provider, API format, region (Bedrock), base URL with "Sends to …", API key, model; then Instructions,
  Answer, Headers, Extra fields.
- **S19 Model field:** a combobox that filters the server's list and always offers "Use “typed”".
- **S20 Traffic and Chats:** Flow and Raw without Checks. Chats by date with rename, delete and "New chat".
- **S21 Failures**, shown under the answer: "The key was refused" · Check the key; "The address or the model was not found" ·
  Open Set up; other refusals in the provider's words · Retry; "Cut off at the output limit" · Answer settings; "The model
  refused"; "The answer ended early" · Retry; "Stopped"; "Is Ollama running?".

## 6. Components

| Need | Use |
| --- | --- |
| Buttons, tabs, rows, menus, snackbar, notices | `src/components/` as in the UI guidelines |
| Preview switch | `ConnectedButtonGroup`, local to Streaming (§2) |
| Message details | `CodeView` |
| Divider | `react-resizable-panels`, as in MCP Lab |
| **New in the module** | Wave (canvas), flow row, raw row (both lists draw only visible rows), participant window, person avatar with a shape, step row, setup section, call tile with sound level, split button for devices |

Ask before moving any of them to `src/components/`. GraphQL subscriptions may want Flow and Raw.

The prototype redraws the wave 20 times a second, also when nothing happens. The app should draw it only while the pane
is visible.

## 7. Keyboard and accessibility

| Keys | Action |
| --- | --- |
| `Ctrl+K` | Switch connection |
| `Ctrl+Enter` | Connect, or send from a message field |
| `←` `→` on the wave | One second back or forward; `Page Up` and `Page Down` five; `End` or `Esc` back to live |
| `←` `→` on the handle | Resize the panes; `Enter` switches between narrow and wide |
| `Enter` on a bubble or row | Select it everywhere |
| `Shift+F10` | Context menu |
| `Esc` | Close the menu or sheet; focus returns |

- State changes are announced ("Support chat: Live"). Messages are not; there can be hundreds a second.
- Arrows in Flow carry text ("22 ms", "lost", "no ack"). Colour only repeats.
- The camera sign has text for screen readers at every width. Turning camera or microphone on and off is announced.
- Dragging always has another way: keys for the wave and the handle, "Draw for me" for the pad.
- The wave is a slider with a spoken value: "14 s ago". All it shows is also in Flow.
- Reduced motion: no springs, no shape changes. The wave still advances because it is data.

## 8. What was checked

In the prototype on 2026-12-29, in Chromium, by the designer:

- **By script**, at 1440 × 900 and 1024 × 640, both themes, every connection idle, live, with details open and closed, all tabs and all setup sections: text contrast, controls without a name, clipped or overflowing controls. Found and fixed: one text under 4.5:1 and two clipped labels.
- **By hand:** rewind by dragging and by keys, context menu, `Ctrl+K`, `Ctrl+Enter`, resizing by keys, drop and resume (SSE), drop and recover, a missing acknowledgement, a lost message with three participants, the switch from WebSocket to Socket.IO, pasted cURL, all prepared failures, the shared pad and the call.
- **Camera and microphone (S14), added later the same day:** the script ran again on everything, with the intro, check, call, muted and device menu states, and found nothing. By hand: mute, stop camera, no microphone, blocked, taken before and during the call, unplugged, leaving and coming back, network cut, rewind. Found and fixed: call controls out of view at 1024 × 640, wrong video numbers after the call and while rewinding, and "Connection lost" running into the time.
- **Call in the browser (S15), added last:** the script ran on 24 states of both windows, at 1440 × 900 and 1024 × 640, both themes; all fit without scrolling. The older screens ran again at 1024 × 640, both themes, and found nothing. By hand: focus after opening, closing and muting, leaving the call, ending it from both windows, network cut, rewind, reload.
- **Small sizes:** 800 and 400 px, chat and home page only.

**Not checked:** a screen reader, a full keyboard pass, axe, forced colours, real servers, a real camera or microphone, speed in the app's webview,
and **any real user**. The owner approved this design before S14 and S15 were added; nobody else has seen it. S15 was not tried in a real Linux browser.

## 9. Questions for the test with developers

1. "Your chat server uses this format. Make it show up as a chat." Do they find Fields?
2. "Sara did not get a message. Find out what happened." Do they use the preview, Flow or Raw?
3. "Something went wrong 20 seconds ago. Show me." Do they discover that the wave can be dragged?
4. "This call does not connect at the office. Why?" Do they understand the four steps?
5. Can they read a Flow row without an explanation?
6. Would they use this instead of what they use now, and for what?

## 10. How the built screens differ

Releases 1 and 2 were matched to the prototype on 2026-12-30. These differences are on purpose.

| Topic | In the app |
| --- | --- |
| "New connection" | Shown on every screen and opens a blank connection |
| Composer | At the bottom of the traffic pane, so it is not there before there are messages or while Set up or Fields is open. Folded at first for WebSocket, open for Socket.IO |
| Search | In Raw only; `Ctrl+F` opens Raw |
| Changes not applied | "Reconnect to apply" is in the Set up footer. While Set up is closed, its button has a dot and says so |
| Long states | Silence, unanswered pings and a close by the server are banners above the preview. A connection that cannot be saved has a "View only" tag in the bar and the reason in Set up |
| Message details | Stay below the list, not inside the row, so rows keep known heights |
| AI answer | Plain text, not Markdown; no question bubble and no field for a new question |
| Practice | Two WebSocket cards; there is no Socket.IO practice server. The Chat card opens one user |
| Not built | WebRTC, Checks, Handshake, "Test a failure", "Send again" on a Flow row |

### Surfaces

The panes need two steps between page and pane in both themes, so the section names its own
(`src/styles/streaming.css`). Dark uses the surface containers as they are. In light, the page is 55% of the
highest container in surface, panes are the lowest container and wells the low container, so panes stand out
without a border.
