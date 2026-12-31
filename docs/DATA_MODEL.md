# API Client Database Schema

## Diagram

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ WORKSPACES : has
    ORGANIZATIONS ||--o{ ORGANIZATION_MEMBERS : has
    USERS ||--o{ ORGANIZATION_MEMBERS : belongs_to
    WORKSPACES ||--o{ COLLECTIONS : contains
    WORKSPACES ||--o{ ENVIRONMENTS : contains
    COLLECTIONS ||--o{ REQUESTS : contains

    ORGANIZATIONS {
        uuid id PK
        varchar name
    }
    USERS {
        uuid id PK
        varchar email
        varchar name
    }
    ORGANIZATION_MEMBERS {
        uuid organization_id FK
        uuid user_id FK
        varchar role
    }
    WORKSPACES {
        uuid id PK
        uuid organization_id FK
        varchar name
    }
    ENVIRONMENTS {
        uuid id PK
        uuid workspace_id FK
        varchar name
        jsonb variables
    }
    COLLECTIONS {
        uuid id PK
        uuid workspace_id FK
        varchar name
    }
    REQUESTS {
        uuid id PK
        uuid collection_id FK
        varchar name
        varchar method
        text url
        jsonb headers
        text body
    }
```


## Source of truth

The schema is defined by the migrations in `supabase/migrations/`
(`20261111000000_base_schema.sql`). This page summarizes it; if they differ,
the migration wins.

All tables have `created_at` and `updated_at` (`timestamptz`, `updated_at` is
maintained by a trigger). All tables have Row Level Security enabled.

## Tables

### mcp_servers

Workspace-scoped MCP Lab catalog, introduced by
`20261116000000_mcp_servers.sql`.

- `id`: UUID primary key; `workspace_id`: UUID foreign key with cascading deletion and an index.
- `name`: nonblank text; `transport`: `stdio`, `http`, or deprecated `sse`.
- `command`, `url`, `cwd`: nullable text. stdio requires a nonblank command and null URL; remote transports require an HTTP(S) URL without user-info and null command.
- `args`: JSON string array; `env` and `headers`: JSON string maps; `secret_keys`: JSON string array; `settings`: JSON object (`protocolEra`, optional `timeoutSeconds`).
- `position`: nullable integer; standard `created_at` / `updated_at` timestamps and update trigger.
- Secret values are never synced: qualified keys such as `env.TOKEN` and `header.authorization` identify empty-string placeholders. Actual values stay in device secure storage. Header canonicalization and placeholder consistency are validated by the catalog service.
- RLS permits authenticated workspace members through `is_workspace_member(workspace_id)` for both existing and proposed rows.

### stream_connections

Saved streaming connections of a project (`project_id`, cascading), from `20261229000000_stream_connections.sql`.
Traffic is never stored.

- `id`: UUID, made by the app so a connection can be used before it is saved.
- `protocol`: `sse`, `websocket`, `webrtc` or `llm` (`20261231181338_stream_connections_llm.sql`). `name`: nonblank, up to 255 characters.
- `url`: the address. A login in it (`user:password@host`) is rejected.
- `settings`: JSON object with its format version `v`. For SSE also `method`, `params`, `headers`, `auth`, `body`,
  `reconnect` and `silenceSeconds`. For LLM, `url` is the base URL and `llm` holds provider, API format, region, model,
  instructions and answer settings; chats are not stored here. An app that does not know `v` shows the connection and does not change it.
- `messages`, `checks`: JSON arrays; `preview`: JSON object. Reserved for later releases.
- `secret_keys`: JSON string array (`auth.token`, `header.x-api-key`). Their literal values stay on the device, the
  row holds empty strings; a value that is only a `{{variable}}` is kept.
- `version` for optimistic concurrency. RLS: viewers read, editors write (`has_project_access`).

### users

Profile row for every `auth.users` entry, created by the `on_auth_user_created` trigger.

- `id`: UUID, Primary Key, references `auth.users(id)`
- `email`: VARCHAR(255), Unique, **nullable** (a GitHub account may hide its email; guest rows from older app versions have none)
- `full_name`: VARCHAR(255), nullable. Entered at sign-up, or taken from GitHub (`full_name`, `name`, then `user_name`); cut to 255 characters
- `avatar_url`: TEXT, nullable. The picture chosen at sign-up, or the GitHub avatar

Only the auth triggers write this table; clients can read their own row and those of coworkers. The app changes a profile through Supabase Auth user metadata.

**Avatar pictures** live in the public storage bucket `avatars` (PNG, JPEG or WebP, up to 2 MB) under `<user id>/<file>`. A user can write only in their own folder.

### organizations

- `id`: UUID, Primary Key
- `name`: VARCHAR(255)

### organization_members

- `organization_id`: UUID, Foreign Key -> `organizations(id)`
- `user_id`: UUID, Foreign Key -> `users(id)`
- `role`: VARCHAR(50), default `member` (`owner` for the personal organization)

### workspaces

- `id`: UUID, Primary Key
- `organization_id`: UUID, Foreign Key -> `organizations(id)`
- `name`: VARCHAR(255)

### environments

- `id`: UUID, Primary Key
- `workspace_id`: UUID, Foreign Key -> `workspaces(id)`
- `name`: VARCHAR(255)
- `variables`: JSONB, `[{ "key", "value", "secret", "enabled" }]`, default `[]`
  - For rows with `"secret": true`, `value` is always the placeholder `""`. The real value is stored only on the device, in OS secure storage under `environment-secrets:<environment id>` (a JSON map `{ key: value }`). A device without that value shows the row as "Not set on this device". Secrets that older app versions synced as plain text are moved to the device the first time they are loaded, and then replaced by the placeholder in this column.

### collections

- `id`: UUID, Primary Key
- `workspace_id`: UUID, Foreign Key -> `workspaces(id)`
- `name`: VARCHAR(255)
- `position`: INT, order in the sidebar tree

### requests

- `id`: UUID, Primary Key
- `collection_id`: UUID, Foreign Key -> `collections(id)`
- `name`: VARCHAR(255)
- `method`: VARCHAR(10), default `GET`
- `url`: TEXT
- `params`: JSONB, `[{ "key", "value", "enabled" }]`
- `headers`: JSONB, `[{ "key", "value", "enabled" }]`
- `auth`: JSONB, `{ "type": "none" | "bearer" | "basic" | "apiKey", ... }`
- `body_type`: VARCHAR(30), default `none` (`none`, `json`, `formData`, `urlEncoded`, `raw`, `graphql`). For `graphql`, `body` holds JSON `{query, variables, operationName, subscriptionUrl, connectionPayload}` and a trigger refuses to change the type
- `body`: TEXT. The text for `json` / `raw` bodies; for `form-data` / `urlencoded` a JSON-encoded list `[{ "key", "value", "enabled" }]`; null for no body
- `response_schema_enabled`: BOOLEAN, defaults to false.
- `response_schema_source`: TEXT, defaults to empty. Stores the editor source verbatim, including disabled or invalid drafts.
- `position`: INT, order in the sidebar tree

## Functions

- **`duplicate_collection(source_id, new_name)`** (migration `20261111010000_duplicate_collection.sql`):
  copies a collection and all its requests in one atomic call and returns the
  new `collections` row. It runs as the caller (`security invoker`), so RLS
  decides what can be read and inserted; `anon` cannot execute it.

## Auth bootstrap and RLS

- **`on_auth_user_created`** (after insert on `auth.users`): inserts the `users` row, a personal `organizations` row,
  an `organization_members` row with role `owner`, and a default workspace
  named "My Workspace".
- **`on_auth_user_updated`**: copies a changed email, full name or avatar into `users`.
- **Policies:** a user can read and write rows only in organizations they are a
  member of. Membership checks use the `security definer` helpers
  `is_org_member`, `is_workspace_member` and `is_collection_member`.
  `users`, `organizations` and `organization_members` are written only by the
  triggers (clients can read them; only `organizations` can be updated).
  Anonymous sign-in is turned off. Guest sessions from older app versions use the
  `authenticated` role, so they follow the same policies until they sign up.

## Collaboration (migrations `20261218000000` and `20261218010000`)

Organizations contain teams and projects. `workspaces` was renamed to
`projects` (and `workspace_id` to `project_id`); the sections above that still
say workspace describe the pre-collaboration names and are rewritten with the
data migration. Rollback scripts live in `supabase/rollback/`.

- **Roles:** organization `owner` / `admin` / `member`; team `lead` / `member`;
  project `editor` / `viewer`. Owner and admin reach every project. Anyone else
  needs a `project_members` row or a `project_teams` row for one of their teams;
  the effective role is the highest of the two. Team membership alone grants
  nothing. Helpers: `is_org_member`, `is_org_admin`, `has_project_access`,
  `project_role` (all `security definer`, empty `search_path`).
- **Writes by RPC only:** organizations (create, convert, soft delete, restore),
  organization members, invitations. Direct table writes are for project
  content (editors) and for teams / team members / project access (owner and
  admin; team leads may add and remove plain members of their own team).
- **RPCs:** `create_organization`, `convert_personal_to_company`,
  `soft_delete_organization`, `restore_organization`,
  `list_deleted_organizations`, `create_team`, `create_project`,
  `create_invitation`, `preview_invitation`, `accept_invitation`,
  `remove_member`, `change_member_role`, `leave_project`,
  `transfer_ownership`. Errors carry a friendly `message` and a machine-readable
  `detail` (`permission_denied`, `invitation_expired`, `invitation_used`,
  `owner_protected`, `github_required`, ...).
- **Invitations:** the raw token (32 random bytes, base64url) is returned once by
  `create_invitation`; only its SHA-256 is stored in `invitations.token_hash`.
- **Optimistic concurrency:** `version` on collections, requests, pipelines,
  mcp_servers, stream_connections, environments and env_vars is bumped by a trigger on every update.
  Clients update `where id = $1 and version = $expected`; zero rows means conflict.
- **Audit log:** `audit_logs` is append-only (no policies and a trigger that
  rejects update/delete). Entries are written by triggers on organizations,
  projects, teams, collections, requests, pipelines, mcp_servers, stream_connections, project_teams,
  project_members, organization_members, team_members and invitations, and by
  `accept_invitation`. `metadata` holds changed column NAMES (plus the role of
  membership rows), never values. Personal organizations write no entries.
  Read: owner/admin (whole org), project editors (their project), nobody else.
- **Retention (daily, pg_cron):** `purge_audit_logs()` deletes entries older than
  90 days (03:15 UTC); `purge_deleted_organizations()` hard-deletes organizations
  soft-deleted more than 30 days ago (03:30 UTC), cascading to their teams,
  projects and content. Where pg_cron is unavailable the migration only warns:
  call both functions from another scheduler (for example an edge function on a
  cron trigger). Both are executable only by the database owner.
- **Account deletion:** deleting a user removes their personal organization; it
  is refused while they still own a company organization.

### Upgrading existing data (migration `20261218020000`)

Nothing moves: workspaces became projects in place, so every collection, request,
pipeline, MCP server and environment keeps its id and project. The backfill sets
`organizations.owner_id` (a shared organization becomes `company`; one without an
owner member promotes its earliest member), gives every organization member an
`editor` row on every project of their organization (the owner as required; other
members keep the access they had), and turns `environments.variables` into
`env_vars` rows. Variables with a blank key, and elements that are not objects,
cannot become rows and are skipped; a secret that still carried a value is
blanked. The old column is renamed `variables_legacy` and kept until a later
migration drops it.

The migration aborts (and rolls back) if any row count changes. To rehearse on a
local database and compare counts:
`powershell -File supabase/verification/rehearse_upgrade.ps1`. Against any other
database run `supabase/verification/collaboration_counts.sql` with `-v stage=before`
before `supabase db push` and `-v stage=after` after it. Rollback order:
`rollback/20261218020000_...`, then `...010000_...`, then `...000000_...`.

## Local development

`supabase db reset` re-runs the migrations and `supabase/seed.sql`, which adds a
dev account (`dev@api-caffeine.local` / `password123`) with a sample collection and
environment.

## Realtime

`collections`, `requests`, `pipelines`, `mcp_servers`, `environments` and `env_vars` are in the `supabase_realtime` publication (migration `20261218030000_collaboration_realtime.sql`; rollback in `supabase/rollback/`), as is `stream_connections`, which only development builds listen to for now.

- INSERT and UPDATE events are filtered by `project_id` and by Row Level Security, so a user only receives rows they can read.
- DELETE events carry only the primary key, are not filtered by RLS and cannot be filtered by column. The default replica identity is kept on purpose (`FULL` would send deleted request headers). The client drops ids it does not hold.
- Membership tables are not published. Role changes and removal are found with `project_role(project_id)` (on project open, window focus, and when a write fails with `42501`).
- Presence (who is in the project) uses Realtime Presence on the channel `project:<id>`; there is no table.
