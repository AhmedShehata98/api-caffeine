-- Rehearsal data for the collaboration upgrade. LOCAL USE ONLY.
-- Valid only on the OLD schema (workspaces, environments.variables), i.e. after
--   supabase db reset --no-seed --version 20261129000000
-- Load with: docker exec -i supabase_db_api_caffeine psql -U postgres -v ON_ERROR_STOP=1 < this file
-- Then: collaboration_counts.sql (stage=before), `supabase migration up`, collaboration_counts.sql (stage=after).
--
-- Edge cases covered: a shared organization (two members), an organization with
-- no 'owner' member, a user with two workspaces, empty organizations, environments
-- with secret rows, a secret that still carries a value, a blank key, a
-- non-object element, a numeric value, a non-array variables column.

insert into auth.users (id, raw_user_meta_data) values
    ('a4000000-0000-0000-0000-000000000001', '{"user_name":"alice","avatar_url":"https://example.test/a.png"}'),
    ('a4000000-0000-0000-0000-000000000002', '{"full_name":"Bob"}'),
    ('a4000000-0000-0000-0000-000000000003', '{}'),
    ('a4000000-0000-0000-0000-000000000004', '{}'),
    ('a4000000-0000-0000-0000-000000000005', '{}');

-- Shared organization: Bob is a plain member of Alice's organization.
insert into public.organization_members (organization_id, user_id, role)
select m.organization_id, 'a4000000-0000-0000-0000-000000000002', 'member'
from public.organization_members m
where m.user_id = 'a4000000-0000-0000-0000-000000000001' and m.role = 'owner';

-- Dave's organization has no owner member.
update public.organization_members set role = 'member'
where user_id = 'a4000000-0000-0000-0000-000000000004';

-- Carol gets a second workspace.
insert into public.workspaces (organization_id, name)
select m.organization_id, 'Second workspace'
from public.organization_members m
where m.user_id = 'a4000000-0000-0000-0000-000000000003' and m.role = 'owner';

-- Collections and requests: Alice 5x40, Bob (own workspace) 3x10, Carol's both workspaces.
insert into public.collections (workspace_id, name, position)
select w.id, 'Collection ' || g, g
from public.workspaces w
join public.organization_members m on m.organization_id = w.organization_id
cross join generate_series(0, 4) g
where m.user_id = 'a4000000-0000-0000-0000-000000000001' and m.role = 'owner';

insert into public.collections (workspace_id, name, position)
select w.id, 'Collection ' || g, g
from public.workspaces w
join public.organization_members m on m.organization_id = w.organization_id
cross join generate_series(0, 2) g
where m.user_id in ('a4000000-0000-0000-0000-000000000002', 'a4000000-0000-0000-0000-000000000003')
  and w.organization_id in (
      select organization_id from public.organization_members
      where user_id in ('a4000000-0000-0000-0000-000000000002', 'a4000000-0000-0000-0000-000000000003') and role = 'owner');

insert into public.requests (collection_id, name, method, url, headers, position)
select c.id, 'Request ' || g, 'GET', 'https://example.test/' || g,
       '[{"key":"Authorization","value":"Bearer legacy-token","enabled":true}]'::jsonb, g
from public.collections c
cross join generate_series(0, 24) g;

insert into public.pipelines (workspace_id, name)
select w.id, 'Pipeline for ' || w.name from public.workspaces w;

insert into public.mcp_servers (workspace_id, name, transport, command)
select w.id, 'Server', 'stdio', 'dart' from public.workspaces w
where w.organization_id in (select organization_id from public.organization_members
                            where user_id = 'a4000000-0000-0000-0000-000000000001');

-- Environments, including the awkward variable shapes.
insert into public.environments (workspace_id, name, variables)
select w.id, 'Local', $j$[
    {"key":"baseUrl","value":"https://api.example.test","secret":false,"enabled":true},
    {"key":"timeoutMs","value":30,"secret":false,"enabled":false},
    {"key":"apiKey","value":"","secret":true,"enabled":true},
    {"key":"legacySecret","value":"should-be-blanked","secret":true,"enabled":true},
    {"key":"","value":"blank key","secret":false,"enabled":true},
    {"key":"   ","value":"whitespace key","secret":false,"enabled":true},
    "not an object",
    {"key":"noFlags","value":"x"}
]$j$::jsonb
from public.workspaces w
join public.organization_members m on m.organization_id = w.organization_id
where m.user_id = 'a4000000-0000-0000-0000-000000000001' and m.role = 'owner';

insert into public.environments (workspace_id, name)
select w.id, 'Empty' from public.workspaces w
join public.organization_members m on m.organization_id = w.organization_id
where m.user_id = 'a4000000-0000-0000-0000-000000000001' and m.role = 'owner';

insert into public.environments (workspace_id, name, variables)
select w.id, 'Object column', '{"unexpected":"shape"}'::jsonb from public.workspaces w
join public.organization_members m on m.organization_id = w.organization_id
where m.user_id = 'a4000000-0000-0000-0000-000000000003' and m.role = 'owner'
limit 1;

insert into public.environments (workspace_id, name, variables)
select w.id, 'Staging', '[{"key":"host","value":"staging.example.test","secret":false,"enabled":true},{"key":"token","value":"","secret":true,"enabled":true}]'::jsonb
from public.workspaces w
join public.organization_members m on m.organization_id = w.organization_id
where m.user_id = 'a4000000-0000-0000-0000-000000000002' and m.role = 'owner';
