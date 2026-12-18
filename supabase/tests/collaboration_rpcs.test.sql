-- Run with `supabase test db`; fixtures are rolled back.
-- Phase 3: RPCs, audit log, retention. Generated; each `select is/ok/throws_ok/lives_ok` is one assertion.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(142);

insert into auth.users (id) values ('a3000000-0000-0000-0000-000000000001'), ('a3000000-0000-0000-0000-000000000002'), ('a3000000-0000-0000-0000-000000000003'), ('a3000000-0000-0000-0000-000000000004'), ('a3000000-0000-0000-0000-000000000005'), ('a3000000-0000-0000-0000-000000000006');
create temp table ctx (k text primary key, v uuid);
grant select on ctx to authenticated;
insert into ctx (k, v) select 'p_u2', (select m.organization_id from public.organization_members m join public.organizations o on o.id = m.organization_id where m.user_id = 'a3000000-0000-0000-0000-000000000002' and o.type = 'personal');
insert into ctx (k, v) select 'p_u3', (select m.organization_id from public.organization_members m join public.organizations o on o.id = m.organization_id where m.user_id = 'a3000000-0000-0000-0000-000000000003' and o.type = 'personal');
insert into ctx (k, v) select 'p_u5', (select m.organization_id from public.organization_members m join public.organizations o on o.id = m.organization_id where m.user_id = 'a3000000-0000-0000-0000-000000000005' and o.type = 'personal');
insert into ctx (k, v) select 'p_u6', (select m.organization_id from public.organization_members m join public.organizations o on o.id = m.organization_id where m.user_id = 'a3000000-0000-0000-0000-000000000006' and o.type = 'personal');

-- create_organization
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000006","role":"authenticated","is_anonymous":true}', true);
select throws_ok($$ select public.create_organization('Guest Co') $$, '42501', 'Sign in with GitHub to create an organization.', 'A guest cannot create an organization');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.create_organization('   ') $$, '22023', null, 'An empty organization name is rejected');
select lives_ok($$ select public.create_organization('Acme') $$, 'A GitHub user can create an organization');
reset role;
insert into ctx (k, v) select 'acme', (select id from public.organizations where name = 'Acme');
select is((select type from public.organizations where id = (select v from ctx where k = 'acme')), 'company', 'A created organization is a company');
select is((select role from public.organization_members where organization_id = (select v from ctx where k = 'acme') and user_id = 'a3000000-0000-0000-0000-000000000001'), 'owner', 'The creator is the owner');
select is((select owner_id from public.organizations where id = (select v from ctx where k = 'acme')), 'a3000000-0000-0000-0000-000000000001'::uuid, 'owner_id is the creator');
set local role anon;
select throws_ok($$ select public.create_organization('Anon Co') $$, '42501', null, 'The anon role cannot call RPCs');
reset role;

-- create_team / create_project
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated","is_anonymous":false}', true);
select lives_ok($$ select public.create_team((select v from ctx where k = 'acme'), 'Eng') $$, 'An owner can create a team');
select lives_ok($$ select public.create_team((select v from ctx where k = 'acme'), 'Ops') $$, 'An owner can create a second team');
select lives_ok($$ select public.create_project((select v from ctx where k = 'acme'), 'Alpha') $$, 'An owner can create a project');
select throws_ok($$ select public.create_team((select v from ctx where k = 'acme'), '') $$, '22023', null, 'An empty team name is rejected');
reset role;
insert into ctx (k, v) select 'eng', (select id from public.teams where name = 'Eng' and organization_id = (select v from ctx where k = 'acme'));
insert into ctx (k, v) select 'ops', (select id from public.teams where name = 'Ops' and organization_id = (select v from ctx where k = 'acme'));
insert into ctx (k, v) select 'alpha', (select id from public.projects where name = 'Alpha' and organization_id = (select v from ctx where k = 'acme'));
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000003","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.create_team((select v from ctx where k = 'acme'), 'Nope') $$, '42501', 'Permission denied for this action.', 'A non-member cannot create a team');
select throws_ok($$ select public.create_project((select v from ctx where k = 'acme'), 'Nope') $$, '42501', 'Permission denied for this action.', 'A non-member cannot create a project');
select throws_ok($$ select public.create_team((select v from ctx where k = 'p_u3'), 'Nope') $$, '22023', null, 'A personal organization cannot have teams');
reset role;

-- create_invitation
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated","is_anonymous":false}', true);
select lives_ok($$ select * from public.create_invitation((select v from ctx where k = 'acme')) $$, 'An owner can invite to the organization');
select ok((select length(c.token) >= 43 from public.create_invitation((select v from ctx where k = 'acme'), (select v from ctx where k = 'alpha'), null, 'viewer') c), 'The raw token is long and returned once');
select throws_ok($$ select * from public.create_invitation((select v from ctx where k = 'acme'), (select v from ctx where k = 'alpha'), (select v from ctx where k = 'eng'), 'viewer') $$, '22023', null, 'An invitation cannot target a project and a team');
select throws_ok($$ select * from public.create_invitation((select v from ctx where k = 'acme'), (select v from ctx where k = 'alpha'), null, 'lead') $$, '23514', null, 'A project invitation needs a project role');
select throws_ok($$ select * from public.create_invitation((select v from ctx where k = 'acme'), null, null, 'member', 0) $$, '22023', null, 'Expiry must be 1 to 30 days');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000003","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select * from public.create_invitation((select v from ctx where k = 'p_u3')) $$, '22023', null, 'A personal organization cannot invite members');
select throws_ok($$ select * from public.create_invitation((select v from ctx where k = 'acme')) $$, '42501', 'Permission denied for this action.', 'A non-admin cannot invite');
reset role;
select hasnt_column('public', 'invitations', 'token', 'The raw token is never stored');
select is((select min(length(token_hash)) from public.invitations), 64, 'Only a sha256 hex hash is stored');

insert into public.invitations (organization_id, project_id, team_id, token_hash, role, expires_at, created_by)
    values ((select v from ctx where k = 'acme'), (select v from ctx where k = 'alpha'), null, encode(extensions.digest('tok-viewer', 'sha256'), 'hex'), 'viewer', now() + interval '7 days', 'a3000000-0000-0000-0000-000000000001');
insert into public.invitations (organization_id, project_id, team_id, token_hash, role, expires_at, created_by)
    values ((select v from ctx where k = 'acme'), (select v from ctx where k = 'alpha'), null, encode(extensions.digest('tok-expired', 'sha256'), 'hex'), 'viewer', now() - interval '1 day', 'a3000000-0000-0000-0000-000000000001');
insert into public.invitations (organization_id, project_id, team_id, token_hash, role, expires_at, created_by)
    values ((select v from ctx where k = 'acme'), null, null, encode(extensions.digest('tok-guest', 'sha256'), 'hex'), 'member', now() + interval '7 days', 'a3000000-0000-0000-0000-000000000001');
insert into public.invitations (organization_id, project_id, team_id, token_hash, role, expires_at, created_by)
    values ((select v from ctx where k = 'acme'), null, (select v from ctx where k = 'eng'), encode(extensions.digest('tok-team', 'sha256'), 'hex'), 'lead', now() + interval '7 days', 'a3000000-0000-0000-0000-000000000001');
insert into public.invitations (organization_id, project_id, team_id, token_hash, role, expires_at, created_by)
    values ((select v from ctx where k = 'acme'), (select v from ctx where k = 'alpha'), null, encode(extensions.digest('tok-editor', 'sha256'), 'hex'), 'editor', now() + interval '7 days', 'a3000000-0000-0000-0000-000000000001');
insert into public.invitations (organization_id, project_id, team_id, token_hash, role, expires_at, created_by)
    values ((select v from ctx where k = 'acme'), (select v from ctx where k = 'alpha'), null, encode(extensions.digest('tok-viewer2', 'sha256'), 'hex'), 'viewer', now() + interval '7 days', 'a3000000-0000-0000-0000-000000000001');
insert into public.invitations (organization_id, project_id, team_id, token_hash, role, expires_at, created_by)
    values ((select v from ctx where k = 'acme'), null, null, encode(extensions.digest('tok-m4', 'sha256'), 'hex'), 'member', now() + interval '7 days', 'a3000000-0000-0000-0000-000000000001');
insert into public.invitations (organization_id, project_id, team_id, token_hash, role, expires_at, created_by)
    values ((select v from ctx where k = 'acme'), null, null, encode(extensions.digest('tok-m5', 'sha256'), 'hex'), 'member', now() + interval '7 days', 'a3000000-0000-0000-0000-000000000001');
-- preview_invitation / accept_invitation
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000002","role":"authenticated","is_anonymous":false}', true);
select is((select status from public.preview_invitation('tok-viewer')), 'valid', 'Preview shows a valid invitation');
select is((select organization_name from public.preview_invitation('tok-viewer')), 'Acme', 'Preview shows the organization');
select is((select project_name from public.preview_invitation('tok-viewer')), 'Alpha', 'Preview shows the project');
select is((select status from public.preview_invitation('tok-expired')), 'expired', 'Preview flags an expired invitation');
select throws_ok($$ select * from public.preview_invitation('missing') $$, 'P0002', 'This invitation is not valid.', 'Preview of an unknown token fails');
select lives_ok($$ select * from public.accept_invitation('tok-viewer') $$, 'A GitHub user accepts a valid invitation');
reset role;
select is((select role from public.organization_members where organization_id = (select v from ctx where k = 'acme') and user_id = 'a3000000-0000-0000-0000-000000000002'), 'member', 'Accepting adds an organization member');
select is((select role from public.project_members where project_id = (select v from ctx where k = 'alpha') and user_id = 'a3000000-0000-0000-0000-000000000002'), 'viewer', 'Accepting adds the project role');
select is((select used_by from public.invitations where token_hash = encode(extensions.digest('tok-viewer', 'sha256'), 'hex')), 'a3000000-0000-0000-0000-000000000002'::uuid, 'The invitation records who used it');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000002","role":"authenticated","is_anonymous":false}', true);
select is(public.project_role((select v from ctx where k = 'alpha')), 'viewer', 'The new member is a project viewer');
select throws_ok($$ insert into public.collections (project_id, name) values ((select v from ctx where k = 'alpha'), 'x') $$, '42501', null, 'The new viewer cannot write');
select lives_ok($$ select * from public.accept_invitation('tok-viewer') $$, 'Accepting twice as the same member is idempotent');
reset role;
select is((select count(*) from public.project_members where project_id = (select v from ctx where k = 'alpha') and user_id = 'a3000000-0000-0000-0000-000000000002'), 1::bigint, 'Idempotent accept adds no duplicate rows');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000003","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select * from public.accept_invitation('tok-viewer') $$, 'P0001', 'This invitation was already used.', 'A used invitation cannot be reused by someone else');
select throws_ok($$ select * from public.accept_invitation('tok-expired') $$, 'P0001', 'This invitation has expired.', 'An expired invitation is rejected');
select throws_ok($$ select * from public.accept_invitation('missing') $$, 'P0002', 'This invitation is not valid.', 'An unknown token is rejected');
select lives_ok($$ select * from public.accept_invitation('tok-team') $$, 'A team invitation is accepted');
reset role;
select is((select role from public.team_members where team_id = (select v from ctx where k = 'eng') and user_id = 'a3000000-0000-0000-0000-000000000003'), 'lead', 'Accepting adds the team role');
select is((select count(*) from public.organization_members where organization_id = (select v from ctx where k = 'acme') and user_id = 'a3000000-0000-0000-0000-000000000003'), 1::bigint, 'Accepting a team invitation also joins the organization');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000006","role":"authenticated","is_anonymous":true}', true);
select throws_ok($$ select * from public.accept_invitation('tok-guest') $$, '42501', 'Sign in with GitHub to accept this invitation.', 'A guest (non-GitHub) user cannot accept');
select throws_ok($$ select * from public.preview_invitation('tok-guest') $$, '42501', null, 'A guest cannot preview an invitation');
reset role;
select is((select used_at from public.invitations where token_hash = encode(extensions.digest('tok-guest', 'sha256'), 'hex')), null, 'A rejected guest does not consume the invitation');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000002","role":"authenticated","is_anonymous":false}', true);
select lives_ok($$ select * from public.accept_invitation('tok-editor') $$, 'A viewer accepts an editor invitation');
reset role;
select is((select role from public.project_members where project_id = (select v from ctx where k = 'alpha') and user_id = 'a3000000-0000-0000-0000-000000000002'), 'editor', 'A higher role upgrades the existing one');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000002","role":"authenticated","is_anonymous":false}', true);
select lives_ok($$ select * from public.accept_invitation('tok-viewer2') $$, 'An editor accepts a viewer invitation');
reset role;
select is((select role from public.project_members where project_id = (select v from ctx where k = 'alpha') and user_id = 'a3000000-0000-0000-0000-000000000002'), 'editor', 'A lower role never downgrades');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000004","role":"authenticated","is_anonymous":false}', true);
select lives_ok($$ select * from public.accept_invitation('tok-m4') $$, 'U4 joins the organization');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000005","role":"authenticated","is_anonymous":false}', true);
select lives_ok($$ select * from public.accept_invitation('tok-m5') $$, 'U5 joins the organization');
reset role;

-- convert_personal_to_company
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000003","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.convert_personal_to_company((select v from ctx where k = 'p_u2'), 'Not Mine') $$, '42501', 'Permission denied for this action.', 'Only the owner can convert');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000002","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.convert_personal_to_company((select v from ctx where k = 'p_u2'), '') $$, '22023', null, 'Conversion needs a name');
select lives_ok($$ select public.convert_personal_to_company((select v from ctx where k = 'p_u2'), 'U2 Co') $$, 'The owner converts a personal organization');
select is((select type || ':' || name from public.organizations where id = (select v from ctx where k = 'p_u2')), 'company:U2 Co', 'Conversion sets type and name');
select throws_ok($$ select public.convert_personal_to_company((select v from ctx where k = 'p_u2'), 'Again') $$, '22023', null, 'Conversion is one-way');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000006","role":"authenticated","is_anonymous":true}', true);
select throws_ok($$ select public.convert_personal_to_company((select v from ctx where k = 'p_u6'), 'Guest Co') $$, '42501', 'Sign in with GitHub to convert this organization.', 'A guest cannot convert');
reset role;

-- Team leads manage plain members of their own team
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000003","role":"authenticated","is_anonymous":false}', true);
select lives_ok($$ insert into public.team_members (team_id, user_id, role) values ((select v from ctx where k = 'eng'), 'a3000000-0000-0000-0000-000000000005', 'member') $$, 'A lead adds a member to their team');
select throws_ok($$ insert into public.team_members (team_id, user_id, role) values ((select v from ctx where k = 'eng'), 'a3000000-0000-0000-0000-000000000004', 'lead') $$, '42501', null, 'A lead cannot create another lead');
select throws_ok($$ insert into public.team_members (team_id, user_id, role) values ((select v from ctx where k = 'ops'), 'a3000000-0000-0000-0000-000000000004', 'member') $$, '42501', null, 'A lead cannot manage another team');
delete from public.team_members where team_id = (select v from ctx where k = 'eng') and user_id = 'a3000000-0000-0000-0000-000000000005';
reset role;
select is((select count(*) from public.team_members where team_id = (select v from ctx where k = 'eng') and user_id = 'a3000000-0000-0000-0000-000000000005'), 0::bigint, 'A lead removes a member from their team');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000003","role":"authenticated","is_anonymous":false}', true);
select is((select count(*) from public.audit_logs), 0::bigint, 'A member without project access cannot read the audit log');
reset role;

-- Audit entries carry field names, never values
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated","is_anonymous":false}', true);
insert into public.collections (project_id, name) values ((select v from ctx where k = 'alpha'), 'Coll');
reset role;
insert into ctx (k, v) select 'coll', (select id from public.collections where project_id = (select v from ctx where k = 'alpha') and name = 'Coll');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated","is_anonymous":false}', true);
insert into public.requests (collection_id, name, url, headers)
    values ((select v from ctx where k = 'coll'), 'R', 'https://example.test/a', '[{"key":"Authorization","value":"Bearer sk_live_SECRET1"}]');
reset role;
insert into ctx (k, v) select 'req', (select id from public.requests where collection_id = (select v from ctx where k = 'coll'));
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated","is_anonymous":false}', true);
update public.requests set url = 'https://top-secret.example/path',
    headers = '[{"key":"Authorization","value":"Bearer sk_live_SECRET2"}]' where id = (select v from ctx where k = 'req');
insert into public.mcp_servers (project_id, name, transport, url, headers)
    values ((select v from ctx where k = 'alpha'), 'M', 'http', 'https://mcp.example.test', '{"Authorization":"Bearer zzz_MCP_TOKEN1"}');
update public.mcp_servers set headers = '{"Authorization":"Bearer zzz_MCP_TOKEN2"}' where project_id = (select v from ctx where k = 'alpha') and name = 'M';
reset role;
select ok(exists (select 1 from public.audit_logs where action = 'request.updated' and entity_id = (select v from ctx where k = 'req') and metadata -> 'fields' @> '"headers"'::jsonb and metadata -> 'fields' @> '"url"'::jsonb), 'An update logs the changed field names');
select is((select count(*) from public.audit_logs where metadata::text ~* '(sk_live|top-secret|zzz_mcp|bearer|example\.test)'), 0::bigint, 'No header, token, URL or body value reaches audit metadata');
select ok(exists (select 1 from public.audit_logs where action = 'organization.created' and entity_id = (select v from ctx where k = 'acme')), 'organization.created is logged');
select ok(exists (select 1 from public.audit_logs where action = 'team.created' and organization_id = (select v from ctx where k = 'acme')), 'team.created is logged');
select ok(exists (select 1 from public.audit_logs where action = 'project.created' and entity_id = (select v from ctx where k = 'alpha')), 'project.created is logged');
select ok(exists (select 1 from public.audit_logs where action = 'member.added' and entity_id = 'a3000000-0000-0000-0000-000000000002'), 'member.added is logged');
select ok(exists (select 1 from public.audit_logs where action = 'project_member.added' and entity_id = 'a3000000-0000-0000-0000-000000000002'), 'project_member.added is logged');
select ok(exists (select 1 from public.audit_logs where action = 'invitation.accepted' and actor_id = 'a3000000-0000-0000-0000-000000000002'), 'invitation.accepted is logged');
select ok(exists (select 1 from public.audit_logs where action = 'organization.converted' and entity_id = (select v from ctx where k = 'p_u2')), 'organization.converted is logged');
select ok(exists (select 1 from public.audit_logs where action = 'mcp_server.updated' and project_id = (select v from ctx where k = 'alpha')), 'mcp_server.updated is logged');
select is((select count(*) from public.audit_logs where organization_id = (select v from ctx where k = 'p_u3')), 0::bigint, 'Personal organizations write no audit entries');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ delete from public.audit_logs $$, '42501', null, 'The owner cannot delete audit entries');
select throws_ok($$ update public.audit_logs set action = 'x' $$, '42501', null, 'The owner cannot edit audit entries');
reset role;

-- leave_project
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000002","role":"authenticated","is_anonymous":false}', true);
select lives_ok($$ select public.leave_project((select v from ctx where k = 'alpha')) $$, 'A direct project member leaves');
select is(public.project_role((select v from ctx where k = 'alpha')), null, 'Leaving removes access');
select throws_ok($$ select * from public.accept_invitation('tok-viewer') $$, 'P0001', 'This invitation was already used.', 'A used link does not silently succeed after the member left the project');
reset role;
select ok(exists (select 1 from public.audit_logs where action = 'project_member.left' and entity_id = 'a3000000-0000-0000-0000-000000000002'), 'project_member.left is logged');
insert into public.team_members (team_id, user_id, role) values ((select v from ctx where k = 'eng'), 'a3000000-0000-0000-0000-000000000002', 'member');
insert into public.project_teams (project_id, team_id, role) values ((select v from ctx where k = 'alpha'), (select v from ctx where k = 'eng'), 'viewer');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000002","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.leave_project((select v from ctx where k = 'alpha')) $$, '22023', 'Your access to this project comes from a team. Ask an admin to change it.', 'Team-based access cannot be left');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.leave_project((select v from ctx where k = 'alpha')) $$, '22023', null, 'An owner cannot leave a project');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000006","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.leave_project((select v from ctx where k = 'alpha')) $$, '42501', 'Permission denied for this action.', 'A user without access cannot leave');
reset role;

-- change_member_role / remove_member / owner protection
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000003","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.change_member_role((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000004', 'admin') $$, '42501', 'Permission denied for this action.', 'A plain member cannot change roles');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated","is_anonymous":false}', true);
select lives_ok($$ select public.change_member_role((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000004', 'admin') $$, 'The owner promotes a member to admin');
select lives_ok($$ select public.change_member_role((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000005', 'admin') $$, 'The owner promotes a second admin');
select throws_ok($$ select public.change_member_role((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000002', 'owner') $$, '22023', null, 'Ownership moves only through transfer_ownership');
select throws_ok($$ select public.change_member_role((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000001', 'admin') $$, '42501', null, 'The owner role cannot be changed directly');
select throws_ok($$ select public.remove_member((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000001') $$, '42501', 'The owner cannot leave or be removed. Transfer ownership first.', 'The only owner cannot leave');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000004","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.remove_member((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000001') $$, '42501', 'The owner cannot leave or be removed. Transfer ownership first.', 'An admin cannot remove the owner');
select throws_ok($$ select public.remove_member((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000005') $$, '42501', 'Permission denied for this action.', 'An admin cannot remove another admin');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000002","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.remove_member((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000003') $$, '42501', 'Permission denied for this action.', 'A plain member cannot remove others');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000004","role":"authenticated","is_anonymous":false}', true);
select lives_ok($$ select public.remove_member((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000003') $$, 'An admin removes a member');
reset role;
select is((select count(*) from public.organization_members where organization_id = (select v from ctx where k = 'acme') and user_id = 'a3000000-0000-0000-0000-000000000003'), 0::bigint, 'The member is gone');
select is((select count(*) from public.team_members where team_id = (select v from ctx where k = 'eng') and user_id = 'a3000000-0000-0000-0000-000000000003'), 0::bigint, 'Removing a member also removes their team role');
select ok(exists (select 1 from public.audit_logs where action = 'member.removed' and entity_id = 'a3000000-0000-0000-0000-000000000003'), 'member.removed is logged');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000002","role":"authenticated","is_anonymous":false}', true);
select lives_ok($$ select public.remove_member((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000002') $$, 'A member can leave');
reset role;
select ok(exists (select 1 from public.audit_logs where action = 'member.left' and entity_id = 'a3000000-0000-0000-0000-000000000002'), 'member.left is logged');
select is((select count(*) from public.team_members where user_id = 'a3000000-0000-0000-0000-000000000002' and team_id = (select v from ctx where k = 'eng')), 0::bigint, 'Leaving also removes team membership');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000003","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select * from public.accept_invitation('tok-viewer') $$, 'P0001', 'This invitation was already used.', 'A removed member cannot rejoin through a used link');
reset role;
select ok(exists (select 1 from public.audit_logs where action = 'member.role_changed' and entity_id = 'a3000000-0000-0000-0000-000000000004'), 'member.role_changed is logged');

-- transfer_ownership
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000004","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.transfer_ownership((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000005') $$, '42501', 'Permission denied for this action.', 'Only the owner can transfer ownership');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.transfer_ownership((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000006') $$, 'P0002', null, 'The new owner must be a member');
select throws_ok($$ select public.transfer_ownership((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000001') $$, '22023', null, 'You cannot transfer to yourself');
select lives_ok($$ select public.transfer_ownership((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000004') $$, 'The owner transfers ownership');
reset role;
select is((select role from public.organization_members where organization_id = (select v from ctx where k = 'acme') and user_id = 'a3000000-0000-0000-0000-000000000004'), 'owner', 'The new owner has the owner role');
select is((select role from public.organization_members where organization_id = (select v from ctx where k = 'acme') and user_id = 'a3000000-0000-0000-0000-000000000001'), 'admin', 'The previous owner becomes admin');
select is((select owner_id from public.organizations where id = (select v from ctx where k = 'acme')), 'a3000000-0000-0000-0000-000000000004'::uuid, 'organizations.owner_id follows');
select is((select count(*) from public.organization_members where organization_id = (select v from ctx where k = 'acme') and role = 'owner'), 1::bigint, 'There is exactly one owner');
select ok(exists (select 1 from public.audit_logs where action = 'ownership.transferred' and entity_id = 'a3000000-0000-0000-0000-000000000004'), 'ownership.transferred is logged');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000001","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.transfer_ownership((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000005') $$, '42501', 'Permission denied for this action.', 'The previous owner can no longer transfer');
select lives_ok($$ select public.remove_member((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000001') $$, 'The previous owner can now leave');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000004","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.remove_member((select v from ctx where k = 'acme'), 'a3000000-0000-0000-0000-000000000004') $$, '42501', 'The owner cannot leave or be removed. Transfer ownership first.', 'The new sole owner cannot leave');
reset role;

-- Optimistic concurrency: a stale write never overwrites
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000004","role":"authenticated","is_anonymous":false}', true);
select lives_ok($$ do $b$
    declare cur integer; n integer;
    begin
        select version into cur from public.collections where id = (select v from ctx where k = 'coll');
        update public.collections set name = 'Writer A' where id = (select v from ctx where k = 'coll') and version = cur;
        get diagnostics n = row_count;
        assert n = 1, 'the first writer must succeed';
        update public.collections set name = 'Writer B' where id = (select v from ctx where k = 'coll') and version = cur;
        get diagnostics n = row_count;
        assert n = 0, 'the stale writer must match no row';
        assert (select name from public.collections where id = (select v from ctx where k = 'coll')) = 'Writer A', 'the first write must survive';
        assert (select version from public.collections where id = (select v from ctx where k = 'coll')) = cur + 1, 'only one version bump';
    end $b$ $$, 'A stale-version update is a conflict and does not overwrite');
reset role;

-- soft_delete_organization / restore_organization / purge
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000005","role":"authenticated","is_anonymous":false}', true);
select lives_ok($$ select public.create_organization('Doomed') $$, 'U5 creates an organization to delete');
reset role;
insert into ctx (k, v) select 'doomed', (select id from public.organizations where name = 'Doomed');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000005","role":"authenticated","is_anonymous":false}', true);
select lives_ok($$ select public.create_project((select v from ctx where k = 'doomed'), 'D1') $$, 'U5 creates a project');
reset role;
insert into ctx (k, v) select 'dproj', (select id from public.projects where organization_id = (select v from ctx where k = 'doomed'));
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000005","role":"authenticated","is_anonymous":false}', true);
insert into public.collections (project_id, name) values ((select v from ctx where k = 'dproj'), 'D coll');
select throws_ok($$ select public.soft_delete_organization((select v from ctx where k = 'doomed'), 'doomed') $$, '22023', 'The name you typed does not match the organization name.', 'The exact organization name must be typed');
select throws_ok($$ select public.soft_delete_organization((select v from ctx where k = 'p_u5'), 'Personal') $$, '42501', 'A personal organization cannot be deleted.', 'A personal organization cannot be deleted');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000004","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.soft_delete_organization((select v from ctx where k = 'doomed'), 'Doomed') $$, '42501', 'Permission denied for this action.', 'Only the owner can delete');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000005","role":"authenticated","is_anonymous":false}', true);
select lives_ok($$ select public.soft_delete_organization((select v from ctx where k = 'doomed'), 'Doomed') $$, 'The owner soft-deletes the organization');
select is((select count(*) from public.organizations where id = (select v from ctx where k = 'doomed')), 0::bigint, 'A soft-deleted organization is hidden');
select is((select count(*) from public.projects where id = (select v from ctx where k = 'dproj')), 0::bigint, 'Its projects are hidden');
select is((select count(*) from public.collections where project_id = (select v from ctx where k = 'dproj')), 0::bigint, 'Its data is hidden');
select is((select count(*) from public.list_deleted_organizations()), 1::bigint, 'The owner can list it for restore');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000004","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.restore_organization((select v from ctx where k = 'doomed')) $$, '42501', 'Permission denied for this action.', 'Only the owner can restore');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000005","role":"authenticated","is_anonymous":false}', true);
select lives_ok($$ select public.restore_organization((select v from ctx where k = 'doomed')) $$, 'The owner restores within 30 days');
select is((select count(*) from public.collections where project_id = (select v from ctx where k = 'dproj')), 1::bigint, 'Restoring brings the data back');
select lives_ok($$ select public.soft_delete_organization((select v from ctx where k = 'doomed'), 'Doomed') $$, 'The owner deletes it again');
reset role;
update public.organizations set deleted_at = now() - interval '31 days' where id = (select v from ctx where k = 'doomed');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000005","role":"authenticated","is_anonymous":false}', true);
select throws_ok($$ select public.restore_organization((select v from ctx where k = 'doomed')) $$, '22023', 'The 30-day restore period has expired.', 'Restore fails after 30 days');
select is((select count(*) from public.list_deleted_organizations()), 0::bigint, 'An expired deletion is no longer listed');
reset role;
select is((select public.purge_deleted_organizations()), 1::bigint, 'The purge hard-deletes organizations deleted more than 30 days ago');
select is((select count(*) from public.organizations where id = (select v from ctx where k = 'doomed')), 0::bigint, 'The organization row is gone');
select is((select count(*) from public.projects where id = (select v from ctx where k = 'dproj')), 0::bigint, 'Its projects are gone');
select is((select count(*) from public.collections where project_id = (select v from ctx where k = 'dproj')), 0::bigint, 'Its data is gone');
select ok(exists (select 1 from public.audit_logs where organization_id = (select v from ctx where k = 'doomed') and action = 'organization.deleted'), 'The audit trail outlives the organization');
select ok(exists (select 1 from public.audit_logs where organization_id = (select v from ctx where k = 'doomed') and action = 'organization.restored'), 'organization.restored was logged');

-- Retention
insert into public.audit_logs (organization_id, action, entity_type, created_at) values ((select v from ctx where k = 'acme'), 'old.entry', 'x', now() - interval '91 days');
select is((select public.purge_audit_logs()), 1::bigint, 'The purge removes audit entries older than 90 days');
select is((select count(*) from public.audit_logs where action = 'old.entry'), 0::bigint, 'The old entry is gone');
select ok((select count(*) from public.audit_logs where organization_id = (select v from ctx where k = 'acme')) > 0, 'Recent entries are kept');
select is((select count(*) from cron.job where jobname in ('purge-audit-logs', 'purge-deleted-organizations')), 2::bigint, 'Both retention jobs are scheduled');

-- Account deletion
select throws_ok($$ delete from auth.users where id = 'a3000000-0000-0000-0000-000000000004' $$, '23503', 'Transfer ownership of your organizations before deleting the account.', 'A user who owns a company cannot be deleted');
select lives_ok($$ delete from auth.users where id = 'a3000000-0000-0000-0000-000000000006' $$, 'A user with only a personal organization can be deleted');
select is((select count(*) from public.organizations where id = (select v from ctx where k = 'p_u6')), 0::bigint, 'The personal organization goes with its owner');

select * from finish();
rollback;
