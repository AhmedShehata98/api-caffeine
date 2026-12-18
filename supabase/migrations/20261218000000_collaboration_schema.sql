-- Team collaboration, phase 2: schema, security helpers and Row Level Security.
--
-- Domain model
--   organization -> teams -> team_members
--   organization -> projects (the former `workspaces`) -> collections / requests /
--                   pipelines / mcp_servers / environments / env_vars
--
-- Access model
--   * Org owner/admin: full access to every project of the organization.
--   * Everyone else: only through project_members (direct) or project_teams
--     (via a team they belong to). Effective role = highest of the two.
--   * Team membership alone never grants project access.
--
-- Data is NOT moved here. Backfills (organization owner/type, owner project
-- membership, env_vars rows from environments.variables) are phase 4.
-- RPCs, audit triggers and retention jobs are phase 3.

-- ---------------------------------------------------------------------------
-- 1. workspaces -> projects (renames keep ids, foreign keys and indexes)
-- ---------------------------------------------------------------------------

-- Old policies depend on the old helper functions, so they go first.
drop policy if exists workspaces_all_member on public.workspaces;
drop policy if exists environments_all_member on public.environments;
drop policy if exists collections_all_member on public.collections;
drop policy if exists requests_all_member on public.requests;
drop policy if exists mcp_servers_all_member on public.mcp_servers;
drop policy if exists pipelines_all_member on public.pipelines;
drop policy if exists organizations_update_member on public.organizations;

drop function if exists public.is_workspace_member(uuid);
drop function if exists public.is_collection_member(uuid);

do $$
declare
    t text;
begin
    if to_regclass('public.workspaces') is not null
       and to_regclass('public.projects') is null then
        alter table public.workspaces rename to projects;
    end if;

    foreach t in array array['environments', 'collections', 'pipelines', 'mcp_servers'] loop
        if exists (
            select 1 from information_schema.columns
            where table_schema = 'public' and table_name = t
              and column_name = 'workspace_id'
        ) then
            execute format('alter table public.%I rename column workspace_id to project_id', t);
        end if;
    end loop;

    -- pipelines.revision becomes the shared optimistic-concurrency column.
    if exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'pipelines'
          and column_name = 'revision'
    ) then
        alter table public.pipelines rename column revision to version;
    end if;
end $$;

alter index if exists public.workspaces_organization_id_idx rename to projects_organization_id_idx;
alter index if exists public.environments_workspace_id_idx rename to environments_project_id_idx;
alter index if exists public.collections_workspace_id_idx rename to collections_project_id_idx;
alter index if exists public.pipelines_workspace_id_idx rename to pipelines_project_id_idx;
alter index if exists public.mcp_servers_workspace_id_idx rename to mcp_servers_project_id_idx;

-- ---------------------------------------------------------------------------
-- 2. Columns on existing tables
-- ---------------------------------------------------------------------------

alter table public.users
    add column if not exists avatar_url text;

-- Existing rows are all Personal organizations, hence the default. owner_id is
-- backfilled in phase 4 and made NOT NULL there.
alter table public.organizations
    add column if not exists type text not null default 'personal',
    add column if not exists owner_id uuid references public.users (id) on delete cascade,
    add column if not exists logo_url text,
    add column if not exists deleted_at timestamptz;

alter table public.organizations drop constraint if exists organizations_type_check;
alter table public.organizations
    add constraint organizations_type_check check (type in ('personal', 'company'));

alter table public.organization_members drop constraint if exists organization_members_role_check;
alter table public.organization_members
    add constraint organization_members_role_check check (role in ('owner', 'admin', 'member'));

-- Exactly one owner per organization (ownership transfer demotes the old one).
create unique index if not exists organization_members_one_owner_idx
    on public.organization_members (organization_id) where role = 'owner';

create index if not exists organizations_owner_id_idx on public.organizations (owner_id);

alter table public.projects
    add column if not exists deleted_at timestamptz;

-- Optimistic concurrency: clients update `where id = $1 and version = $expected`.
alter table public.collections add column if not exists version integer not null default 1;
alter table public.requests add column if not exists version integer not null default 1;
alter table public.environments add column if not exists version integer not null default 1;
alter table public.mcp_servers add column if not exists version integer not null default 1;

-- requests carry a denormalized project_id so RLS and realtime filters need no join.
alter table public.requests
    add column if not exists project_id uuid references public.projects (id) on delete cascade;

alter table public.requests disable trigger set_updated_at;
update public.requests r
set project_id = c.project_id
from public.collections c
where c.id = r.collection_id and r.project_id is null;
alter table public.requests enable trigger set_updated_at;

alter table public.requests alter column project_id set not null;
create index if not exists requests_project_id_idx on public.requests (project_id);

-- ---------------------------------------------------------------------------
-- 3. New tables
-- ---------------------------------------------------------------------------

create table if not exists public.teams (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    name varchar(255) not null check (length(btrim(name)) > 0),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists teams_organization_id_idx on public.teams (organization_id);

create table if not exists public.team_members (
    team_id uuid not null references public.teams (id) on delete cascade,
    user_id uuid not null references public.users (id) on delete cascade,
    role text not null default 'member' check (role in ('lead', 'member')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    primary key (team_id, user_id)
);
create index if not exists team_members_user_id_idx on public.team_members (user_id);

create table if not exists public.project_teams (
    project_id uuid not null references public.projects (id) on delete cascade,
    team_id uuid not null references public.teams (id) on delete cascade,
    role text not null check (role in ('editor', 'viewer')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    primary key (project_id, team_id)
);
create index if not exists project_teams_team_id_idx on public.project_teams (team_id);

create table if not exists public.project_members (
    project_id uuid not null references public.projects (id) on delete cascade,
    user_id uuid not null references public.users (id) on delete cascade,
    role text not null check (role in ('editor', 'viewer')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    primary key (project_id, user_id)
);
create index if not exists project_members_user_id_idx on public.project_members (user_id);

-- An invitation targets the organization only (role 'member'), one project
-- (editor/viewer) or one team (lead/member).
--
-- token_hash is sha256(token) in hex. The raw token is returned once by
-- create_invitation and never stored: a database leak must not yield usable
-- invite links.
create table if not exists public.invitations (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    project_id uuid references public.projects (id) on delete cascade,
    team_id uuid references public.teams (id) on delete cascade,
    token_hash text not null unique,
    role text not null,
    expires_at timestamptz not null default (now() + interval '7 days'),
    used_at timestamptz,
    used_by uuid references public.users (id) on delete set null,
    created_by uuid not null references public.users (id) on delete cascade,
    created_at timestamptz not null default now(),
    constraint invitations_target_role check (
        (project_id is null and team_id is null and role = 'member')
        or (project_id is not null and team_id is null and role in ('editor', 'viewer'))
        or (team_id is not null and project_id is null and role in ('lead', 'member'))
    )
);
create index if not exists invitations_organization_id_idx on public.invitations (organization_id);
create index if not exists invitations_project_id_idx on public.invitations (project_id);
create index if not exists invitations_team_id_idx on public.invitations (team_id);
create index if not exists invitations_created_by_idx on public.invitations (created_by);
create index if not exists invitations_used_by_idx on public.invitations (used_by);

-- Append-only. Deliberately no foreign keys: entries must outlive the rows they
-- describe (a deleted project, a removed member) until retention removes them.
-- metadata holds changed field NAMES only, never values.
create table if not exists public.audit_logs (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null,
    project_id uuid,
    actor_id uuid,
    action text not null,
    entity_type text not null,
    entity_id uuid,
    metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
    created_at timestamptz not null default now()
);
create index if not exists audit_logs_organization_created_idx
    on public.audit_logs (organization_id, created_at desc);
create index if not exists audit_logs_project_created_idx
    on public.audit_logs (project_id, created_at desc);
create index if not exists audit_logs_actor_id_idx on public.audit_logs (actor_id);

-- One row per variable. Secret rows are synced with an empty value; the real
-- value stays in the device's secure storage keyed by environment id.
create table if not exists public.env_vars (
    id uuid primary key default gen_random_uuid(),
    environment_id uuid not null references public.environments (id) on delete cascade,
    project_id uuid not null references public.projects (id) on delete cascade,
    key text not null check (length(btrim(key)) > 0),
    value text not null default '',
    secret boolean not null default false,
    enabled boolean not null default true,
    position integer not null default 0,
    version integer not null default 1,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint env_vars_secret_value_empty check (not secret or value = '')
);
create index if not exists env_vars_environment_id_idx on public.env_vars (environment_id);
create index if not exists env_vars_project_id_idx on public.env_vars (project_id);

-- ---------------------------------------------------------------------------
-- 4. Security helpers
--    SECURITY DEFINER + empty search_path: they read the membership tables
--    without going through RLS, so policies on those same tables cannot recurse.
--    All of them treat soft-deleted organizations/projects as nonexistent.
-- ---------------------------------------------------------------------------

create or replace function public.is_org_member(org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.organization_members m
        join public.organizations o on o.id = m.organization_id
        where m.organization_id = org_id
          and m.user_id = (select auth.uid())
          and o.deleted_at is null
    );
$$;

-- Owner or admin of the organization.
create or replace function public.is_org_admin(org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.organization_members m
        join public.organizations o on o.id = m.organization_id
        where m.organization_id = org_id
          and m.user_id = (select auth.uid())
          and m.role in ('owner', 'admin')
          and o.deleted_at is null
    );
$$;

-- required_role 'viewer' accepts editor or viewer; 'editor' requires editor.
-- Org owner/admin always pass. Anything else passes only through a direct
-- project_members row or a project_teams row for one of the user's teams.
create or replace function public.has_project_access(proj_id uuid, required_role text default 'viewer')
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select required_role in ('viewer', 'editor') and exists (
        select 1
        from public.projects p
        join public.organizations o on o.id = p.organization_id and o.deleted_at is null
        join public.organization_members m
            on m.organization_id = p.organization_id
           and m.user_id = (select auth.uid())
        where p.id = proj_id
          and p.deleted_at is null
          and (
              m.role in ('owner', 'admin')
              or exists (
                  select 1
                  from public.project_members pm
                  where pm.project_id = p.id
                    and pm.user_id = m.user_id
                    and (required_role = 'viewer' or pm.role = 'editor')
              )
              or exists (
                  select 1
                  from public.project_teams pt
                  join public.team_members tm on tm.team_id = pt.team_id
                  where pt.project_id = p.id
                    and tm.user_id = m.user_id
                    and (required_role = 'viewer' or pt.role = 'editor')
              )
          )
    );
$$;

-- The caller's effective role in a project: 'editor', 'viewer' or null.
-- Org owner/admin count as 'editor'. Used by the client to detect role changes.
create or replace function public.project_role(proj_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
    select case
        when public.has_project_access(proj_id, 'editor') then 'editor'
        when public.has_project_access(proj_id, 'viewer') then 'viewer'
        else null
    end;
$$;

create or replace function public.project_org_id(proj_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
    select p.organization_id from public.projects p where p.id = proj_id;
$$;

create or replace function public.team_org_id(tm_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
    select t.organization_id from public.teams t where t.id = tm_id;
$$;

create or replace function public.is_team_member(tm_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.team_members tm
        join public.teams t on t.id = tm.team_id
        join public.organizations o on o.id = t.organization_id and o.deleted_at is null
        where tm.team_id = tm_id and tm.user_id = (select auth.uid())
    );
$$;

-- True when the caller and `target` share a live organization (profile visibility).
create or replace function public.shares_org_with(target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.organization_members a
        join public.organization_members b on b.organization_id = a.organization_id
        join public.organizations o on o.id = a.organization_id and o.deleted_at is null
        where a.user_id = (select auth.uid()) and b.user_id = target
    );
$$;

do $$
declare
    f text;
begin
    foreach f in array array[
        'is_org_member(uuid)', 'is_org_admin(uuid)', 'has_project_access(uuid, text)',
        'project_role(uuid)', 'project_org_id(uuid)', 'team_org_id(uuid)',
        'is_team_member(uuid)', 'shares_org_with(uuid)'
    ] loop
        execute format('revoke all on function public.%s from public, anon', f);
        execute format('grant execute on function public.%s to authenticated', f);
    end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Triggers
-- ---------------------------------------------------------------------------

-- Every update bumps the version; clients compare it to detect lost updates.
create or replace function public.bump_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.version = old.version + 1;
    return new;
end;
$$;

-- Items never move between projects (and projects/teams never between orgs).
-- Usage: execute function public.lock_column('<column>')
create or replace function public.lock_column()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if to_jsonb(new) ->> tg_argv[0] is distinct from to_jsonb(old) ->> tg_argv[0] then
        raise exception 'This item cannot be moved to another project or organization.'
            using errcode = '42501';
    end if;
    return new;
end;
$$;

-- requests / env_vars copy project_id from their parent. SECURITY DEFINER so the
-- lookup works even when the caller cannot see the parent: RLS then rejects the
-- row with a permission error instead of a confusing NOT NULL violation.
create or replace function public.sync_project_from_parent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    parent_project uuid;
begin
    if tg_table_name = 'requests' then
        select c.project_id into parent_project
        from public.collections c where c.id = new.collection_id;
    else
        select e.project_id into parent_project
        from public.environments e where e.id = new.environment_id;
    end if;

    if parent_project is null then
        raise exception 'Parent item not found.' using errcode = '23503';
    end if;
    new.project_id = parent_project;
    return new;
end;
$$;

-- A user must already belong to the organization before joining a team/project.
create or replace function public.require_org_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    org uuid;
begin
    if tg_table_name = 'team_members' then
        org = public.team_org_id(new.team_id);
    else
        org = public.project_org_id(new.project_id);
    end if;

    if not exists (
        select 1 from public.organization_members m
        where m.organization_id = org and m.user_id = new.user_id
    ) then
        raise exception 'The user must be a member of the organization first.'
            using errcode = '23514';
    end if;
    return new;
end;
$$;

-- project_teams / invitations: the referenced project and team must belong to
-- the same organization.
create or replace function public.require_same_org()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    org uuid;
begin
    if tg_table_name = 'project_teams' then
        org = public.project_org_id(new.project_id);
        if org is distinct from public.team_org_id(new.team_id) then
            raise exception 'The team and the project belong to different organizations.'
                using errcode = '23514';
        end if;
    else
        org = new.organization_id;
        if (new.project_id is not null and public.project_org_id(new.project_id) is distinct from org)
           or (new.team_id is not null and public.team_org_id(new.team_id) is distinct from org) then
            raise exception 'The invitation target belongs to a different organization.'
                using errcode = '23514';
        end if;
    end if;
    return new;
end;
$$;

-- Leaving the organization also removes team and direct project memberships.
create or replace function public.cleanup_removed_org_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    delete from public.team_members tm
    using public.teams t
    where tm.team_id = t.id
      and t.organization_id = old.organization_id
      and tm.user_id = old.user_id;

    delete from public.project_members pm
    using public.projects p
    where pm.project_id = p.id
      and p.organization_id = old.organization_id
      and pm.user_id = old.user_id;

    return old;
end;
$$;

-- audit_logs is append-only. Only the retention job (phase 3) may delete, and
-- it announces itself with a transaction-local setting.
create or replace function public.audit_logs_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if tg_op = 'DELETE' and coalesce(current_setting('app.audit_retention', true), '') = 'on' then
        return old;
    end if;
    raise exception 'Audit log entries cannot be changed or deleted.' using errcode = '42501';
end;
$$;

-- updated_at
do $$
declare
    t text;
begin
    foreach t in array array['teams', 'team_members', 'project_teams', 'project_members', 'env_vars'] loop
        execute format('drop trigger if exists set_updated_at on public.%I', t);
        execute format(
            'create trigger set_updated_at before update on public.%I
             for each row execute function public.set_updated_at()', t);
    end loop;
end $$;

-- version bump
do $$
declare
    t text;
begin
    foreach t in array array[
        'collections', 'requests', 'pipelines', 'mcp_servers', 'environments', 'env_vars'
    ] loop
        execute format('drop trigger if exists trg_30_bump_version on public.%I', t);
        execute format(
            'create trigger trg_30_bump_version before update on public.%I
             for each row execute function public.bump_version()', t);
    end loop;
end $$;

-- project lock (trigger names sort: 10 sync -> 20 lock -> 30 bump)
do $$
declare
    t text;
begin
    foreach t in array array[
        'collections', 'requests', 'pipelines', 'mcp_servers', 'environments', 'env_vars'
    ] loop
        execute format('drop trigger if exists trg_20_lock_project on public.%I', t);
        execute format(
            'create trigger trg_20_lock_project before update on public.%I
             for each row execute function public.lock_column(''project_id'')', t);
    end loop;
end $$;

drop trigger if exists trg_20_lock_organization on public.projects;
create trigger trg_20_lock_organization before update on public.projects
    for each row execute function public.lock_column('organization_id');
drop trigger if exists trg_20_lock_organization on public.teams;
create trigger trg_20_lock_organization before update on public.teams
    for each row execute function public.lock_column('organization_id');

drop trigger if exists trg_10_sync_project on public.requests;
create trigger trg_10_sync_project before insert or update of collection_id on public.requests
    for each row execute function public.sync_project_from_parent();
drop trigger if exists trg_10_sync_project on public.env_vars;
create trigger trg_10_sync_project before insert or update of environment_id on public.env_vars
    for each row execute function public.sync_project_from_parent();

drop trigger if exists require_org_membership on public.team_members;
create trigger require_org_membership before insert or update of team_id, user_id on public.team_members
    for each row execute function public.require_org_membership();
drop trigger if exists require_org_membership on public.project_members;
create trigger require_org_membership before insert or update of project_id, user_id on public.project_members
    for each row execute function public.require_org_membership();

drop trigger if exists require_same_org on public.project_teams;
create trigger require_same_org before insert or update of project_id, team_id on public.project_teams
    for each row execute function public.require_same_org();
drop trigger if exists require_same_org on public.invitations;
create trigger require_same_org before insert or update of organization_id, project_id, team_id on public.invitations
    for each row execute function public.require_same_org();

drop trigger if exists cleanup_removed_org_member on public.organization_members;
create trigger cleanup_removed_org_member after delete on public.organization_members
    for each row execute function public.cleanup_removed_org_member();

drop trigger if exists audit_logs_immutable on public.audit_logs;
create trigger audit_logs_immutable before update or delete on public.audit_logs
    for each row execute function public.audit_logs_immutable();

-- ---------------------------------------------------------------------------
-- 6. Auth triggers: profile sync and the personal organization
-- ---------------------------------------------------------------------------

-- First sign-in (including anonymous guests; linkIdentity later keeps the same
-- user id, so guest data survives): profile, Personal organization, owner
-- membership, default project and the owner's direct editor role.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    org_id uuid;
    project_id uuid;
begin
    insert into public.users (id, email, name, avatar_url)
    values (
        new.id,
        nullif(new.email, ''),
        coalesce(
            nullif(new.raw_user_meta_data ->> 'full_name', ''),
            nullif(new.raw_user_meta_data ->> 'name', ''),
            nullif(new.raw_user_meta_data ->> 'user_name', '')
        ),
        nullif(new.raw_user_meta_data ->> 'avatar_url', '')
    );

    insert into public.organizations (name, type, owner_id)
    values ('Personal', 'personal', new.id)
    returning id into org_id;

    insert into public.organization_members (organization_id, user_id, role)
    values (org_id, new.id, 'owner');

    insert into public.projects (organization_id, name)
    values (org_id, 'My Workspace')
    returning id into project_id;

    insert into public.project_members (project_id, user_id, role)
    values (project_id, new.id, 'editor');

    return new;
end;
$$;

-- Guest links GitHub: copy email, display name and avatar into the profile.
create or replace function public.handle_user_updated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    update public.users u
    set email = nullif(new.email, ''),
        name = coalesce(
            nullif(new.raw_user_meta_data ->> 'full_name', ''),
            nullif(new.raw_user_meta_data ->> 'name', ''),
            nullif(new.raw_user_meta_data ->> 'user_name', ''),
            u.name
        ),
        avatar_url = coalesce(nullif(new.raw_user_meta_data ->> 'avatar_url', ''), u.avatar_url)
    where u.id = new.id;

    return new;
end;
$$;

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
    after update of email, raw_user_meta_data on auth.users
    for each row
    when (
        old.email is distinct from new.email
        or old.raw_user_meta_data is distinct from new.raw_user_meta_data
    )
    execute function public.handle_user_updated();

-- Same behavior as before, on the renamed columns. Runs as the caller, so RLS
-- (editor role) decides what may be copied.
create or replace function public.duplicate_collection(source_id uuid, new_name text)
returns public.collections
language plpgsql
security invoker
set search_path = ''
as $$
declare
    source public.collections;
    copy public.collections;
begin
    select * into source from public.collections where id = source_id;
    if not found then
        raise exception 'Collection not found' using errcode = 'P0002';
    end if;

    insert into public.collections (project_id, name, position)
    values (
        source.project_id,
        new_name,
        (select coalesce(max(c.position), -1) + 1
         from public.collections c
         where c.project_id = source.project_id)
    )
    returning * into copy;

    insert into public.requests (
        collection_id, name, method, url, params, headers, auth, body_type, body, position,
        response_schema_enabled, response_schema_source
    )
    select copy.id, r.name, r.method, r.url, r.params, r.headers, r.auth, r.body_type, r.body, r.position,
           r.response_schema_enabled, r.response_schema_source
    from public.requests r
    where r.collection_id = source_id;

    return copy;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Row Level Security (default deny: no policy = no access)
--    Guests also use the `authenticated` role; `anon` gets nothing.
-- ---------------------------------------------------------------------------

alter table public.users enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.projects enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.project_teams enable row level security;
alter table public.project_members enable row level security;
alter table public.invitations enable row level security;
alter table public.audit_logs enable row level security;
alter table public.env_vars enable row level security;

-- users: you can read your own profile (existing policy users_select_own) ...
-- ... and the profile of anyone who shares a live organization with you, so
-- member lists and presence can show names and avatars.
drop policy if exists users_select_coworker on public.users;
create policy users_select_coworker on public.users
    for select to authenticated
    using (public.shares_org_with(id));

-- organizations: members see their live (not soft-deleted) organizations.
-- The existing organizations_select_member policy is replaced to add deleted_at.
drop policy if exists organizations_select_member on public.organizations;
create policy organizations_select_member on public.organizations
    for select to authenticated
    using (deleted_at is null and public.is_org_member(id));

-- organizations: owner/admin may rename and set the logo. type, owner_id and
-- deleted_at change only through RPCs (column privileges below). No insert or
-- delete policy: create_organization / hard-delete are RPC-only.
create policy organizations_update_admin on public.organizations
    for update to authenticated
    using (public.is_org_admin(id))
    with check (public.is_org_admin(id));

revoke update on public.organizations from authenticated;
grant update (name, logo_url) on public.organizations to authenticated;

-- organization_members: every member can see the member list (existing policy
-- organization_members_select_member). Writes are RPC-only (invitations,
-- remove_member, change_member_role, transfer_ownership, leave).
revoke insert, update, delete on public.organization_members from authenticated;

-- projects: visible to users with any access (owner/admin see all).
create policy projects_select_access on public.projects
    for select to authenticated
    using (public.has_project_access(id, 'viewer'));

-- projects: only owner/admin create, rename and delete projects.
create policy projects_insert_admin on public.projects
    for insert to authenticated
    with check (public.is_org_admin(organization_id));
create policy projects_update_admin on public.projects
    for update to authenticated
    using (public.is_org_admin(organization_id))
    with check (public.is_org_admin(organization_id));
create policy projects_delete_admin on public.projects
    for delete to authenticated
    using (public.is_org_admin(organization_id));

-- teams: owner/admin see all teams; members see the teams they belong to.
create policy teams_select_visible on public.teams
    for select to authenticated
    using (public.is_org_admin(organization_id) or public.is_team_member(id));

-- teams: only owner/admin manage teams.
create policy teams_insert_admin on public.teams
    for insert to authenticated
    with check (public.is_org_admin(organization_id));
create policy teams_update_admin on public.teams
    for update to authenticated
    using (public.is_org_admin(organization_id))
    with check (public.is_org_admin(organization_id));
create policy teams_delete_admin on public.teams
    for delete to authenticated
    using (public.is_org_admin(organization_id));

-- team_members: owner/admin see every row; members see the rows of their teams.
create policy team_members_select_visible on public.team_members
    for select to authenticated
    using (public.is_org_admin(public.team_org_id(team_id)) or public.is_team_member(team_id));

-- team_members: only owner/admin add, change or remove members (the trigger
-- requires organization membership first).
create policy team_members_insert_admin on public.team_members
    for insert to authenticated
    with check (public.is_org_admin(public.team_org_id(team_id)));
create policy team_members_update_admin on public.team_members
    for update to authenticated
    using (public.is_org_admin(public.team_org_id(team_id)))
    with check (public.is_org_admin(public.team_org_id(team_id)));
create policy team_members_delete_admin on public.team_members
    for delete to authenticated
    using (public.is_org_admin(public.team_org_id(team_id)));

-- project_teams / project_members: everyone with access to the project can see
-- who else has access; only owner/admin grant, change or revoke access.
create policy project_teams_select_access on public.project_teams
    for select to authenticated
    using (public.has_project_access(project_id, 'viewer'));
create policy project_teams_insert_admin on public.project_teams
    for insert to authenticated
    with check (public.is_org_admin(public.project_org_id(project_id)));
create policy project_teams_update_admin on public.project_teams
    for update to authenticated
    using (public.is_org_admin(public.project_org_id(project_id)))
    with check (public.is_org_admin(public.project_org_id(project_id)));
create policy project_teams_delete_admin on public.project_teams
    for delete to authenticated
    using (public.is_org_admin(public.project_org_id(project_id)));

create policy project_members_select_access on public.project_members
    for select to authenticated
    using (public.has_project_access(project_id, 'viewer'));
create policy project_members_insert_admin on public.project_members
    for insert to authenticated
    with check (public.is_org_admin(public.project_org_id(project_id)));
create policy project_members_update_admin on public.project_members
    for update to authenticated
    using (public.is_org_admin(public.project_org_id(project_id)))
    with check (public.is_org_admin(public.project_org_id(project_id)));
create policy project_members_delete_admin on public.project_members
    for delete to authenticated
    using (public.is_org_admin(public.project_org_id(project_id)));

-- invitations: owner/admin see the invitations of their organization (never the
-- raw token: it is not stored). Writes and acceptance are RPC-only.
create policy invitations_select_admin on public.invitations
    for select to authenticated
    using (public.is_org_admin(organization_id));
revoke insert, update, delete on public.invitations from authenticated;

-- audit_logs: owner/admin read the whole organization's log; project editors
-- read their project's log; viewers read nothing. No insert/update/delete
-- policy for anyone: entries are written by SECURITY DEFINER triggers/RPCs.
create policy audit_logs_select_authorized on public.audit_logs
    for select to authenticated
    using (
        public.is_org_admin(organization_id)
        or (project_id is not null and public.has_project_access(project_id, 'editor'))
    );
revoke all on public.audit_logs from anon, authenticated;
grant select on public.audit_logs to authenticated;

-- Project content (collections, requests, pipelines, mcp_servers, environments,
-- env_vars). Intent, for each table:
--   select: any project role (viewer or better) can read and run.
--   insert / update / delete: editors only (org owner/admin count as editors).
-- Viewers get a permission error on insert and silently affect 0 rows on
-- update/delete; the client also disables the controls.
do $$
declare
    t text;
begin
    foreach t in array array[
        'collections', 'requests', 'pipelines', 'mcp_servers', 'environments', 'env_vars'
    ] loop
        execute format('alter table public.%I enable row level security', t);

        execute format('drop policy if exists %I on public.%I', t || '_select_viewer', t);
        execute format(
            'create policy %I on public.%I for select to authenticated
             using (public.has_project_access(project_id, ''viewer''))',
            t || '_select_viewer', t);

        execute format('drop policy if exists %I on public.%I', t || '_insert_editor', t);
        execute format(
            'create policy %I on public.%I for insert to authenticated
             with check (public.has_project_access(project_id, ''editor''))',
            t || '_insert_editor', t);

        execute format('drop policy if exists %I on public.%I', t || '_update_editor', t);
        execute format(
            'create policy %I on public.%I for update to authenticated
             using (public.has_project_access(project_id, ''editor''))
             with check (public.has_project_access(project_id, ''editor''))',
            t || '_update_editor', t);

        execute format('drop policy if exists %I on public.%I', t || '_delete_editor', t);
        execute format(
            'create policy %I on public.%I for delete to authenticated
             using (public.has_project_access(project_id, ''editor''))',
            t || '_delete_editor', t);
    end loop;
end $$;
