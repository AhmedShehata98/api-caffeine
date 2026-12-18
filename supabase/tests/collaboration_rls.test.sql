-- Run with `supabase test db`; fixtures are rolled back.
-- Generated from the intent below; every statement is one pgTAP assertion.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(119);

-- ---------------------------------------------------------------------------
-- Fixtures. Org A: U1 owner, U2 admin, U3 editor(P1), U4 viewer(P1),
-- U5 viewer(P2)+team T1 editor(P2), U6 team T2 only (no project access).
-- Org B: U7 owner. P1/P2 belong to A, P3 to B.
-- ---------------------------------------------------------------------------
insert into auth.users (id) values ('a2000000-0000-0000-0000-000000000001'), ('a2000000-0000-0000-0000-000000000002'), ('a2000000-0000-0000-0000-000000000003'), ('a2000000-0000-0000-0000-000000000004'), ('a2000000-0000-0000-0000-000000000005'), ('a2000000-0000-0000-0000-000000000006'), ('a2000000-0000-0000-0000-000000000007');
insert into public.organizations (id, name, type, owner_id) values
    ('b2000000-0000-0000-0000-000000000001', 'Collab A', 'company', 'a2000000-0000-0000-0000-000000000001'),
    ('b2000000-0000-0000-0000-000000000002', 'Collab B', 'company', 'a2000000-0000-0000-0000-000000000007');
insert into public.organization_members (organization_id, user_id, role) values
    ('b2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001', 'owner'), ('b2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000002', 'admin'), ('b2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000003', 'member'),
    ('b2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000004', 'member'), ('b2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000005', 'member'), ('b2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000006', 'member'),
    ('b2000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000007', 'owner');
insert into public.teams (id, organization_id, name) values ('e2000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000001', 'T1'), ('e2000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000001', 'T2');
insert into public.team_members (team_id, user_id, role) values ('e2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000005', 'member'), ('e2000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000006', 'lead');
insert into public.projects (id, organization_id, name) values ('c2000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000001', 'P1'), ('c2000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000001', 'P2'), ('c2000000-0000-0000-0000-000000000003', 'b2000000-0000-0000-0000-000000000002', 'P3');
insert into public.project_members (project_id, user_id, role) values
    ('c2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000003', 'editor'), ('c2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000004', 'viewer'), ('c2000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000005', 'viewer'), ('c2000000-0000-0000-0000-000000000003', 'a2000000-0000-0000-0000-000000000007', 'editor');
insert into public.project_teams (project_id, team_id, role) values ('c2000000-0000-0000-0000-000000000002', 'e2000000-0000-0000-0000-000000000001', 'editor');
insert into public.collections (id, project_id, name) values ('d2000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'C1'), ('d2000000-0000-0000-0000-000000000002', 'c2000000-0000-0000-0000-000000000002', 'C2'), ('d2000000-0000-0000-0000-000000000003', 'c2000000-0000-0000-0000-000000000003', 'C3');
insert into public.requests (id, collection_id, name) values ('f2000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000001', 'R1'), ('f2000000-0000-0000-0000-000000000003', 'd2000000-0000-0000-0000-000000000003', 'R3');
insert into public.pipelines (id, project_id, name) values ('11000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'PL1'), ('11000000-0000-0000-0000-000000000003', 'c2000000-0000-0000-0000-000000000003', 'PL3');
insert into public.mcp_servers (id, project_id, name, transport, command) values ('12000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'M1', 'stdio', 'dart'), ('12000000-0000-0000-0000-000000000003', 'c2000000-0000-0000-0000-000000000003', 'M3', 'stdio', 'dart');
insert into public.environments (id, project_id, name) values ('13000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'E1'), ('13000000-0000-0000-0000-000000000003', 'c2000000-0000-0000-0000-000000000003', 'E3');
insert into public.env_vars (id, environment_id, key) values ('14000000-0000-0000-0000-000000000001', '13000000-0000-0000-0000-000000000001', 'V1'), ('14000000-0000-0000-0000-000000000003', '13000000-0000-0000-0000-000000000003', 'V3');
insert into public.invitations (id, organization_id, token_hash, role, created_by) values ('16000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000001', 'hash-1', 'member', 'a2000000-0000-0000-0000-000000000001');
-- Audit triggers also logged the fixtures above; start from a clean log.
set local app.audit_retention = 'on';
delete from public.audit_logs;
set local app.audit_retention = 'off';
insert into public.audit_logs (id, organization_id, project_id, actor_id, action, entity_type) values
    ('15000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000003', 'request.updated', 'request'),
    ('15000000-0000-0000-0000-000000000002', 'b2000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000005', 'request.updated', 'request'),
    ('15000000-0000-0000-0000-000000000003', 'b2000000-0000-0000-0000-000000000001', null, 'a2000000-0000-0000-0000-000000000001', 'member.role_changed', 'member'),
    ('15000000-0000-0000-0000-000000000004', 'b2000000-0000-0000-0000-000000000002', 'c2000000-0000-0000-0000-000000000003', 'a2000000-0000-0000-0000-000000000007', 'request.updated', 'request');

-- Structure
select ok((select bool_and(relrowsecurity) from pg_class where oid = any(array['public.users'::regclass, 'public.organizations'::regclass, 'public.organization_members'::regclass, 'public.projects'::regclass, 'public.teams'::regclass, 'public.team_members'::regclass, 'public.project_teams'::regclass, 'public.project_members'::regclass, 'public.invitations'::regclass, 'public.audit_logs'::regclass, 'public.collections'::regclass, 'public.requests'::regclass, 'public.pipelines'::regclass, 'public.mcp_servers'::regclass, 'public.environments'::regclass, 'public.env_vars'::regclass])), 'RLS is enabled on every collaboration table');
select ok(not (select rolbypassrls from pg_roles where rolname = 'authenticated'), 'authenticated cannot bypass RLS');

-- 1. Org A user cannot read, change or create anything in org B
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((select count(*) from public.collections where id = 'd2000000-0000-0000-0000-000000000003'), 0::bigint, 'Org A user cannot read collections of org B');
select is((select count(*) from public.requests where id = 'f2000000-0000-0000-0000-000000000003'), 0::bigint, 'Org A user cannot read requests of org B');
select is((select count(*) from public.pipelines where id = '11000000-0000-0000-0000-000000000003'), 0::bigint, 'Org A user cannot read pipelines of org B');
select is((select count(*) from public.mcp_servers where id = '12000000-0000-0000-0000-000000000003'), 0::bigint, 'Org A user cannot read mcp_servers of org B');
select is((select count(*) from public.environments where id = '13000000-0000-0000-0000-000000000003'), 0::bigint, 'Org A user cannot read environments of org B');
select is((select count(*) from public.env_vars where id = '14000000-0000-0000-0000-000000000003'), 0::bigint, 'Org A user cannot read env_vars of org B');
select is((select count(*) from public.projects where id = 'c2000000-0000-0000-0000-000000000003'), 0::bigint, 'Org A user cannot read a project of org B');
select is((select count(*) from public.organizations where id = 'b2000000-0000-0000-0000-000000000002'), 0::bigint, 'Org A user cannot read org B');
select is((select count(*) from public.organization_members where organization_id = 'b2000000-0000-0000-0000-000000000002'), 0::bigint, 'Org A user cannot read org B members');
select is((select count(*) from public.project_members where project_id = 'c2000000-0000-0000-0000-000000000003'), 0::bigint, 'Org A user cannot read project members of org B');
select is((select count(*) from public.audit_logs where organization_id = 'b2000000-0000-0000-0000-000000000002'), 0::bigint, 'Org A admin cannot read the audit log of org B');
select throws_ok($$ insert into public.collections (project_id, name) values ('c2000000-0000-0000-0000-000000000003', 'x') $$, '42501', null, 'Org A user cannot insert into collections of org B');
select throws_ok($$ insert into public.requests (collection_id, name) values ('d2000000-0000-0000-0000-000000000003', 'x') $$, '42501', null, 'Org A user cannot insert into requests of org B');
select throws_ok($$ insert into public.pipelines (project_id, name) values ('c2000000-0000-0000-0000-000000000003', 'x') $$, '42501', null, 'Org A user cannot insert into pipelines of org B');
select throws_ok($$ insert into public.mcp_servers (project_id, name, transport, command) values ('c2000000-0000-0000-0000-000000000003', 'x', 'stdio', 'dart') $$, '42501', null, 'Org A user cannot insert into mcp_servers of org B');
select throws_ok($$ insert into public.environments (project_id, name) values ('c2000000-0000-0000-0000-000000000003', 'x') $$, '42501', null, 'Org A user cannot insert into environments of org B');
select throws_ok($$ insert into public.env_vars (environment_id, key) values ('13000000-0000-0000-0000-000000000003', 'x') $$, '42501', null, 'Org A user cannot insert into env_vars of org B');
update public.collections set name = 'hacked' where id = 'd2000000-0000-0000-0000-000000000003';
delete from public.collections where id = 'd2000000-0000-0000-0000-000000000003';
update public.requests set name = 'hacked' where id = 'f2000000-0000-0000-0000-000000000003';
delete from public.requests where id = 'f2000000-0000-0000-0000-000000000003';
update public.pipelines set name = 'hacked' where id = '11000000-0000-0000-0000-000000000003';
delete from public.pipelines where id = '11000000-0000-0000-0000-000000000003';
update public.mcp_servers set name = 'hacked' where id = '12000000-0000-0000-0000-000000000003';
delete from public.mcp_servers where id = '12000000-0000-0000-0000-000000000003';
update public.environments set name = 'hacked' where id = '13000000-0000-0000-0000-000000000003';
delete from public.environments where id = '13000000-0000-0000-0000-000000000003';
update public.env_vars set key = 'hacked' where id = '14000000-0000-0000-0000-000000000003';
delete from public.env_vars where id = '14000000-0000-0000-0000-000000000003';
update public.organizations set name = 'hacked' where id = 'b2000000-0000-0000-0000-000000000002';
delete from public.projects where id = 'c2000000-0000-0000-0000-000000000003';
reset role;
select is((select name from public.collections where id = 'd2000000-0000-0000-0000-000000000003'), 'C3', 'Org A user could not update or delete collections of org B');
select is((select name from public.requests where id = 'f2000000-0000-0000-0000-000000000003'), 'R3', 'Org A user could not update or delete requests of org B');
select is((select name from public.pipelines where id = '11000000-0000-0000-0000-000000000003'), 'PL3', 'Org A user could not update or delete pipelines of org B');
select is((select name from public.mcp_servers where id = '12000000-0000-0000-0000-000000000003'), 'M3', 'Org A user could not update or delete mcp_servers of org B');
select is((select name from public.environments where id = '13000000-0000-0000-0000-000000000003'), 'E3', 'Org A user could not update or delete environments of org B');
select is((select key from public.env_vars where id = '14000000-0000-0000-0000-000000000003'), 'V3', 'Org A user could not update or delete env_vars of org B');
select is((select name from public.organizations where id = 'b2000000-0000-0000-0000-000000000002'), 'Collab B', 'Org A user could not rename org B');
select is((select count(*) from public.projects where id = 'c2000000-0000-0000-0000-000000000003'), 1::bigint, 'Org A user could not delete a project of org B');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000007","role":"authenticated"}', true);
select is((select count(*) from public.collections where id = 'd2000000-0000-0000-0000-000000000001'), 0::bigint, 'Org B owner cannot read collections of org A');
select is((select count(*) from public.audit_logs where organization_id = 'b2000000-0000-0000-0000-000000000001'), 0::bigint, 'Org B owner cannot read the audit log of org A');
reset role;

-- 2. Viewer (U4 on P1) can read but not write
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000004","role":"authenticated"}', true);
select is((select count(*) from public.collections where id = 'd2000000-0000-0000-0000-000000000001'), 1::bigint, 'Viewer can read collections');
select is((select count(*) from public.requests where id = 'f2000000-0000-0000-0000-000000000001'), 1::bigint, 'Viewer can read requests');
select is((select count(*) from public.pipelines where id = '11000000-0000-0000-0000-000000000001'), 1::bigint, 'Viewer can read pipelines');
select is((select count(*) from public.mcp_servers where id = '12000000-0000-0000-0000-000000000001'), 1::bigint, 'Viewer can read mcp_servers');
select is((select count(*) from public.environments where id = '13000000-0000-0000-0000-000000000001'), 1::bigint, 'Viewer can read environments');
select is((select count(*) from public.env_vars where id = '14000000-0000-0000-0000-000000000001'), 1::bigint, 'Viewer can read env_vars');
select throws_ok($$ insert into public.collections (project_id, name) values ('c2000000-0000-0000-0000-000000000001', 'x') $$, '42501', null, 'Viewer cannot insert into collections');
select throws_ok($$ insert into public.requests (collection_id, name) values ('d2000000-0000-0000-0000-000000000001', 'x') $$, '42501', null, 'Viewer cannot insert into requests');
select throws_ok($$ insert into public.pipelines (project_id, name) values ('c2000000-0000-0000-0000-000000000001', 'x') $$, '42501', null, 'Viewer cannot insert into pipelines');
select throws_ok($$ insert into public.mcp_servers (project_id, name, transport, command) values ('c2000000-0000-0000-0000-000000000001', 'x', 'stdio', 'dart') $$, '42501', null, 'Viewer cannot insert into mcp_servers');
select throws_ok($$ insert into public.environments (project_id, name) values ('c2000000-0000-0000-0000-000000000001', 'x') $$, '42501', null, 'Viewer cannot insert into environments');
select throws_ok($$ insert into public.env_vars (environment_id, key) values ('13000000-0000-0000-0000-000000000001', 'x') $$, '42501', null, 'Viewer cannot insert into env_vars');
update public.collections set name = 'viewer edit' where id = 'd2000000-0000-0000-0000-000000000001';
delete from public.collections where id = 'd2000000-0000-0000-0000-000000000001';
update public.requests set name = 'viewer edit' where id = 'f2000000-0000-0000-0000-000000000001';
delete from public.requests where id = 'f2000000-0000-0000-0000-000000000001';
update public.pipelines set name = 'viewer edit' where id = '11000000-0000-0000-0000-000000000001';
delete from public.pipelines where id = '11000000-0000-0000-0000-000000000001';
update public.mcp_servers set name = 'viewer edit' where id = '12000000-0000-0000-0000-000000000001';
delete from public.mcp_servers where id = '12000000-0000-0000-0000-000000000001';
update public.environments set name = 'viewer edit' where id = '13000000-0000-0000-0000-000000000001';
delete from public.environments where id = '13000000-0000-0000-0000-000000000001';
update public.env_vars set key = 'viewer edit' where id = '14000000-0000-0000-0000-000000000001';
delete from public.env_vars where id = '14000000-0000-0000-0000-000000000001';
reset role;
select is((select name from public.collections where id = 'd2000000-0000-0000-0000-000000000001'), 'C1', 'Viewer could not update or delete collections');
select is((select name from public.requests where id = 'f2000000-0000-0000-0000-000000000001'), 'R1', 'Viewer could not update or delete requests');
select is((select name from public.pipelines where id = '11000000-0000-0000-0000-000000000001'), 'PL1', 'Viewer could not update or delete pipelines');
select is((select name from public.mcp_servers where id = '12000000-0000-0000-0000-000000000001'), 'M1', 'Viewer could not update or delete mcp_servers');
select is((select name from public.environments where id = '13000000-0000-0000-0000-000000000001'), 'E1', 'Viewer could not update or delete environments');
select is((select key from public.env_vars where id = '14000000-0000-0000-0000-000000000001'), 'V1', 'Viewer could not update or delete env_vars');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000004","role":"authenticated"}', true);
select is((select count(*) from public.audit_logs), 0::bigint, 'Viewer cannot read the audit log');
reset role;

-- Editor (U3 on P1) can write in P1 only
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select lives_ok($$ insert into public.collections (project_id, name) values ('c2000000-0000-0000-0000-000000000001', 'x') $$, 'Editor can insert into collections');
select lives_ok($$ insert into public.requests (collection_id, name) values ('d2000000-0000-0000-0000-000000000001', 'x') $$, 'Editor can insert into requests');
select lives_ok($$ insert into public.pipelines (project_id, name) values ('c2000000-0000-0000-0000-000000000001', 'x') $$, 'Editor can insert into pipelines');
select lives_ok($$ insert into public.mcp_servers (project_id, name, transport, command) values ('c2000000-0000-0000-0000-000000000001', 'x', 'stdio', 'dart') $$, 'Editor can insert into mcp_servers');
select lives_ok($$ insert into public.environments (project_id, name) values ('c2000000-0000-0000-0000-000000000001', 'x') $$, 'Editor can insert into environments');
select lives_ok($$ insert into public.env_vars (environment_id, key) values ('13000000-0000-0000-0000-000000000001', 'x') $$, 'Editor can insert into env_vars');
select lives_ok($$ update public.collections set name = 'C1 edited' where id = 'd2000000-0000-0000-0000-000000000001' $$, 'Editor can update a collection');
select throws_ok($$ insert into public.collections (project_id, name) values ('c2000000-0000-0000-0000-000000000002', 'x') $$, '42501', null, 'Editor cannot write to a project without access');
select is((select count(*) from public.audit_logs where id = '15000000-0000-0000-0000-000000000001'), 1::bigint, 'Editor reads the audit log of their project');
select is((select count(*) from public.audit_logs where id in ('15000000-0000-0000-0000-000000000002', '15000000-0000-0000-0000-000000000003')), 0::bigint, 'Editor cannot read other project or org-level log entries');
reset role;

-- 3. Effective role = highest of direct and team roles
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000005","role":"authenticated"}', true);
select is(public.project_role('c2000000-0000-0000-0000-000000000002'), 'editor', 'Direct viewer + team editor resolves to editor');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000005","role":"authenticated"}', true);
select is(public.project_role('c2000000-0000-0000-0000-000000000001'), null, 'Role in one project does not leak into another');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000004","role":"authenticated"}', true);
select is(public.project_role('c2000000-0000-0000-0000-000000000001'), 'viewer', 'Direct viewer resolves to viewer');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select is(public.project_role('c2000000-0000-0000-0000-000000000001'), 'editor', 'Direct editor resolves to editor');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000006","role":"authenticated"}', true);
select is(public.project_role('c2000000-0000-0000-0000-000000000001'), null, 'Team membership without project_teams grants nothing (P1)');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000006","role":"authenticated"}', true);
select is(public.project_role('c2000000-0000-0000-0000-000000000002'), null, 'Team membership without project_teams grants nothing (P2)');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is(public.project_role('c2000000-0000-0000-0000-000000000001'), 'editor', 'Org admin has editor access to every project');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is(public.project_role('c2000000-0000-0000-0000-000000000002'), 'editor', 'Org owner has editor access to every project');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is(public.project_role('c2000000-0000-0000-0000-000000000003'), null, 'Org admin has no access to another organization');
select is(public.has_project_access('c2000000-0000-0000-0000-000000000001', 'owner'), false, 'Unknown required_role is rejected');
select is(public.has_project_access('c2000000-0000-0000-0000-000000000001', 'viewer'), true, 'Admin passes a viewer check');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000004","role":"authenticated"}', true);
select is(public.has_project_access('c2000000-0000-0000-0000-000000000001', 'editor'), false, 'Viewer fails an editor check');
reset role;
delete from public.project_teams where project_id = 'c2000000-0000-0000-0000-000000000002' and team_id = 'e2000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000005","role":"authenticated"}', true);
select is(public.project_role('c2000000-0000-0000-0000-000000000002'), 'viewer', 'Removing the team grant leaves the direct viewer role');
reset role;
update public.project_members set role = 'editor' where project_id = 'c2000000-0000-0000-0000-000000000002' and user_id = 'a2000000-0000-0000-0000-000000000005';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000005","role":"authenticated"}', true);
select is(public.project_role('c2000000-0000-0000-0000-000000000002'), 'editor', 'Direct editor role applies without the team');
reset role;

-- 6. A soft-deleted organization disappears from every query
update public.organizations set deleted_at = now() where id = 'b2000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((select count(*) from public.organizations where id = 'b2000000-0000-0000-0000-000000000001'), 0::bigint, 'Soft-deleted org is hidden');
select is((select count(*) from public.projects where organization_id = 'b2000000-0000-0000-0000-000000000001'), 0::bigint, 'Soft-deleted org projects are hidden');
select is((select count(*) from public.collections where id = 'd2000000-0000-0000-0000-000000000001'), 0::bigint, 'Soft-deleted org data is hidden from the owner');
select is(public.has_project_access('c2000000-0000-0000-0000-000000000001', 'viewer'), false, 'Soft-deleted org grants no project access');
select is(public.is_org_member('b2000000-0000-0000-0000-000000000001'), false, 'Soft-deleted org has no members');
reset role;
update public.organizations set deleted_at = null where id = 'b2000000-0000-0000-0000-000000000001';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((select count(*) from public.organizations where id = 'b2000000-0000-0000-0000-000000000001'), 1::bigint, 'Restored org is visible again');
reset role;

-- Organization and membership rules
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
update public.organizations set name = 'member rename' where id = 'b2000000-0000-0000-0000-000000000001';
reset role;
select is((select name from public.organizations where id = 'b2000000-0000-0000-0000-000000000001'), 'Collab A', 'A plain member cannot rename the org');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select lives_ok($$ update public.organizations set name = 'Collab A2' where id = 'b2000000-0000-0000-0000-000000000001' $$, 'An admin can rename the org');
select throws_ok($$ update public.organizations set type = 'personal' where id = 'b2000000-0000-0000-0000-000000000001' $$, '42501', null, 'type cannot be changed directly');
select throws_ok($$ update public.organizations set owner_id = 'a2000000-0000-0000-0000-000000000002' where id = 'b2000000-0000-0000-0000-000000000001' $$, '42501', null, 'owner_id cannot be changed directly');
select throws_ok($$ update public.organizations set deleted_at = now() where id = 'b2000000-0000-0000-0000-000000000001' $$, '42501', null, 'deleted_at cannot be changed directly');
select throws_ok($$ insert into public.organization_members (organization_id, user_id, role) values ('b2000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000002', 'member') $$, '42501', null, 'Members cannot be added directly');
select throws_ok($$ delete from public.organization_members where organization_id = 'b2000000-0000-0000-0000-000000000001' and user_id = 'a2000000-0000-0000-0000-000000000003' $$, '42501', null, 'Members cannot be removed directly');
select lives_ok($$ insert into public.teams (organization_id, name) values ('b2000000-0000-0000-0000-000000000001', 'T3') $$, 'An admin can create a team');
select lives_ok($$ insert into public.project_members (project_id, user_id, role) values ('c2000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000006', 'viewer') $$, 'An admin can grant project access');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000004","role":"authenticated"}', true);
select throws_ok($$ insert into public.teams (organization_id, name) values ('b2000000-0000-0000-0000-000000000001', 'T4') $$, '42501', null, 'A plain member cannot create a team');
select throws_ok($$ insert into public.project_members (project_id, user_id, role) values ('c2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000004', 'editor') $$, '42501', null, 'A viewer cannot grant themselves editor');
select throws_ok($$ insert into public.projects (organization_id, name) values ('b2000000-0000-0000-0000-000000000001', 'P4') $$, '42501', null, 'A plain member cannot create a project');
select is((select count(*) from public.invitations), 0::bigint, 'A plain member cannot read invitations');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is((select count(*) from public.invitations), 1::bigint, 'An admin can read invitations');
select is((select count(*) from public.users), 6::bigint, 'A user sees the profiles of org coworkers only');
reset role;
select throws_ok($$ insert into public.team_members (team_id, user_id) values ('e2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000007') $$, '23514', null, 'A non-member cannot join a team');
select throws_ok($$ insert into public.project_members (project_id, user_id, role) values ('c2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000007', 'viewer') $$, '23514', null, 'A non-member cannot get project access');
select throws_ok($$ insert into public.project_teams (project_id, team_id, role) values ('c2000000-0000-0000-0000-000000000003', 'e2000000-0000-0000-0000-000000000001', 'viewer') $$, '23514', null, 'A team cannot be granted a project of another org');
select throws_ok($$ insert into public.invitations (organization_id, project_id, token_hash, role, created_by) values ('b2000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000003', 'hash-x', 'viewer', 'a2000000-0000-0000-0000-000000000001') $$, '23514', null, 'An invitation cannot target a project of another org');
select throws_ok($$ insert into public.invitations (organization_id, project_id, team_id, token_hash, role, created_by) values ('b2000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000001', 'hash-y', 'viewer', 'a2000000-0000-0000-0000-000000000001') $$, '23514', null, 'An invitation targets a project or a team, not both');
select throws_ok($$ insert into public.organization_members (organization_id, user_id, role) values ('b2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000007', 'owner') $$, '23505', null, 'An organization has exactly one owner');
select is((select count(*) from public.invitations where token_hash = 'hash-1'), 1::bigint, 'Invitations store only the token hash');
delete from public.organization_members where organization_id = 'b2000000-0000-0000-0000-000000000001' and user_id = 'a2000000-0000-0000-0000-000000000003';
select is((select count(*) from public.project_members where user_id = 'a2000000-0000-0000-0000-000000000003' and project_id = 'c2000000-0000-0000-0000-000000000001'), 0::bigint, 'Leaving the org removes direct project roles');
select is((select count(*) from public.team_members where user_id = 'a2000000-0000-0000-0000-000000000005' and team_id = 'e2000000-0000-0000-0000-000000000001'), 1::bigint, 'Removing one member leaves others in their teams');
delete from public.organization_members where organization_id = 'b2000000-0000-0000-0000-000000000001' and user_id = 'a2000000-0000-0000-0000-000000000005';
select is((select count(*) from public.team_members where user_id = 'a2000000-0000-0000-0000-000000000005' and team_id = 'e2000000-0000-0000-0000-000000000001'), 0::bigint, 'Leaving the org removes team memberships');

-- Versioning and project lock
select is((select version from public.collections where id = 'd2000000-0000-0000-0000-000000000002'), 1, 'New rows start at version 1');
update public.collections set name = 'C2 v2' where id = 'd2000000-0000-0000-0000-000000000002';
select is((select version from public.collections where id = 'd2000000-0000-0000-0000-000000000002'), 2, 'An update increments the version');
update public.collections set name = 'stale write' where id = 'd2000000-0000-0000-0000-000000000002' and version = 1;
select is((select name from public.collections where id = 'd2000000-0000-0000-0000-000000000002'), 'C2 v2', 'A stale-version update changes nothing');
select throws_ok($$ update public.collections set project_id = 'c2000000-0000-0000-0000-000000000002' where id = 'd2000000-0000-0000-0000-000000000001' $$, '42501', null, 'A collection cannot move to another project');
select throws_ok($$ update public.projects set organization_id = 'b2000000-0000-0000-0000-000000000002' where id = 'c2000000-0000-0000-0000-000000000002' $$, '42501', null, 'A project cannot move to another organization');
insert into public.requests (id, collection_id, project_id, name) values ('f2000000-0000-0000-0000-000000000009', 'd2000000-0000-0000-0000-000000000002', 'c2000000-0000-0000-0000-000000000003', 'forced');
select is((select project_id from public.requests where id = 'f2000000-0000-0000-0000-000000000009'), 'c2000000-0000-0000-0000-000000000002'::uuid, 'A request always takes its collection project');
select throws_ok($$ insert into public.env_vars (environment_id, key, value, secret) values ('13000000-0000-0000-0000-000000000001', 'tok', 'hunter2', true) $$, '23514', null, 'A secret variable cannot carry a value');

-- Audit log is append-only
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a2000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((select count(*) from public.audit_logs where id in ('15000000-0000-0000-0000-000000000001', '15000000-0000-0000-0000-000000000002', '15000000-0000-0000-0000-000000000003')), 3::bigint, 'Org owner reads the whole org log');
select throws_ok($$ update public.audit_logs set action = 'x' $$, '42501', null, 'Owner cannot update audit entries');
select throws_ok($$ delete from public.audit_logs $$, '42501', null, 'Owner cannot delete audit entries');
select throws_ok($$ insert into public.audit_logs (organization_id, action, entity_type) values ('b2000000-0000-0000-0000-000000000001', 'forged', 'x') $$, '42501', null, 'Owner cannot forge audit entries');
reset role;
select throws_ok($$ update public.audit_logs set action = 'x' $$, '42501', null, 'Even a superuser update is rejected');
select throws_ok($$ delete from public.audit_logs $$, '42501', null, 'Even a superuser delete is rejected');

-- The anon role sees and writes nothing
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select count(*) from public.collections), 0::bigint, 'anon sees no collections');
select throws_ok($$ insert into public.collections (project_id, name) values ('c2000000-0000-0000-0000-000000000001', 'anon') $$, '42501', null, 'anon cannot insert');
select throws_ok($$ select public.has_project_access('c2000000-0000-0000-0000-000000000001') $$, '42501', null, 'anon cannot call the access helper');
reset role;

select * from finish();
rollback;
