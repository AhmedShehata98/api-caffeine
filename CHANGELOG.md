# Change log

## [v3.3.0](https://github.com/AhmedShehata98/api-caffeine/releases/tag/v3.3.0) · 2026-12-31

### New

- Streaming, a new section for testing live connections: server-sent events, WebSocket, Socket.IO and WebRTC (data channels and calls), with previews, every message as it came, checks, failure tests and a practice server.
- LLM chat inside Streaming. Pick OpenAI, Anthropic, Google Gemini, AWS Bedrock, another provider or your own server, add your key and chat, with the raw traffic beside the answer. A practice model needs no key.
- JSON inputs now suggest, check as you type and format.

### Good to know

- Your API keys and chats stay on this device. Chats are not encrypted.
- Calls on Linux and macOS have not been tried yet. On macOS, the app may ask for the camera and microphone again after an update.

## [v3.2.1](https://github.com/AhmedShehata98/api-caffeine/releases/tag/v3.2.1) · 2026-12-28

### New

- You can now create an account and log in with your email and a password. New accounts open at once, without a code by email.

### Fixes

- On Linux, the AppImage version now opens when you finish signing in with GitHub or follow an invitation link. Before, only the other Linux packages did.

## [v3.2.0](https://github.com/AhmedShehata98/api-caffeine/releases/tag/v3.2.0) · 2026-12-28

### New

- GraphQL requests. Choose "New GraphQL request" to write a query with variables inside your collections. The response says whether it worked, partly worked or failed, and lists the errors.
- Postman collections now keep the query and variables of GraphQL requests.

### Fixes

- `Ctrl+Enter` in an editor now only sends the request, without adding a line.
- On macOS and Linux, local MCP servers now stop when the app is killed.

### Good to know

- Versions before 3.2.0 show a GraphQL request with an empty body and cannot change its type. Update to edit it.
- Schema docs, pipelines and subscriptions for GraphQL are not available yet.

## [v3.1.3](https://github.com/AhmedShehata98/api-caffeine/releases/tag/v3.1.3) · 2026-12-26

### Fixes

- On Windows, the setup and uninstall programs now show the API Caffeine icon.

## [v3.1.2](https://github.com/AhmedShehata98/api-caffeine/releases/tag/v3.1.2) · 2026-12-24

### Fixes

- The theme you choose now stays when your system switches between light and dark. Choose System in Settings to follow it. If the app changed your theme before, choose it once more.

## [v3.1.1](https://github.com/AhmedShehata98/api-caffeine/releases/tag/v3.1.1) · 2026-12-24

The app can now update itself. Install this version by hand; later versions arrive in the app.

### New

- Updates download in the background. A small circle above your avatar shows the progress, then a download arrow. Nothing is installed until you click it, and the app asks about unsaved work first.
- Settings has an Updates section with the running version and a "Check for updates" button.
- After an update, a "What's new" dialog shows the release notes once.
- A full-screen notice says when you are offline or our servers do not answer. The app checks again by itself, and your open work stays on this device.

### Changes

- The status bar shows the real connection: Ready, Online or Offline.
- Pages, dialogs and the navigation rail have smoother motion. It is off when your system asks for reduced motion.
- The sign-in page has a new look and lists the main features.
- When your system switches between light and dark, the app switches too.

### Good to know

- On Arch Linux, keep updating the package by hand.

## [v3.0.1](https://github.com/AhmedShehata98/api-caffeine/releases/tag/v3.0.1) · 2026-12-24

### Changes

- The UI follows Material 3 and WCAG 2.2 AA more closely.
- The app asks before switching project, signing out or closing drops unsaved work.
- The selected environment is kept per project, and cleared when it is deleted.
- Viewers can no longer edit pipelines.
- MCP Lab starts local servers behind Windows `.cmd` shims such as `npx`.
- The whole proxy address is used, and redirects 307 and 308 are followed for every method with a body.
- cURL import reads combined flags and keeps URL fragments.
- Dated `Retry-After` values are understood.

## [v3.0.0](https://github.com/AhmedShehata98/api-caffeine/releases/tag/v3.0.0) · 2026-12-23

API Caffeine is rebuilt with Tauri (a Rust core and a React UI) in place of Flutter.

### Before you update

- 3.0 installs beside 2.0. Both can stay installed, and 3.0 never changes or deletes 2.0's files.
- Sign in once in 3.0. Your 2.0 sign-in is not copied.
- If you used an older version as a guest, sign up in 2.0 first, then sign in to 3.0.
- On Windows, the first start copies your settings, MCP Lab preferences, last project, unsaved
  requests, environment secrets, MCP server secrets and launch approvals from 2.0. A dialog lists
  what was copied and what was not.
- On macOS and Linux, secrets are not copied. Enter them again in 3.0.
- 3.0 takes over `api-caffeine://` links from 2.0.

### Installers

- Windows: `.exe` setup or `.msi`. Install one of them, not both.
- macOS: `.dmg` for Apple Silicon. Intel Macs are not supported; stay on 2.0.
- Linux: `.AppImage`, `.deb`, `.rpm` and an Arch package.
- The installers are not signed, so Windows and macOS show a warning. Updates are manual.

### Changes

- MCP Lab: connect to MCP servers over stdio or HTTP, use tools, resources and prompts, and
  inspect the traffic. Resource subscriptions and OAuth are not available yet.
- Requests no longer send a `User-Agent` header by default, and now send `Accept: */*`.
- The macOS app is no longer sandboxed, so that it can stop local MCP servers cleanly.
- If the app is killed or crashes on macOS or Linux, a local MCP server it started can keep running.

## [v2.0](https://github.com/AhmedShehata98/api-caffeine/releases/tag/v2.0) · 2026-12-19

### Breaking changes

- Sign-in is now required, and guest mode is removed. Guests from older versions
  can continue with GitHub and keep their work.
- v2.0 needs the new database schema. Self-hosted Supabase projects must apply
  the migrations together with the app update; older app versions do not work
  with the new schema.

### Accounts

- Sign up and log in with GitHub on a new full-screen page.
- See your name, picture and email in the Account dialog.
- Email and password sign-in is shown as "coming soon" and is not available yet.

### Team collaboration

- Work in personal or company organizations with teams, projects and roles.
- Invite people with a link, and see who is online in a project.
- See changes to collections, requests, environments and pipelines live. When a
  request save conflicts, load the other version or overwrite it.
- Review an audit log that records field names only and keeps 90 days.
- Secret values stay on each device. A request that needs a missing secret is
  not sent.

### Request tabs

- Switching organization or project closes the open tabs, and asks first when
  edits would be lost.
- Deleting a collection or request closes its tabs, also when a teammate
  deletes it.

See the [collaboration checklist](docs/features/collaboration/e2e-checklist.md)
and the [hosted Supabase settings](README.md#github-sign-in).

## [v1.31.2](https://github.com/AhmedShehata98/api-caffeine/releases/tag/v1.31.2) · 2026-12-14

### Desktop motion and accessibility

- Navigate between screens, expand collections, and open or close request tabs
  with shorter transitions that respect system accessibility preferences.
- Reset a split pane smoothly and interrupt the reset by dragging the divider.
- See sending and cancellation controls immediately. Fast requests skip the
  progress indicator, and response status updates keep large editors in place.
- Improve contrast, layout and keyboard feedback across dark and light themes.

See the [desktop motion guide](docs/design/motion.md) for Windows profiling
results and remaining high-refresh display checks.

## [v1.31.0](https://github.com/AhmedShehata98/api-caffeine/releases/tag/v1.31.0) · 2026-12-13

### Pipelines

- Inspect a step in Config, Inputs, Outputs, Tests, or Advanced. Select a
  preflight issue to jump to the affected control.
- Search response fields from a schema or a masked sample. Copy a reference
  without copying response values, or edit a binding directly in an override.
- Check URL overrides and missing environment values before a run. Review
  body format, invalid JSON, and repeated query parameters in request diagnostics.
- Keep unsaved drafts when navigating between screens. Pending edits now
  trigger recovery prompts during desktop close, sign-out, and account changes.
- Navigate step results with the keyboard. The console loads menu rows on
  demand and defers long previews until they scroll into view.

See the [pipeline guide](docs/features/pipelines/README.md) for a walkthrough
and shortcuts. The [implementation log](docs/features/pipelines/IMPLEMENTATION_PROGRESS.md)
includes Windows measurements and outstanding desktop checks.
