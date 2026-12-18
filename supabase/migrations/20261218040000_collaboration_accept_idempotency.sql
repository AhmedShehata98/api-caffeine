-- Collaboration: a used invitation link is idempotent only while the access
-- it granted still exists. Someone removed from the project or team since
-- then is told the invitation was already used instead of a silent success.
-- Safe to re-run (create or replace).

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
        ) and (
            -- The access the link gave must still exist: a person removed from
            -- the project or team gets "already used", not a silent success.
            (inv.project_id is null and inv.team_id is null)
            or exists (
                select 1 from public.project_members pm
                where pm.project_id = inv.project_id and pm.user_id = uid
            )
            or exists (
                select 1 from public.team_members tm
                where tm.team_id = inv.team_id and tm.user_id = uid
            )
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
