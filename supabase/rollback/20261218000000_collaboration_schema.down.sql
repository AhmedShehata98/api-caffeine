-- Rollback for 20261218000000_collaboration_schema.sql.
-- Run AFTER 20261218010000_collaboration_rpcs.down.sql.
--
-- WARNING: this DESTROYS collaboration data: teams, team and project
-- memberships, invitations, the audit log and env_vars rows. Everything in the
-- original (pre-collaboration) tables is kept, workspace names restored.
-- Project access granted to non-owner members is lost: afterwards every member of an
-- organization can read and edit every workspace again (the original model).
-- env_vars is dropped; environments.variables was never removed by phase 2.

-- 1. New tables (their policies, triggers and indexes go with them).
drop table if exists public.env_vars cascade;
drop table if exists public.audit_logs cascade;
drop table if exists public.invitations cascade;
drop table if exists public.project_members cascade;
drop table if exists public.project_teams cascade;
drop table if exists public.team_members cascade;
drop table if exists public.teams cascade;

-- 2. Policies that use the new helpers.
drop policy if exists users_select_coworker on public.users;
drop policy if exists organizations_select_member on public.organizations;
drop policy if exists organizations_update_admin on public.organizations;
drop policy if exists projects_select_access on public.projects;
drop policy if exists projects_insert_admin on public.projects;
drop policy if exists projects_update_admin on public.projects;
drop policy if exists projects_delete_admin on public.projects;

do $$
declare
    t text;
begin
    foreach t in array array['collections', 'requests', 'pipelines', 'mcp_servers', 'environments'] loop
        execute format('drop policy if exists %I on public.%I', t || '_select_viewer', t);
        execute format('drop policy if exists %I on public.%I', t || '_insert_editor', t);
        execute format('drop policy if exists %I on public.%I', t || '_update_editor', t);
        execute format('drop policy if exists %I on public.%I', t || '_delete_editor', t);
        execute format('drop trigger if exists trg_30_bump_version on public.%I', t);
        execute format('drop trigger if exists trg_20_lock_project on public.%I', t);
    end loop;
end $$;
drop trigger if exists trg_10_sync_project on public.requests;
drop trigger if exists trg_20_lock_organization on public.projects;
drop trigger if exists cleanup_removed_org_member on public.organization_members;

-- 3. Columns and constraints.
alter table public.requests drop column if exists project_id;
alter table public.requests drop column if exists version;
alter table public.collections drop column if exists version;
alter table public.environments drop column if exists version;
alter table public.mcp_servers drop column if exists version;
alter table public.projects drop column if exists deleted_at;
alter table public.users drop column if exists avatar_url;

drop index if exists public.organization_members_one_owner_idx;
alter table public.organization_members drop constraint if exists organization_members_role_check;
alter table public.organizations drop constraint if exists organizations_type_check;
alter table public.organizations
    drop column if exists type,
    drop column if exists owner_id,
    drop column if exists logo_url,
    drop column if exists deleted_at;

-- 4. Renames back.
do $$
declare
    t text;
begin
    foreach t in array array['environments', 'collections', 'pipelines', 'mcp_servers'] loop
        if exists (
            select 1 from information_schema.columns
            where table_schema = 'public' and table_name = t and column_name = 'project_id'
        ) then
            execute format('alter table public.%I rename column project_id to workspace_id', t);
        end if;
    end loop;
    if exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'pipelines' and column_name = 'version'
    ) then
        alter table public.pipelines rename column version to revision;
    end if;
    if to_regclass('public.projects') is not null and to_regclass('public.workspaces') is null then
        alter table public.projects rename to workspaces;
    end if;
end $$;

alter index if exists public.projects_organization_id_idx rename to workspaces_organization_id_idx;
alter index if exists public.environments_project_id_idx rename to environments_workspace_id_idx;
alter index if exists public.collections_project_id_idx rename to collections_workspace_id_idx;
alter index if exists public.pipelines_project_id_idx rename to pipelines_workspace_id_idx;
alter index if exists public.mcp_servers_project_id_idx rename to mcp_servers_workspace_id_idx;

-- 5. Restore the original helpers and policies.
create or replace function public.is_org_member(org_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from public.organization_members m
        where m.organization_id = org_id and m.user_id = (select auth.uid())
    );
$$;

create function public.is_workspace_member(ws_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from public.workspaces w
        join public.organization_members m on m.organization_id = w.organization_id
        where w.id = ws_id and m.user_id = (select auth.uid())
    );
$$;

create function public.is_collection_member(col_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
    select exists (
        select 1 from public.collections c
        join public.workspaces w on w.id = c.workspace_id
        join public.organization_members m on m.organization_id = w.organization_id
        where c.id = col_id and m.user_id = (select auth.uid())
    );
$$;

revoke all on function public.is_workspace_member(uuid) from public, anon;
revoke all on function public.is_collection_member(uuid) from public, anon;
grant execute on function public.is_workspace_member(uuid) to authenticated;
grant execute on function public.is_collection_member(uuid) to authenticated;

grant insert, update, delete on public.organization_members to authenticated;
grant update on public.organizations to authenticated;

create policy organizations_select_member on public.organizations
    for select to authenticated using (public.is_org_member(id));
create policy organizations_update_member on public.organizations
    for update to authenticated
    using (public.is_org_member(id)) with check (public.is_org_member(id));
create policy workspaces_all_member on public.workspaces
    for all to authenticated
    using (public.is_org_member(organization_id)) with check (public.is_org_member(organization_id));
create policy environments_all_member on public.environments
    for all to authenticated
    using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
create policy collections_all_member on public.collections
    for all to authenticated
    using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
create policy requests_all_member on public.requests
    for all to authenticated
    using (public.is_collection_member(collection_id)) with check (public.is_collection_member(collection_id));
create policy mcp_servers_all_member on public.mcp_servers
    for all to authenticated
    using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
create policy pipelines_all_member on public.pipelines
    for all to authenticated
    using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));

-- 6. Original auth triggers and duplicate_collection.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
    org_id uuid;
begin
    insert into public.users (id, email) values (new.id, nullif(new.email, ''));
    insert into public.organizations (name) values ('Personal') returning id into org_id;
    insert into public.organization_members (organization_id, user_id, role)
    values (org_id, new.id, 'owner');
    insert into public.workspaces (organization_id, name) values (org_id, 'My Workspace');
    return new;
end;
$$;

create or replace function public.handle_user_updated()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    update public.users set email = nullif(new.email, '') where id = new.id;
    return new;
end;
$$;

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
    after update of email on auth.users
    for each row
    when (old.email is distinct from new.email)
    execute function public.handle_user_updated();

create or replace function public.duplicate_collection(source_id uuid, new_name text)
returns public.collections language plpgsql security invoker set search_path = ''
as $$
declare
    source public.collections;
    copy public.collections;
begin
    select * into source from public.collections where id = source_id;
    if not found then
        raise exception 'Collection not found' using errcode = 'P0002';
    end if;
    insert into public.collections (workspace_id, name, position)
    values (
        source.workspace_id, new_name,
        (select coalesce(max(c.position), -1) + 1 from public.collections c
         where c.workspace_id = source.workspace_id)
    )
    returning * into copy;
    insert into public.requests (
        collection_id, name, method, url, params, headers, auth, body_type, body, position,
        response_schema_enabled, response_schema_source
    )
    select copy.id, r.name, r.method, r.url, r.params, r.headers, r.auth, r.body_type, r.body, r.position,
           r.response_schema_enabled, r.response_schema_source
    from public.requests r where r.collection_id = source_id;
    return copy;
end;
$$;

-- 7. New helpers and trigger functions.
drop function if exists public.has_project_access(uuid, text);
drop function if exists public.project_role(uuid);
drop function if exists public.is_org_admin(uuid);
drop function if exists public.project_org_id(uuid);
drop function if exists public.team_org_id(uuid);
drop function if exists public.is_team_member(uuid);
drop function if exists public.shares_org_with(uuid);
drop function if exists public.bump_version();
drop function if exists public.lock_column();
drop function if exists public.sync_project_from_parent();
drop function if exists public.require_org_membership();
drop function if exists public.require_same_org();
drop function if exists public.cleanup_removed_org_member();
drop function if exists public.audit_logs_immutable();
