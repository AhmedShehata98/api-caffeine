-- Run with `supabase test db`. All users, memberships and connections roll back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(18);

select ok((select relrowsecurity from pg_class where oid = 'public.stream_connections'::regclass),
    'Streaming connections have RLS enabled');
select ok(exists(select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'stream_connections'),
    'Changes reach other clients');

insert into auth.users (id) values
    ('a3000000-0000-0000-0000-000000000001'),  -- owner of org A
    ('a3000000-0000-0000-0000-000000000002'),  -- editor of P1
    ('a3000000-0000-0000-0000-000000000003'),  -- viewer of P1
    ('a3000000-0000-0000-0000-000000000004');  -- owner of org B
insert into public.organizations (id, name, owner_id, type) values
    ('b3000000-0000-0000-0000-000000000001', 'Stream A', 'a3000000-0000-0000-0000-000000000001', 'company'),
    ('b3000000-0000-0000-0000-000000000002', 'Stream B', 'a3000000-0000-0000-0000-000000000004', 'company');
insert into public.organization_members (organization_id, user_id, role) values
    ('b3000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000001', 'owner'),
    ('b3000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000002', 'member'),
    ('b3000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000003', 'member'),
    ('b3000000-0000-0000-0000-000000000002', 'a3000000-0000-0000-0000-000000000004', 'owner');
insert into public.projects (id, organization_id, name) values
    ('c3000000-0000-0000-0000-000000000001', 'b3000000-0000-0000-0000-000000000001', 'P1'),
    ('c3000000-0000-0000-0000-000000000002', 'b3000000-0000-0000-0000-000000000001', 'P2'),
    ('c3000000-0000-0000-0000-000000000003', 'b3000000-0000-0000-0000-000000000002', 'B1');
insert into public.project_members (project_id, user_id, role) values
    ('c3000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000002', 'editor'),
    ('c3000000-0000-0000-0000-000000000002', 'a3000000-0000-0000-0000-000000000002', 'editor'),
    ('c3000000-0000-0000-0000-000000000001', 'a3000000-0000-0000-0000-000000000003', 'viewer');
insert into public.stream_connections (id, project_id, protocol, name, url) values
    ('d3000000-0000-0000-0000-000000000009', 'c3000000-0000-0000-0000-000000000003', 'sse', 'B stream', 'https://b.test/events');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select lives_ok($$insert into public.stream_connections (id, project_id, protocol, name, url)
    values ('d3000000-0000-0000-0000-000000000001', 'c3000000-0000-0000-0000-000000000001', 'sse', 'Feed', '{{baseUrl}}/events?since=a@b')$$,
    'An editor can save a connection, with an @ in the query');
select is((select count(*) from public.stream_connections), 1::bigint, 'The other organization is not visible');
select throws_ok($$insert into public.stream_connections (project_id, protocol, name)
    values ('c3000000-0000-0000-0000-000000000003', 'sse', 'x')$$, '42501', null, 'No insert into another organization');
select throws_ok($$insert into public.stream_connections (project_id, protocol, name, url)
    values ('c3000000-0000-0000-0000-000000000001', 'sse', 'x', 'https://me:pw@host/events')$$,
    '23514', null, 'No login in the address');
select throws_ok($$insert into public.stream_connections (project_id, protocol, name, url)
    values ('c3000000-0000-0000-0000-000000000001', 'sse', 'x', 'me:pw@host/events')$$,
    '23514', null, 'No login in an address without a scheme either');
select throws_ok($$update public.stream_connections set project_id = 'c3000000-0000-0000-0000-000000000002'
    where id = 'd3000000-0000-0000-0000-000000000001'$$, null, null, 'A connection cannot move to another project');
select lives_ok($$update public.stream_connections set name = 'Feed 2', secret_keys = '["auth.token"]'
    where id = 'd3000000-0000-0000-0000-000000000001'$$, 'An editor can change a connection');
select is((select version from public.stream_connections where id = 'd3000000-0000-0000-0000-000000000001'),
    2, 'Every update raises the version');

select lives_ok($$insert into public.stream_connections (project_id, protocol, name, url)
    values ('c3000000-0000-0000-0000-000000000002', 'llm', 'Model', 'https://api.example.test/v1')$$,
    'A chat with a model is a connection too');
select throws_ok($$insert into public.stream_connections (project_id, protocol, name)
    values ('c3000000-0000-0000-0000-000000000001', 'grpc', 'x')$$, '23514', null, 'An unknown protocol is refused');

select set_config('request.jwt.claims', '{"sub":"a3000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
select is((select count(*) from public.stream_connections), 1::bigint, 'A viewer can read');
select throws_ok($$insert into public.stream_connections (project_id, protocol, name)
    values ('c3000000-0000-0000-0000-000000000001', 'sse', 'x')$$, '42501', null, 'A viewer cannot insert');
update public.stream_connections set name = 'viewer edit' where id = 'd3000000-0000-0000-0000-000000000001';
delete from public.stream_connections where id = 'd3000000-0000-0000-0000-000000000001';
reset role;
select is((select name from public.stream_connections where id = 'd3000000-0000-0000-0000-000000000001'),
    'Feed 2', 'A viewer could not update or delete');

select is((select count(*) from public.audit_logs where entity_type = 'stream_connection'
    and project_id = 'c3000000-0000-0000-0000-000000000001'), 2::bigint, 'Create and update are audited');
select is((select metadata from public.audit_logs where entity_type = 'stream_connection'
    and action = 'stream_connection.updated'), '{"fields": ["name", "secret_keys"]}'::jsonb,
    'The audit log holds field names, never values');

delete from public.projects where id = 'c3000000-0000-0000-0000-000000000001';
select is((select count(*) from public.stream_connections where project_id = 'c3000000-0000-0000-0000-000000000001'),
    0::bigint, 'Deleting the project removes its connections');

select * from finish();
rollback;
