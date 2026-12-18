-- Run with `supabase test db`; fixtures are rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(20);

select has_table('public', 'pipelines', 'Pipeline table exists');
select ok((select relrowsecurity from pg_class where oid = 'public.pipelines'::regclass), 'Pipeline RLS is enabled');
select ok(not (select rolbypassrls from pg_roles where rolname = 'authenticated'), 'Application role cannot bypass RLS');

insert into auth.users (id) values
    ('a1000000-0000-0000-0000-000000000001'),
    ('a1000000-0000-0000-0000-000000000002'),
    ('a1000000-0000-0000-0000-000000000003');
insert into public.organizations (id, name, owner_id) values
    ('b1000000-0000-0000-0000-000000000001', 'Pipeline RLS A', 'a1000000-0000-0000-0000-000000000001'),
    ('b1000000-0000-0000-0000-000000000002', 'Pipeline RLS B', 'a1000000-0000-0000-0000-000000000003');
insert into public.organization_members (organization_id, user_id, role) values
    ('b1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'owner'),
    ('b1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002', 'member'),
    ('b1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000003', 'owner');
insert into public.projects (id, organization_id, name) values
    ('c1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'A1'),
    ('c1000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000001', 'A2'),
    ('c1000000-0000-0000-0000-000000000003', 'b1000000-0000-0000-0000-000000000002', 'B1');
-- Plain members need an explicit project role; org membership alone grants nothing.
insert into public.project_members (project_id, user_id, role) values
    ('c1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002', 'editor'),
    ('c1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000002', 'editor');
insert into public.pipelines (id, project_id, name) values
    ('d1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'A1 pipeline'),
    ('d1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000002', 'A2 pipeline'),
    ('d1000000-0000-0000-0000-000000000003', 'c1000000-0000-0000-0000-000000000003', 'B1 pipeline');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((select count(*) from public.pipelines), 2::bigint, 'Owner sees pipelines in member workspaces');
select is((select count(*) from public.pipelines where id = 'd1000000-0000-0000-0000-000000000003'), 0::bigint, 'Other organization is hidden');
select lives_ok($$insert into public.pipelines (id, project_id, name) values ('d1000000-0000-0000-0000-000000000004', 'c1000000-0000-0000-0000-000000000001', 'new')$$, 'Owner can create a pipeline');
select lives_ok($$update public.pipelines set name = 'updated' where id = 'd1000000-0000-0000-0000-000000000004'$$, 'Owner can update a pipeline');
select is((select name from public.pipelines where id = 'd1000000-0000-0000-0000-000000000004'), 'updated', 'Owner update persisted');
select lives_ok($$delete from public.pipelines where id = 'd1000000-0000-0000-0000-000000000004'$$, 'Owner can delete a pipeline');
select throws_ok($$insert into public.pipelines (project_id, name) values ('c1000000-0000-0000-0000-000000000003', 'forbidden')$$, '42501', null, 'Cross-organization insert is denied');
select throws_ok($$update public.pipelines set project_id = 'c1000000-0000-0000-0000-000000000003' where id = 'd1000000-0000-0000-0000-000000000001'$$, '42501', null, 'Cross-organization transfer is denied');
update public.pipelines set name = 'stolen' where id = 'd1000000-0000-0000-0000-000000000003';
delete from public.pipelines where id = 'd1000000-0000-0000-0000-000000000003';
reset role;
select is((select name from public.pipelines where id = 'd1000000-0000-0000-0000-000000000003'), 'B1 pipeline', 'Invisible update changes nothing');
select is((select count(*) from public.pipelines where id = 'd1000000-0000-0000-0000-000000000003'), 1::bigint, 'Invisible delete changes nothing');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is((select count(*) from public.pipelines), 2::bigint, 'Shared member can read organization pipelines');
select lives_ok($$update public.pipelines set name = 'member edited' where id = 'd1000000-0000-0000-0000-000000000002'$$, 'Shared member can edit a pipeline');
reset role;
delete from public.organization_members where organization_id = 'b1000000-0000-0000-0000-000000000001' and user_id = 'a1000000-0000-0000-0000-000000000002';
set local role authenticated;
select is((select count(*) from public.pipelines), 0::bigint, 'Membership revocation immediately hides pipelines');
select throws_ok($$insert into public.pipelines (project_id, name) values ('c1000000-0000-0000-0000-000000000001', 'revoked')$$, '42501', null, 'Revoked member cannot insert');
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select count(*) from public.pipelines), 0::bigint, 'Anonymous role sees no pipelines');
select throws_ok($$insert into public.pipelines (project_id, name) values ('c1000000-0000-0000-0000-000000000001', 'anonymous')$$, '42501', null, 'Anonymous role cannot insert');
reset role;
delete from public.projects where id = 'c1000000-0000-0000-0000-000000000002';
select is((select count(*) from public.pipelines where project_id = 'c1000000-0000-0000-0000-000000000002'), 0::bigint, 'Deleting a workspace cascades its pipelines');

select * from finish();
rollback;
