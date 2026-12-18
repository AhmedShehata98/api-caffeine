-- Team collaboration, phase 3: RPCs, audit triggers and retention jobs.
--
-- Conventions
--   * Every RPC is SECURITY DEFINER with an empty search_path and checks the
--     caller's permission BEFORE doing anything else.
--   * Errors carry a friendly `message` and a machine-readable `detail` code
--     (e.g. invitation_expired) that the client maps to UI text.
--   * Audit entries are written by triggers. RPCs that change rows set the
--     transaction-local setting app.audit_action so the trigger records the
--     high-level action (member.left, organization.deleted, ...) instead of a
--     generic one.

-- ---------------------------------------------------------------------------
-- 1. Decisions carried over from phase 2 review
-- ---------------------------------------------------------------------------

-- A company organization must never vanish because one account was deleted:
-- owner_id restricts, and personal organizations are removed with their owner.
alter table public.organizations drop constraint if exists organizations_owner_id_fkey;
alter table public.organizations
    add constraint organizations_owner_id_fkey
    foreign key (owner_id) references public.users (id) on delete restrict;

create or replace function public.before_user_deleted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    delete from public.organizations where owner_id = old.id and type = 'personal';

    if exists (select 1 from public.organizations where owner_id = old.id) then
        raise exception 'Transfer ownership of your organizations before deleting the account.'
            using errcode = '23503', detail = 'owns_organizations';
    end if;
    return old;
end;
$$;

drop trigger if exists before_user_deleted on public.users;
create trigger before_user_deleted before delete on public.users
    for each row execute function public.before_user_deleted();

-- Team leads manage the membership of their own team (members only; they
-- cannot create other leads). The require_org_membership trigger still applies.
create or replace function public.is_team_lead(tm_id uuid)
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
        where tm.team_id = tm_id
          and tm.user_id = (select auth.uid())
          and tm.role = 'lead'
    );
$$;

revoke all on function public.is_team_lead(uuid) from public, anon;
grant execute on function public.is_team_lead(uuid) to authenticated;

-- team_members: a team lead may add plain members to, and remove plain members
-- from, their own team.
drop policy if exists team_members_insert_lead on public.team_members;
create policy team_members_insert_lead on public.team_members
    for insert to authenticated
    with check (public.is_team_lead(team_id) and role = 'member');
drop policy if exists team_members_delete_lead on public.team_members;
create policy team_members_delete_lead on public.team_members
    for delete to authenticated
    using (public.is_team_lead(team_id) and role = 'member');

-- ---------------------------------------------------------------------------
-- 2. Internal helpers (not callable by clients)
-- ---------------------------------------------------------------------------

-- Raises an error with a friendly message and a machine-readable detail code.
create or replace function public.app_error(message text, code text, state text default 'P0001')
returns void
language plpgsql
set search_path = ''
as $$
begin
    raise exception '%', message using errcode = state, detail = code;
end;
$$;

-- True for a signed-in user that is not an anonymous guest (i.e. GitHub).
create or replace function public.current_user_is_registered()
returns boolean
language sql
stable
set search_path = ''
as $$
    select (select auth.uid()) is not null
       and coalesce((select auth.jwt()) ->> 'is_anonymous', 'false') <> 'true';
$$;

create or replace function public.permission_denied()
returns void
language sql
set search_path = ''
as $$
    select public.app_error('Permission denied for this action.', 'permission_denied', '42501');
$$;

revoke all on function public.app_error(text, text, text) from public, anon, authenticated;
revoke all on function public.permission_denied() from public, anon, authenticated;
revoke all on function public.current_user_is_registered() from public, anon;
grant execute on function public.current_user_is_registered() to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Audit triggers
--    metadata never contains values of env vars, request headers, auth, bodies
--    or tokens: only the NAMES of changed columns, plus the (non-sensitive)
--    role of membership rows.
-- ---------------------------------------------------------------------------

create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    etype text := tg_argv[0];
    r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
    o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else null end;
    org uuid;
    proj uuid;
    eid uuid;
    verb text;
    act text;
    override text := nullif(current_setting('app.audit_action', true), '');
    changed text[];
    meta jsonb := '{}'::jsonb;
    is_membership boolean := tg_table_name in
        ('organization_members', 'team_members', 'project_members', 'project_teams');
begin
    -- Where does this row live?
    case tg_table_name
        when 'organizations' then
            org := (r ->> 'id')::uuid;
        when 'projects' then
            org := (r ->> 'organization_id')::uuid;
            proj := (r ->> 'id')::uuid;
        when 'teams', 'organization_members', 'invitations' then
            org := (r ->> 'organization_id')::uuid;
            proj := (r ->> 'project_id')::uuid; -- only invitations have one
        when 'team_members' then
            org := public.team_org_id((r ->> 'team_id')::uuid);
        else -- collections, requests, pipelines, mcp_servers, project_teams, project_members
            proj := (r ->> 'project_id')::uuid;
            org := public.project_org_id(proj);
    end case;

    -- Cascade from a deleted parent: nothing left to attach the entry to.
    if org is null then
        return null;
    end if;

    -- Personal organizations have a single user: no audit trail (this also keeps
    -- the signup bootstrap from writing four entries per new account).
    if (case when tg_table_name = 'organizations' then r ->> 'type'
             else (select o.type from public.organizations o where o.id = org) end) = 'personal' then
        return null;
    end if;

    eid := case
        when tg_table_name in ('organization_members', 'team_members', 'project_members')
            then (r ->> 'user_id')::uuid
        when tg_table_name = 'project_teams' then (r ->> 'team_id')::uuid
        else (r ->> 'id')::uuid
    end;

    verb := case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end;
    if is_membership then
        verb := case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'role_changed' else 'removed' end;
        meta := jsonb_build_object('role', r ->> 'role');
        if tg_op = 'UPDATE' then
            if o ->> 'role' is not distinct from r ->> 'role' then
                return null;
            end if;
            meta := meta || jsonb_build_object('previous_role', o ->> 'role');
        end if;
        if tg_table_name = 'team_members' then
            meta := meta || jsonb_build_object('team_id', r ->> 'team_id');
        elsif tg_table_name = 'project_teams' then
            meta := meta || jsonb_build_object('team_id', r ->> 'team_id');
        end if;
    elsif tg_table_name = 'invitations' then
        -- Acceptance is logged by accept_invitation.
        if tg_op = 'UPDATE' then
            return null;
        end if;
        meta := jsonb_build_object('role', r ->> 'role');
    elsif tg_op = 'UPDATE' then
        select coalesce(array_agg(k order by k), '{}') into changed
        from jsonb_object_keys(r) as k
        where k not in ('updated_at', 'created_at', 'version')
          and (r -> k) is distinct from (o -> k);
        if cardinality(changed) = 0 then
            return null;
        end if;
        meta := jsonb_build_object('fields', to_jsonb(changed));
    end if;

    act := coalesce(override, etype || '.' || verb);

    insert into public.audit_logs (organization_id, project_id, actor_id, action, entity_type, entity_id, metadata)
    values (org, proj, (select auth.uid()), act, etype, eid, meta);

    return null;
end;
$$;

do $$
declare
    spec text[];
begin
    foreach spec slice 1 in array array[
        array['organizations', 'organization'],
        array['projects', 'project'],
        array['teams', 'team'],
        array['collections', 'collection'],
        array['requests', 'request'],
        array['pipelines', 'pipeline'],
        array['mcp_servers', 'mcp_server'],
        array['project_teams', 'project_team'],
        array['project_members', 'project_member'],
        array['organization_members', 'member'],
        array['team_members', 'team_member'],
        array['invitations', 'invitation']
    ] loop
        execute format('drop trigger if exists audit_change on public.%I', spec[1]);
        execute format(
            'create trigger audit_change after insert or update or delete on public.%I
             for each row execute function public.audit_row_change(%L)', spec[1], spec[2]);
    end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Organizations
-- ---------------------------------------------------------------------------

create or replace function public.create_organization(org_name text)
returns public.organizations
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
    clean text := btrim(coalesce(org_name, ''));
    org public.organizations;
begin
    if uid is null or not public.current_user_is_registered() then
        perform public.app_error('Sign in with GitHub to create an organization.', 'github_required', '42501');
    end if;
    if length(clean) not between 1 and 255 then
        perform public.app_error('Organization name must be 1 to 255 characters.', 'invalid_name', '22023');
    end if;

    perform set_config('app.audit_action', 'organization.created', true);
    insert into public.organizations (name, type, owner_id)
    values (clean, 'company', uid)
    returning * into org;
    perform set_config('app.audit_action', '', true);

    insert into public.organization_members (organization_id, user_id, role)
    values (org.id, uid, 'owner');

    return org;
end;
$$;

create or replace function public.convert_personal_to_company(org_id uuid, org_name text)
returns public.organizations
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
    clean text := btrim(coalesce(org_name, ''));
    org public.organizations;
begin
    select o.* into org
    from public.organizations o
    join public.organization_members m on m.organization_id = o.id
    where o.id = org_id and o.deleted_at is null and m.user_id = uid and m.role = 'owner'
    for update of o;
    if not found then
        perform public.permission_denied();
    end if;
    if not public.current_user_is_registered() then
        perform public.app_error('Sign in with GitHub to convert this organization.', 'github_required', '42501');
    end if;
    if org.type <> 'personal' then
        perform public.app_error('This organization is already a company.', 'already_company', '22023');
    end if;
    if length(clean) not between 1 and 255 then
        perform public.app_error('Organization name must be 1 to 255 characters.', 'invalid_name', '22023');
    end if;

    perform set_config('app.audit_action', 'organization.converted', true);
    update public.organizations set type = 'company', name = clean
    where id = org_id
    returning * into org;
    perform set_config('app.audit_action', '', true);

    return org;
end;
$$;

-- Only the owner, and only after typing the exact organization name.
create or replace function public.soft_delete_organization(org_id uuid, confirm_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
    org public.organizations;
begin
    select o.* into org
    from public.organizations o
    join public.organization_members m on m.organization_id = o.id
    where o.id = org_id and o.deleted_at is null and m.user_id = uid and m.role = 'owner'
    for update of o;
    if not found then
        perform public.permission_denied();
    end if;
    if org.type = 'personal' then
        perform public.app_error('A personal organization cannot be deleted.', 'personal_protected', '42501');
    end if;
    if btrim(coalesce(confirm_name, '')) <> org.name then
        perform public.app_error('The name you typed does not match the organization name.', 'name_mismatch', '22023');
    end if;

    perform set_config('app.audit_action', 'organization.deleted', true);
    update public.organizations set deleted_at = now() where id = org_id;
    perform set_config('app.audit_action', '', true);
end;
$$;

-- The owner can restore within 30 days of deletion.
create or replace function public.restore_organization(org_id uuid)
returns public.organizations
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
    org public.organizations;
begin
    -- Not via is_org_admin: that helper deliberately ignores deleted orgs.
    select o.* into org
    from public.organizations o
    join public.organization_members m on m.organization_id = o.id
    where o.id = org_id and o.deleted_at is not null and m.user_id = uid and m.role = 'owner'
    for update of o;
    if not found then
        perform public.permission_denied();
    end if;
    if org.deleted_at <= now() - interval '30 days' then
        perform public.app_error('The 30-day restore period has expired.', 'restore_expired', '22023');
    end if;

    perform set_config('app.audit_action', 'organization.restored', true);
    update public.organizations set deleted_at = null where id = org_id
    returning * into org;
    perform set_config('app.audit_action', '', true);

    return org;
end;
$$;

-- Soft-deleted organizations the caller owns and can still restore.
create or replace function public.list_deleted_organizations()
returns setof public.organizations
language sql
stable
security definer
set search_path = ''
as $$
    select o.*
    from public.organizations o
    join public.organization_members m on m.organization_id = o.id
    where m.user_id = (select auth.uid())
      and m.role = 'owner'
      and o.deleted_at is not null
      and o.deleted_at > now() - interval '30 days'
    order by o.deleted_at desc;
$$;

-- ---------------------------------------------------------------------------
-- 5. Teams and projects (owner/admin only)
-- ---------------------------------------------------------------------------

create or replace function public.create_team(org_id uuid, team_name text)
returns public.teams
language plpgsql
security definer
set search_path = ''
as $$
declare
    clean text := btrim(coalesce(team_name, ''));
    t public.teams;
begin
    if not public.is_org_admin(org_id) then
        perform public.permission_denied();
    end if;
    if (select o.type from public.organizations o where o.id = org_id) = 'personal' then
        perform public.app_error('Convert to a company organization to create teams.', 'personal_organization', '22023');
    end if;
    if length(clean) not between 1 and 255 then
        perform public.app_error('Team name must be 1 to 255 characters.', 'invalid_name', '22023');
    end if;

    insert into public.teams (organization_id, name) values (org_id, clean) returning * into t;
    return t;
end;
$$;

create or replace function public.create_project(org_id uuid, project_name text)
returns public.projects
language plpgsql
security definer
set search_path = ''
as $$
declare
    clean text := btrim(coalesce(project_name, ''));
    p public.projects;
begin
    if not public.is_org_admin(org_id) then
        perform public.permission_denied();
    end if;
    if length(clean) not between 1 and 255 then
        perform public.app_error('Project name must be 1 to 255 characters.', 'invalid_name', '22023');
    end if;

    insert into public.projects (organization_id, name) values (org_id, clean) returning * into p;
    return p;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Invitations
-- ---------------------------------------------------------------------------

-- Returns the raw token ONCE; only its SHA-256 is stored.
create or replace function public.create_invitation(
    org_id uuid,
    project_id uuid default null,
    team_id uuid default null,
    role text default 'member',
    valid_days integer default 7
)
returns table (invitation_id uuid, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
    uid uuid := (select auth.uid());
    raw text;
    inv_id uuid;
    expires timestamptz;
begin
    if not public.is_org_admin(org_id) then
        perform public.permission_denied();
    end if;
    if not public.current_user_is_registered() then
        perform public.app_error('Sign in with GitHub to invite people.', 'github_required', '42501');
    end if;
    if (select o.type from public.organizations o where o.id = org_id) = 'personal' then
        perform public.app_error('Convert to a company organization to invite members.', 'personal_organization', '22023');
    end if;
    if project_id is not null and team_id is not null then
        perform public.app_error('An invitation targets a project or a team, not both.', 'invalid_target', '22023');
    end if;
    if project_id is not null and public.project_org_id(project_id) is distinct from org_id then
        perform public.app_error('The project does not belong to this organization.', 'invalid_target', '22023');
    end if;
    if team_id is not null and public.team_org_id(team_id) is distinct from org_id then
        perform public.app_error('The team does not belong to this organization.', 'invalid_target', '22023');
    end if;
    if valid_days is null or valid_days not between 1 and 30 then
        perform public.app_error('An invitation can be valid for 1 to 30 days.', 'invalid_expiry', '22023');
    end if;

    raw := translate(encode(extensions.gen_random_bytes(32), 'base64'), E'+/=\n', '-_');
    expires := now() + make_interval(days => valid_days);

    insert into public.invitations (organization_id, project_id, team_id, token_hash, role, expires_at, created_by)
    values (
        org_id, project_id, team_id,
        encode(extensions.digest(raw, 'sha256'), 'hex'),
        role, expires, uid
    )
    returning id into inv_id;

    return query select inv_id, raw, expires;
end;
$$;

-- What the invite screen shows before the user accepts.
create or replace function public.preview_invitation(invite_token text)
returns table (
    organization_name text,
    project_name text,
    team_name text,
    role text,
    expires_at timestamptz,
    status text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
    if not public.current_user_is_registered() then
        perform public.app_error('Sign in with GitHub to view this invitation.', 'github_required', '42501');
    end if;

    return query
    select o.name::text, p.name::text, t.name::text, i.role, i.expires_at,
           case
               when i.used_at is not null then 'used'
               when i.expires_at <= now() then 'expired'
               else 'valid'
           end
    from public.invitations i
    join public.organizations o on o.id = i.organization_id and o.deleted_at is null
    left join public.projects p on p.id = i.project_id
    left join public.teams t on t.id = i.team_id
    where i.token_hash = encode(extensions.digest(coalesce(invite_token, ''), 'sha256'), 'hex');

    if not found then
        perform public.app_error('This invitation is not valid.', 'invitation_not_found', 'P0002');
    end if;
end;
$$;

create or replace function public.accept_invitation(invite_token text)
returns table (organization_id uuid, project_id uuid, team_id uuid, role text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
    uid uuid := (select auth.uid());
    inv public.invitations;
begin
    if not public.current_user_is_registered() then
        perform public.app_error('Sign in with GitHub to accept this invitation.', 'github_required', '42501');
    end if;

    select i.* into inv
    from public.invitations i
    join public.organizations o on o.id = i.organization_id and o.deleted_at is null
    where i.token_hash = encode(extensions.digest(coalesce(invite_token, ''), 'sha256'), 'hex')
    for update of i;
    if not found then
        perform public.app_error('This invitation is not valid.', 'invitation_not_found', 'P0002');
    end if;

    if inv.used_at is not null then
        -- Idempotent for the same person who is still a member. Anyone else, or a
        -- person who was removed since, cannot reuse the link.
        if inv.used_by = uid and exists (
            select 1 from public.organization_members m
            where m.organization_id = inv.organization_id and m.user_id = uid
        ) then
            return query select inv.organization_id, inv.project_id, inv.team_id, inv.role;
            return;
        end if;
        perform public.app_error('This invitation was already used.', 'invitation_used', 'P0001');
    end if;
    if inv.expires_at <= now() then
        perform public.app_error('This invitation has expired.', 'invitation_expired', 'P0001');
    end if;

    insert into public.organization_members (organization_id, user_id, role)
    values (inv.organization_id, uid, 'member')
    on conflict (organization_id, user_id) do nothing;

    if inv.project_id is not null then
        insert into public.project_members as pm (project_id, user_id, role)
        values (inv.project_id, uid, inv.role)
        on conflict (project_id, user_id) do update set role = 'editor'
        where pm.role = 'viewer' and excluded.role = 'editor';
    elsif inv.team_id is not null then
        insert into public.team_members as tm (team_id, user_id, role)
        values (inv.team_id, uid, inv.role)
        on conflict (team_id, user_id) do update set role = 'lead'
        where tm.role = 'member' and excluded.role = 'lead';
    end if;

    update public.invitations set used_at = now(), used_by = uid where id = inv.id;

    insert into public.audit_logs (organization_id, project_id, actor_id, action, entity_type, entity_id, metadata)
    values (inv.organization_id, inv.project_id, uid, 'invitation.accepted', 'invitation', inv.id,
            jsonb_build_object('role', inv.role));

    return query select inv.organization_id, inv.project_id, inv.team_id, inv.role;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Membership management
-- ---------------------------------------------------------------------------

-- Removes a member from the organization (and, by trigger, from its teams and
-- projects). Members may remove themselves (leave). The owner can never be
-- removed; ownership must be transferred first. Only the owner removes admins.
create or replace function public.remove_member(org_id uuid, member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
    caller_role text;
    target_role text;
    is_self boolean := member_id = (select auth.uid());
begin
    select m.role into caller_role
    from public.organization_members m
    join public.organizations o on o.id = m.organization_id and o.deleted_at is null
    where m.organization_id = org_id and m.user_id = uid;
    if caller_role is null then
        perform public.permission_denied();
    end if;

    select m.role into target_role
    from public.organization_members m
    where m.organization_id = org_id and m.user_id = member_id;
    if target_role is null then
        perform public.app_error('That person is not a member of this organization.', 'not_a_member', 'P0002');
    end if;

    if target_role = 'owner' then
        perform public.app_error(
            'The owner cannot leave or be removed. Transfer ownership first.', 'owner_protected', '42501');
    end if;
    if not is_self then
        if caller_role not in ('owner', 'admin') or (target_role = 'admin' and caller_role <> 'owner') then
            perform public.permission_denied();
        end if;
    end if;

    perform set_config('app.audit_action', case when is_self then 'member.left' else 'member.removed' end, true);
    delete from public.organization_members where organization_id = org_id and user_id = member_id;
    perform set_config('app.audit_action', '', true);
end;
$$;

-- Owner only. Admin <-> member; ownership moves through transfer_ownership.
create or replace function public.change_member_role(org_id uuid, member_id uuid, new_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    target_role text;
begin
    if not exists (
        select 1
        from public.organization_members m
        join public.organizations o on o.id = m.organization_id and o.deleted_at is null
        where m.organization_id = org_id and m.user_id = (select auth.uid()) and m.role = 'owner'
    ) then
        perform public.permission_denied();
    end if;
    if new_role not in ('admin', 'member') then
        perform public.app_error('Role must be admin or member. Use transfer ownership to change the owner.',
            'invalid_role', '22023');
    end if;

    select m.role into target_role
    from public.organization_members m
    where m.organization_id = org_id and m.user_id = member_id;
    if target_role is null then
        perform public.app_error('That person is not a member of this organization.', 'not_a_member', 'P0002');
    end if;
    if target_role = 'owner' then
        perform public.app_error('The owner role can only change through transfer ownership.',
            'owner_protected', '42501');
    end if;

    update public.organization_members set role = new_role
    where organization_id = org_id and user_id = member_id;
end;
$$;

-- Leave a project you were added to directly.
create or replace function public.leave_project(proj_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
begin
    if not public.has_project_access(proj_id, 'viewer') then
        perform public.permission_denied();
    end if;
    if public.is_org_admin(public.project_org_id(proj_id)) then
        perform public.app_error('Organization owners and admins have access to every project.',
            'admin_access', '22023');
    end if;
    if not exists (
        select 1 from public.project_members pm where pm.project_id = proj_id and pm.user_id = uid
    ) then
        perform public.app_error('Your access to this project comes from a team. Ask an admin to change it.',
            'team_access', '22023');
    end if;

    perform set_config('app.audit_action', 'project_member.left', true);
    delete from public.project_members where project_id = proj_id and user_id = uid;
    perform set_config('app.audit_action', '', true);
end;
$$;

-- Owner only: the new owner must already be a member; the old owner becomes admin.
create or replace function public.transfer_ownership(org_id uuid, new_owner_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := (select auth.uid());
    org public.organizations;
begin
    select o.* into org
    from public.organizations o
    join public.organization_members m on m.organization_id = o.id
    where o.id = org_id and o.deleted_at is null and m.user_id = uid and m.role = 'owner'
    for update of o;
    if not found then
        perform public.permission_denied();
    end if;
    if org.type = 'personal' then
        perform public.app_error('A personal organization cannot be transferred.', 'personal_protected', '42501');
    end if;
    if new_owner_id = uid then
        perform public.app_error('You are already the owner.', 'already_owner', '22023');
    end if;
    if not exists (
        select 1 from public.organization_members m
        where m.organization_id = org_id and m.user_id = new_owner_id
    ) then
        perform public.app_error('The new owner must already be a member of the organization.',
            'not_a_member', 'P0002');
    end if;

    perform set_config('app.audit_action', 'ownership.transferred', true);
    -- Demote first: at most one owner may exist at any time.
    update public.organization_members set role = 'admin'
    where organization_id = org_id and user_id = uid;
    update public.organization_members set role = 'owner'
    where organization_id = org_id and user_id = new_owner_id;
    update public.organizations set owner_id = new_owner_id where id = org_id;
    perform set_config('app.audit_action', '', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Grants
-- ---------------------------------------------------------------------------

do $$
declare
    f text;
begin
    foreach f in array array[
        'create_organization(text)',
        'convert_personal_to_company(uuid, text)',
        'soft_delete_organization(uuid, text)',
        'restore_organization(uuid)',
        'list_deleted_organizations()',
        'create_team(uuid, text)',
        'create_project(uuid, text)',
        'create_invitation(uuid, uuid, uuid, text, integer)',
        'preview_invitation(text)',
        'accept_invitation(text)',
        'remove_member(uuid, uuid)',
        'change_member_role(uuid, uuid, text)',
        'leave_project(uuid)',
        'transfer_ownership(uuid, uuid)'
    ] loop
        execute format('revoke all on function public.%s from public, anon', f);
        execute format('grant execute on function public.%s to authenticated', f);
    end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 9. Retention
--    * audit_logs: entries older than 90 days are deleted daily.
--    * organizations: soft-deleted for more than 30 days are hard-deleted daily
--      (cascades to teams, projects and all project content).
--    Both run from pg_cron when it is available. Where it is not, schedule
--    `select public.purge_audit_logs()` and `select public.purge_deleted_organizations()`
--    from any other scheduler (for example an edge function on a cron trigger).
-- ---------------------------------------------------------------------------

create or replace function public.purge_audit_logs(retention interval default interval '90 days')
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
    removed bigint;
begin
    perform set_config('app.audit_retention', 'on', true);
    delete from public.audit_logs where created_at < now() - retention;
    get diagnostics removed = row_count;
    perform set_config('app.audit_retention', 'off', true);
    return removed;
end;
$$;

create or replace function public.purge_deleted_organizations(grace interval default interval '30 days')
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
    removed bigint;
begin
    perform set_config('app.audit_action', 'organization.purged', true);
    delete from public.organizations where deleted_at is not null and deleted_at < now() - grace;
    get diagnostics removed = row_count;
    perform set_config('app.audit_action', '', true);
    return removed;
end;
$$;

revoke all on function public.purge_audit_logs(interval) from public, anon, authenticated;
revoke all on function public.purge_deleted_organizations(interval) from public, anon, authenticated;

do $$
begin
    create extension if not exists pg_cron;
    perform cron.schedule('purge-audit-logs', '15 3 * * *', 'select public.purge_audit_logs()');
    perform cron.schedule('purge-deleted-organizations', '30 3 * * *', 'select public.purge_deleted_organizations()');
exception when others then
    raise warning 'pg_cron is not available (%). Schedule public.purge_audit_logs() and public.purge_deleted_organizations() elsewhere.', sqlerrm;
end $$;
