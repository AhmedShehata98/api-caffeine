<p align="center">
  <img src="src/assets/logo_256.png" alt="API Caffeine logo" width="96">
</p>

# API Caffeine

A fast, lightweight desktop API client for building, sending, organizing and
testing HTTP requests, for Windows, macOS and Linux.

Built with [Tauri](https://v2.tauri.app/), React and Rust.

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
- **Accounts:** sign up with GitHub or your email and open your work on another
  computer.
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

- Node.js 26 and Rust 1.100 or later
- The [Tauri system packages](https://v2.tauri.app/start/prerequisites/) for your platform
- A Supabase project, or the
  [Supabase CLI](https://supabase.com/docs/guides/local-development) and Docker to
  run one locally

### 1. Get the code

```sh
git clone https://github.com/AhmedShehata98/api-caffeine.git
cd api-caffeine
npm ci
```

### 2. Start the backend

Skip this step if you use a hosted Supabase project.

```sh
supabase start
supabase db reset
supabase status
```

`supabase db reset` erases the local database, then applies the migrations and
seed data. `supabase status` prints the API URL and anon key for the next step.

### 3. Run the app

Copy the example settings:

```sh
cp .env.example .env.local
```

Set these values in `.env.local`, which Git ignores:

| Setting | Value |
| ------- | ----- |
| `VITE_SUPABASE_URL` | The API URL, `http://127.0.0.1:54321` for local Supabase |
| `VITE_SUPABASE_ANON_KEY` | The anon key. Never use the service-role key |
| `VITE_EMAIL_SIGN_IN` | Optional. `false` turns off email and password sign-in |

Then start the app:

```sh
npx tauri dev
```

### Sign-in

The app needs an account. With local Supabase, the quickest way is email: create an
account with any address, no confirmation needed. Password reset codes arrive at
<http://127.0.0.1:54324>.

To use GitHub sign-in with local Supabase:

1. Create a GitHub OAuth app with the callback URL
   `http://127.0.0.1:54321/auth/v1/callback`.
2. Add its credentials to `supabase/.env`, which Git ignores, then restart Supabase:

   ```dotenv
   SUPABASE_AUTH_EXTERNAL_GITHUB_CLIENT_ID=<client-id>
   SUPABASE_AUTH_EXTERNAL_GITHUB_SECRET=<client-secret>
   ```

GitHub returns you to the app through an `api-caffeine://` link. On Windows and
Linux, `npx tauri dev` registers these links. On macOS, only an installed app can
open them.

A hosted Supabase project also needs:

- the GitHub provider and manual identity linking enabled, with
  `api-caffeine://auth-callback` in its redirect URLs
- email confirmation enabled, a minimum password length of 8 and anonymous
  sign-ins disabled
- before email sign-in is enabled: its own SMTP server, and the email templates
  from `supabase/templates/`, which show the 6-digit code

## Test

From the repository root:

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

From `src-tauri/`, after `npm run build`:

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

With local Supabase running, `supabase test db` runs the database tests. The
integration tests in `npm test` are skipped unless `SUPABASE_URL` and
`SUPABASE_ANON_KEY` are set in the environment. Use local Supabase for them, never
a hosted project.

## Build and release

`npx tauri build` builds the installers for your platform. Without the update
signing key, run `npx tauri build --no-sign`.

The [workflow](.github/workflows/build-tauri.yml) builds the installers for tags:

- A `tauri-v*` tag is a test build that stays on the run page.
- A `v*` tag also publishes a GitHub release, with the notes from
  [CHANGELOG.md](CHANGELOG.md). Installed apps then update to it.

### Update signing

Installed apps update themselves from the `latest.json` of the newest GitHub
release, and accept only files signed with the project's key. The workflow needs
two repository secrets:

- `TAURI_SIGNING_PRIVATE_KEY`: the content of the private key file.
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: its password. Leave it out if the key has none.

Keep the key and its password backed up outside the repository. Without them,
installed apps can never be updated again.

## Project structure

API Caffeine is a modular monolith: a React UI, a Rust core and Supabase for
shared data. Each UI module exposes one public API file, and other modules import
only that file.

```text
src/                     # React UI and TypeScript modules
src-tauri/               # Desktop shell (src/) and Rust core (crates/core/)
supabase/                # Database migrations, tests and seed data
scripts/, packaging/     # Token and release scripts, Arch Linux package
docs/                    # Product, architecture, design and feature docs
migration/               # Test fixtures and notes from the move to Tauri
```

## Contributing

Read the [project rules](agents.md) and [architecture guide](docs/ARCHITECTURE.md)
before making changes. Database details are in the
[data model](docs/DATA_MODEL.md). Run the checks for every side you changed before
opening a pull request.
