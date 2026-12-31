# API Caffeine — Product Requirements Document (MVP)

_Status: Draft · Last updated: 2026-12-26_

Related docs:

- Architecture: [ARCHITECTURE.md](ARCHITECTURE.md)
- Data model: [DATA_MODEL.md](DATA_MODEL.md)
- Design progress (Stitch): [design/stitch-mvp-progress.md](design/stitch-mvp-progress.md)
- Agent / coding rules: [../agents.md](../agents.md)
- Implementation plan: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md)
- MCP Lab spec: [features/mcp-lab/feature-specification.md](features/mcp-lab/feature-specification.md)

---

## 1. Overview

**API Caffeine** is a lightweight desktop API client built with Tauri. Developers
use it to build, send, organize and inspect HTTP requests, in the style of
Postman or Insomnia but faster and simpler.

**Product goal:** make connecting, running and validating API calls simple,
fast and reliable, with a clean developer experience.

## 2. Problem

Existing API clients are heavy: slow start-up, crowded UIs and many features
most developers never use. Developers want a tool that opens fast, keeps the
request/response loop tight, and shows only what matters.

## 3. Target Users

| Persona                     | Needs                                                                                                      |
| --------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Backend developer           | Quickly hit local and staging endpoints, switch environments, inspect JSON responses                       |
| Frontend / mobile developer | Explore an API, check payloads and status codes, import existing Postman collections or cURL commands      |
| QA engineer                 | Organize requests into collections and re-run them against different environments                          |
| MCP server developer        | Connect to an MCP server, call its tools, read its resources and prompts, and see the raw JSON-RPC traffic |

## 4. Goals and Non-Goals

### Goals (MVP)

1. Send any HTTP request and inspect the response within one screen.
2. Organize requests into collections inside a project.
3. Reuse values across requests with environments and `{{variables}}`.
4. Bring existing work in by importing cURL commands and Postman v2.1 collections.
5. Feel fast and polished on desktop, in dark and light themes.
6. Test and debug MCP (Model Context Protocol) servers in the same app (MCP Lab, §5.9; delivered after the HTTP MVP).

### Non-Goals (future iterations)

Request history, pre-request / test scripts, collection runner, mock servers,
monitors, gRPC, OAuth2, code generation, offline sync,
cookie editing, client certificates, console, response visualizer.

---

## 5. Scope — MVP Features

Each feature maps to a module under `src/modules/`.

### 5.1 Workspace shell (`src/app-shell/`, `src/components/`)

- Nav rail (Collections, Environments, Settings) with theme toggle, help and the user avatar at the bottom.
- Top bar with request tabs (method pill, name, unsaved dot, close) and a "+" new-tab button.
- Environment dropdown in the top bar; layout toggle; overflow menu.
- Status bar showing state ("Ready"), active environment + base URL, and proxy state.
- Empty-workspace welcome screen.

### 5.2 Collections (`modules/collections`)

- Create, rename, delete collections.
- Tree view of collections and their requests with method pills.
- Filter requests (`Ctrl+K`).
- Context menu: rename, duplicate, delete.
- Collection overview page.
- Deleting a collection or request closes its open tabs and drops their unsaved edits, also when a teammate deletes it.

### 5.3 Request builder (`modules/requests`)

- Method selector: GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS.
- URL field with `{{variable}}` autocomplete; unresolved variables shown as amber chips.
- Tabs: **Params**, **Headers**, **Auth**, **Body**.
  - Params / Headers: key–value table with enable toggle.
  - Auth: None, Bearer token, Basic auth, API key.
  - Body: none, JSON (code editor with highlighting), form-data, x-www-form-urlencoded, raw text.
  - Every JSON input closes brackets and quotes, suggests the names already used and `true` / `false` / `null`, says what is wrong while you type, and has **Format JSON** (`Shift+Alt+F`). `{{variables}}` count as values.
- Send (`Ctrl+Enter`) and cancel an in-flight request.
- Save request to a collection; unsaved changes marked on the tab.

### 5.4 Response viewer (`modules/requests`)

- Status chip colored by class (2xx green, 3xx blue, 4xx amber, 5xx red), time, size.
- Tabs: **Body** (pretty JSON with highlighting, raw view), **Headers**.
- Search inside the response (`Ctrl+F`), copy body.
- Loading state, and clear error states (timeout, DNS / connection failure, invalid URL).

### 5.5 Environments (`modules/environments`)

- Create, rename, delete environments per project.
- Variable table: key, value, secret flag (masked), enabled.
- Select the active environment from the top bar.
- Variables resolve in URL, params, headers, auth and body.

### 5.5.1 GraphQL requests (`modules/graphql`)

Added after the MVP. Full requirements and delivery slices: [features/graphql/feature-specification.md](features/graphql/feature-specification.md).

- "New GraphQL request" creates a request inside collections, marked with a `GQL` pill. It is always sent with POST.
- Query editor with highlighting, a variables panel, and a picker when the document has several operations.
- The response says whether the operation worked, partly worked, failed or was not GraphQL, and lists the errors.
- Not yet available: schema docs and autocomplete, building queries by ticking fields, pipeline steps, subscriptions.

### 5.6 Import (`modules/import`)

- Paste a cURL command → new request.
- Choose a Postman v2.1 collection file → new collection with requests.
- Show a summary of what was imported and what was skipped.

### 5.7 Settings (`modules/settings`)

- Theme: dark (default) / light / system.
- Request defaults: timeout, follow redirects.
- Proxy: off / custom proxy URL.
- Settings are stored on the device.

### 5.7.1 App updates (`modules/updates`)

- Installed builds look for a newer release at start and every hour, and download it in the background. The check uses the proxy setting.
- A small circle above the user avatar shows the download, then a download arrow. Its tooltip names the new version.
- Settings has an Updates section: the running version, the state of the update, and a button to check now.
- Nothing is installed until the user clicks the arrow or "Install and restart" in Settings. The app asks about unsaved work, installs and restarts.
- After the restart, a "What's new" dialog shows the release notes of the new version once. Closing it marks them as read. They come from the version's section in `CHANGELOG.md`.
- Updates are signed; the app rejects anything not signed with the project's key.
- The Arch Linux package is updated by hand.

### 5.8 Account (`modules/auth`)

- **Sign-in is required.** Without a session the app shows a full-screen **Log in** / **Create your account** page; there is no guest mode.
- **Methods:** Continue with GitHub, or email and password. The build setting `VITE_EMAIL_SIGN_IN=false` shows email and password disabled as "coming soon".
- **Profile:** email, full name and an optional picture (PNG, JPEG or WebP, up to 2 MB). Email sign-up asks for them; GitHub provides them.
- **Email sign-up** opens the app at once; the email is not verified. If the Supabase project has "Confirm email" on, the app asks for the emailed 6-digit code first.
- **Forgot password** emails a 6-digit code, then asks for a new password (at least 8 characters). The hosted project needs an SMTP server for this.
- The first sign-in creates a personal organization and a default project ("My Workspace").
- **GitHub:** the browser opens GitHub, then returns to the app. While waiting, the page shows "Waiting for GitHub" with Cancel.
- Clicking the **user avatar** opens an **Account dialog** with the picture, full name, email and **Sign out**. Signing out closes the open tabs and returns to the Log in page.
- The avatar shows the user's picture, or the initial of their name (else email).
- **Guest sessions from older versions** see the same page with a note that their work will be kept. Signing up by email or GitHub upgrades that user in place. Logging in to another account warns first that the guest data is not carried over.
- An invitation link opened while signed out waits until the user has signed in.
- Errors (wrong password, wrong or expired code, email already registered, sign-in cancelled, network) show clear messages.
- Editing the profile after sign-up and merging guest data into an existing account are post-MVP.

### 5.9 MCP Lab (`modules/mcp_lab`) — post-MVP milestone M7

Full requirements: [features/mcp-lab/feature-specification.md](features/mcp-lab/feature-specification.md).

- Connect to MCP servers over stdio (a local command) or Streamable HTTP (a URL); SSE as a deprecated legacy option.
- Both protocol eras: `legacy` (default, `initialize`) and `modern` (2026-07-28, `server/discover`).
- Tools (schema form + raw JSON args), resources (read, subscribe), prompts (render messages).
- Protocol transcript, Network view (HTTP) and Console view (server stderr).
- Server catalog stored in Supabase per project; secret values stay on the device.
- OAuth for remote servers; server-initiated requests (elicitation, sampling, roots), tasks and multi-round tool calls.
- Reuses environments (`{{variables}}`), tabs, status bar and collections.
- The MCP client is part of the Rust core (`src-tauri/crates/core/src/mcp/`). Starting a local server always needs the user's approval on each device.

### 5.10 Team collaboration (`modules/organization`, `team`, `project`, `audit`)

Full checklist and proof: [features/collaboration/e2e-checklist.md](features/collaboration/e2e-checklist.md).

- **Organizations** are personal (one default project, no members) or company (members, teams, projects). A personal organization converts to a company once, one way. Deleting is soft: the owner types the name, and can restore within 30 days.
- **Roles:** organization owner / admin / member; team lead / member; project editor / viewer. The effective project role is the highest of the direct and team roles; owners and admins reach every project.
- **Invitations** are links (`api-caffeine://invite/<token>`, 7 days by default, accepted by any signed-in user); paste a link in "Join with invitation link…" or open it from the OS.
- **Audit log** (owners and admins): append-only, field names only, kept 90 days.
- **Live updates:** collections, requests, environments and pipelines update for everyone in the project; avatars show who is online.
- **Switching** organization or project closes all request tabs; it asks first if any has unsaved edits.
- **Conflicts and access changes:** saving over someone else's change asks Load theirs or Overwrite; a lowered role shows a banner; removal returns to a project the user can open and keeps unsaved edits on the device.
- Secret values never reach the server or the audit log; a request that needs a secret missing on this device does not send.

---

### 5.11 Streaming (`modules/streaming`)

Full requirements: [features/streaming/PRD.md](features/streaming/PRD.md). Released in 3.3.0.

- A nav rail section for server-sent events: paste an address or a cURL command, set up headers, auth and body, and connect.
- Every event, comment and drop is listed as it came, with filters by type, search and the message's own text.
- Connections are saved in the project; typed secrets stay on the device.
- An **LLM** tab chats with a model over SSE: a provider or any server, API key, model list or typed name, Markdown answers, images, the raw traffic beside it, and chats kept on the device.
- Reconnect with `Last-Event-ID` is optional. Leaving the project, signing out or closing the app asks first and ends live connections.
- Previews, Flow, checks, failure tests and a practice server.
- WebSocket and Socket.IO, as several users at once.
- WebRTC data channels: signaling with a practice peer, by copy and paste or by HTTP; STUN and TURN with a relay-only test; the four steps to the peer with every way tried; messages and a shared pad.
- Audio and video calls (in the browser on Linux; not yet tried on Linux or macOS), WHIP and WHEP.

---

## 6. User Stories

| ID    | As a…                | I want to…                                         | So that…                                                 |
| ----- | -------------------- | -------------------------------------------------- | -------------------------------------------------------- |
| US-1  | developer            | send a request and see status, time, size and body | I can check an endpoint quickly                          |
| US-2  | developer            | save requests into collections                     | I can reuse them later                                   |
| US-3  | developer            | define `{{baseUrl}}` per environment               | I can switch between local and staging in one click      |
| US-4  | developer            | paste a cURL command                               | I can reproduce a request from docs or browser dev tools |
| US-5  | developer            | import a Postman collection                        | I can move my existing work over                         |
| US-6  | developer            | use keyboard shortcuts                             | I can work without the mouse                             |
| US-7  | developer            | read large JSON responses smoothly                 | the app stays responsive with real payloads              |
| US-8  | developer            | mark variables as secret                           | tokens are not shown on screen                           |
| US-9  | new user             | sign up with GitHub or my email                    | my work is saved to my account                           |
| US-10 | registered user      | log in on another computer                         | I see the same collections and environments              |
| US-11 | MCP server developer | connect to my server and call a tool from a form   | I can test it without an LLM host                        |
| US-12 | MCP server developer | see every JSON-RPC message and the server's stderr | I can find protocol errors quickly                       |

---

## 7. Non-Functional Requirements

| Area           | Requirement                                                                                                                                                   |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Platforms      | Desktop first: Windows, macOS, Linux                                                                                                                          |
| Performance    | Cold start under 2 s; UI stays at 60 fps; a 5 MB JSON response opens without freezing the UI (parse in Rust, not in the webview)                                     |
| Reliability    | Requests can be cancelled; timeouts are configurable; no crash on malformed responses                                                                         |
| Errors         | Infrastructure errors never reach the UI raw; they are mapped to `Failure` types with clear messages                                                          |
| Security       | Supabase Row Level Security on every table; only the anon key ships in the app; secret values stay on the device (OS secure storage) and are masked in the UI |
| Accessibility  | Keyboard navigation for all main actions; text contrast meets WCAG AA in both themes                                                                          |
| UI consistency | Follows the shell standard in the design doc: `Ctrl` in all hints, no text wrapping, fixed method-pill width                                                  |

---

## 8. Design

- Material 3 Expressive, orange brand seed `#FF6A00`, dark theme first, light theme second. Primary is `#FF6A00` in dark mode and `#B84D00` in light mode.
- Fonts: Google Sans Flex (headlines), Inter (UI), JetBrains Mono (URLs and code), bundled as assets.
- Method and status colors defined as tokens in `src/styles/tokens.css`.
- The tokens are the source of truth for colors and take precedence over Stitch references; see the [UI guidelines](design/ui-guidelines.md).
- 12 MVP screens designed in Stitch; see the screen inventory in
  [design/stitch-mvp-progress.md](design/stitch-mvp-progress.md).

## 9. Technical Summary

- Tauri v2: React + TypeScript UI, Rust core; modular monolith (see [ARCHITECTURE.md](ARCHITECTURE.md)).
- Server data: TanStack Query · Client state: Zustand · Routing: TanStack Router · Styling: Tailwind CSS.
- HTTP requests, pipelines, MCP sessions, imports and device storage run in Rust (`reqwest`, `tokio`).
- Database: Supabase (PostgreSQL); schema in [DATA_MODEL.md](DATA_MODEL.md), migrations in `supabase/migrations/`.
- Full stack: see **Core stack** in [../agents.md](../agents.md).

---

## 10. Open Questions

| #   | Question                                                                                                                                                                                                                                                                                                          | Impact                           |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| Q1  | ~~Is sign-in required for the MVP?~~ **Resolved (changed 2026-12-19):** yes. Sign-in is required, with GitHub or email and password (see §5.8).                                                                                                                                                          | Auth module with a full-screen sign-in page |
| Q2  | ~~Should the app work offline?~~ **Resolved:** out of scope for the MVP (online-only); revisit after M6. With Supabase only, collections need a network connection to load.                                                                                                                                       | Local cache deferred             |
| Q3  | ~~Should secret variables be stored in Supabase or only on the device?~~ **Resolved:** secret values stay on the device (OS secure storage); Supabase stores the key and `secret` flag with a placeholder value. See [MCP Lab spec §6.4](features/mcp-lab/feature-specification.md#64-data-persistence-proposed). | Security and sync behavior       |
| Q4  | ~~Where does shared code live?~~ **Resolved:** in `src/lib/`; shared Rust logic is in `src-tauri/crates/core/`. | Folder structure |

---

## 11. Milestones

| #   | Milestone         | Contents                                                                                           |
| --- | ----------------- | -------------------------------------------------------------------------------------------------- |
| M1  | Foundation        | Theme, fonts, shell layout, routing, Supabase setup, error types                                   |
| M2  | Request loop      | Request builder, send / cancel, response viewer                                                    |
| M3  | Organize          | Collections, saving requests, tabs with unsaved state                                              |
| M4  | Environments      | Environments manager, variable resolution and autocomplete                                         |
| M5  | Import & Settings | cURL and Postman import, settings screen                                                           |
| M6  | Account & Polish  | Account flow (§5.8), light theme, keyboard shortcuts, performance pass, tests |
| M7  | MCP Lab           | MCP Lab (§5.9) in four slices: core lab, remote auth, interactions, API Caffeine integration         |

## 12. Success Metrics

- Time from app start to first response under 10 s for a new user.
- No UI freeze on a 5 MB JSON response.
- 95%+ of sample Postman v2.1 collections import without errors.
- Crash-free sessions above 99.5%.
