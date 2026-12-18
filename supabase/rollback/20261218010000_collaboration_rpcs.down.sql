-- Rollback for 20261218010000_collaboration_rpcs.sql.
-- Run this BEFORE 20261218000000_collaboration_schema.down.sql.
-- Drops the RPCs, audit triggers and retention jobs. audit_logs rows are kept
-- (the table itself is dropped by the schema rollback).

do $$
begin
    perform cron.unschedule('purge-audit-logs');
    perform cron.unschedule('purge-deleted-organizations');
exception when others then
    raise notice 'pg_cron jobs not removed (%).', sqlerrm;
end $$;

do $$
declare
    t text;
begin
    foreach t in array array[
        'organizations', 'projects', 'teams', 'collections', 'requests', 'pipelines',
        'mcp_servers', 'project_teams', 'project_members', 'organization_members',
        'team_members', 'invitations'
    ] loop
        execute format('drop trigger if exists audit_change on public.%I', t);
    end loop;
end $$;

drop function if exists public.audit_row_change();
drop function if exists public.create_organization(text);
drop function if exists public.convert_personal_to_company(uuid, text);
drop function if exists public.soft_delete_organization(uuid, text);
drop function if exists public.restore_organization(uuid);
drop function if exists public.list_deleted_organizations();
drop function if exists public.create_team(uuid, text);
drop function if exists public.create_project(uuid, text);
drop function if exists public.create_invitation(uuid, uuid, uuid, text, integer);
drop function if exists public.preview_invitation(text);
drop function if exists public.accept_invitation(text);
drop function if exists public.remove_member(uuid, uuid);
drop function if exists public.change_member_role(uuid, uuid, text);
drop function if exists public.leave_project(uuid);
drop function if exists public.transfer_ownership(uuid, uuid);
drop function if exists public.purge_audit_logs(interval);
drop function if exists public.purge_deleted_organizations(interval);
drop function if exists public.current_user_is_registered();
drop function if exists public.permission_denied();
drop function if exists public.app_error(text, text, text);

drop policy if exists team_members_insert_lead on public.team_members;
drop policy if exists team_members_delete_lead on public.team_members;
drop function if exists public.is_team_lead(uuid);

drop trigger if exists before_user_deleted on public.users;
drop function if exists public.before_user_deleted();

-- Back to the phase 2 behavior: deleting a user deletes the organizations they own.
alter table public.organizations drop constraint if exists organizations_owner_id_fkey;
alter table public.organizations
    add constraint organizations_owner_id_fkey
    foreign key (owner_id) references public.users (id) on delete cascade;
