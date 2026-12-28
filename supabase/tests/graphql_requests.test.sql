-- Run with `supabase test db`; fixtures are rolled back.
-- A GraphQL request cannot be turned into another body type, so an app without
-- GraphQL support cannot erase its query.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(8);

insert into auth.users (id) values ('a7000000-0000-0000-0000-000000000001');
insert into public.organizations (id, name, owner_id) values
    ('b7000000-0000-0000-0000-000000000001', 'GraphQL', 'a7000000-0000-0000-0000-000000000001');
insert into public.organization_members (organization_id, user_id, role) values
    ('b7000000-0000-0000-0000-000000000001', 'a7000000-0000-0000-0000-000000000001', 'owner');
insert into public.projects (id, organization_id, name) values
    ('c7000000-0000-0000-0000-000000000001', 'b7000000-0000-0000-0000-000000000001', 'P');
insert into public.collections (id, project_id, name) values
    ('d7000000-0000-0000-0000-000000000001', 'c7000000-0000-0000-0000-000000000001', 'C');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a7000000-0000-0000-0000-000000000001","role":"authenticated"}', true);

select lives_ok($$insert into public.requests (id, collection_id, name, method, body_type, body) values
    ('e7000000-0000-0000-0000-000000000001', 'd7000000-0000-0000-0000-000000000001', 'Pet', 'POST', 'graphql', '{"query":"{ pet }"}'),
    ('e7000000-0000-0000-0000-000000000002', 'd7000000-0000-0000-0000-000000000001', 'List', 'GET', 'none', null)$$,
    'A GraphQL request can be saved');
select throws_ok($$update public.requests set body_type = 'none', body = null where id = 'e7000000-0000-0000-0000-000000000001'$$,
    'P0001', 'This is a GraphQL request. Update API Caffeine to edit it.', 'An older app cannot empty it');
select is((select body from public.requests where id = 'e7000000-0000-0000-0000-000000000001'), '{"query":"{ pet }"}', 'The query is still there');
select lives_ok($$update public.requests set body_type = 'graphql', body = '{"query":"{ pets }"}' where id = 'e7000000-0000-0000-0000-000000000001'$$,
    'A GraphQL request can be edited');
select lives_ok($$update public.requests set name = 'Renamed' where id = 'e7000000-0000-0000-0000-000000000001'$$, 'It can be renamed');
select lives_ok($$update public.requests set body_type = 'json', body = '{}' where id = 'e7000000-0000-0000-0000-000000000002'$$,
    'Other requests change their body type as before');
select lives_ok($$select public.duplicate_collection('d7000000-0000-0000-0000-000000000001', 'Copy')$$, 'Its collection can be duplicated');
select is((select count(*) from public.requests where body_type = 'graphql' and project_id = 'c7000000-0000-0000-0000-000000000001'), 2::bigint,
    'The copy keeps the query');

select * from finish();
rollback;
