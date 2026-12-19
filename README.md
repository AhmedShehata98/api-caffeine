<p align="center">
  <img src="assets/images/logo/png/logo_128.png" alt="API Caffeine logo" width="96">
</p>

# API Caffeine

A fast, lightweight desktop API client for building, sending, organizing and
testing HTTP requests. Built with Flutter for Windows, macOS and Linux.

[Download the latest release](https://github.com/AhmedShehata98/api-caffeine/releases/latest) ·
[Change log](CHANGELOG.md) ·
[Product requirements](docs/PRD.md) ·
[Architecture](docs/ARCHITECTURE.md)

## Features

- **Requests:** params, headers, auth (Bearer, Basic, API key) and JSON, form or
  raw bodies. Cancel a request while it is in flight.
- **Responses:** status, time and size, highlighted JSON, raw view, headers and
  search. Check a response against a
  [JSON Schema](docs/features/response-schema-tests.md).
- **Collections:** save requests in a tree, then filter, rename and duplicate them.
- **Environments:** reuse values with `{{variables}}`. Secret values stay in your
  device's secure storage and are never sent to the API Caffeine backend.
- **Import:** paste a cURL command or choose a Postman v2.1 collection file.
- **[Pipelines](docs/features/pipelines/README.md):** run saved requests in order
  and pass values from one response to the next request.
- **Accounts:** sign up with GitHub and open your work on another computer. Email
  and password sign-in is coming soon.
- **Team collaboration:** organizations, teams, roles, invitation links, an audit
  log and live updates. See the
  [checklist](docs/features/collaboration/e2e-checklist.md).
- **Dark and light themes**, plus proxy, timeout and redirect settings.

### In development

- **MCP Lab:** connect to MCP servers over stdio or HTTP, call tools, read
  resources and prompts, and inspect the JSON-RPC traffic. OAuth for remote
  servers is not available yet. See the
  [progress log](docs/features/mcp-lab/implementation-progress.md).

## Keyboard shortcuts

| Keys         | Action                               |
| ------------ | ------------------------------------ |
| `Ctrl+Enter` | Send the request or run the pipeline |
| `Ctrl+S`     | Save                                 |
| `Ctrl+K`     | Filter requests                      |
| `Ctrl+F`     | Search in the response               |

The [pipeline guide](docs/features/pipelines/README.md#keyboard-shortcuts) lists
the pipeline editor shortcuts.

## Run from source

### Requirements

- [Flutter](https://docs.flutter.dev/get-started/install) on the stable channel,
  with Dart 3.13.7 or later and desktop support for your platform
- A Supabase project, or the
  [Supabase CLI](https://supabase.com/docs/guides/local-development) and Docker to
  run one locally
- On Linux: `libgtk-3-dev` and `libsecret-1-dev` to build, and a keyring at runtime

### 1. Get the code

```sh
git clone https://github.com/AhmedShehata98/api-caffeine.git
cd api-caffeine
flutter pub get
```

Generated code is committed. After changing a `freezed` or `json_serializable`
model, regenerate it:

```sh
dart run build_runner build --delete-conflicting-outputs
```

### 2. Start the backend

```sh
supabase start
supabase db reset
supabase status
```

`supabase db reset` erases the local database, then applies the migrations and
seed data. `supabase status` prints the API URL and anon key for the next step.

### 3. Run the app

```sh
flutter run -d windows --dart-define=SUPABASE_URL=http://127.0.0.1:54321 --dart-define=SUPABASE_ANON_KEY=<anon-key>
```

Use `macos` or `linux` in place of `windows` on those platforms. Both values are
required; without them the app opens on a missing configuration screen. Use only
the anon key, never the service-role key.

### GitHub sign-in

Email sign-in is disabled until the hosted project has an SMTP server. To use it
locally, set `emailSignInEnabledProvider` to `true` and open
<http://127.0.0.1:54324> to read the 6-digit codes. To test GitHub sign-in against
local Supabase:

1. Create a GitHub OAuth app with the callback URL
   `http://127.0.0.1:54321/auth/v1/callback`.
2. Add its credentials to `supabase/.env`, which Git ignores, then restart Supabase:

   ```dotenv
   SUPABASE_AUTH_EXTERNAL_GITHUB_CLIENT_ID=<client-id>
   SUPABASE_AUTH_EXTERNAL_GITHUB_SECRET=<client-secret>
   ```

3. On Windows, build the app once, then register the `api-caffeine://` links that
   return you to it:

   ```powershell
   powershell -File windows\register_url_scheme.ps1
   ```

A hosted Supabase project also needs:

- the GitHub provider and manual identity linking enabled, with
  `api-caffeine://auth-callback` in its redirect URLs
- email confirmation enabled, a minimum password length of 8 and anonymous
  sign-ins disabled
- before email sign-in is enabled: its own SMTP server, and the email templates from `supabase/templates/`, which
  show the 6-digit code

## Test and build

```sh
flutter analyze
flutter test
flutter build windows --dart-define=SUPABASE_URL=<url> --dart-define=SUPABASE_ANON_KEY=<anon-key>
```

Integration tests are skipped unless you pass a local Supabase URL and key:

```sh
flutter test test/integration --dart-define=SUPABASE_URL=http://127.0.0.1:54321 --dart-define=SUPABASE_ANON_KEY=<anon-key>
```

Pushing a `v*` tag runs the [release workflow](.github/workflows/build-desktop.yml),
which builds all three platforms and publishes the archives to GitHub Releases.

## Project structure

API Caffeine is a modular monolith. Each module exposes one public API file, and
other modules import only that file.

```text
lib/
├── app/        # App setup, routing and shell
├── core/       # Shared errors, network, database and UI
└── modules/    # Features: requests, collections, pipelines, ...
supabase/       # Database migrations, tests and seed data
test/           # Mirrors lib/
docs/           # Product, architecture and feature docs
```

It uses Riverpod for state, go_router for navigation, Dio for HTTP and Supabase
for data and accounts.

## Contributing

Read the [project rules](agents.md) and [architecture guide](docs/ARCHITECTURE.md)
before making changes. Database details are in the
[data model](docs/DATA_MODEL.md). Run `flutter analyze` and `flutter test` before
opening a pull request.
