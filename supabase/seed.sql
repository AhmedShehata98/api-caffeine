-- Dev seed data. Runs after migrations on `supabase db reset`.
-- A personal organization and project are created per user by the
-- on_auth_user_created trigger. This seeds two email/password dev users:
--   dev@api-caffeine.local  / password123  owns the company "Dev Team"
--   dev2@api-caffeine.local / password123  is a plain member of "Dev Team" with a
--                                          viewer role on its "Platform" project
-- Email/password exists only for local development; the app signs in with GitHub.

insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token
) values
(
    '00000000-0000-0000-0000-000000000000',
    '11111111-1111-1111-1111-111111111111',
    'authenticated', 'authenticated', 'dev@api-caffeine.local',
    extensions.crypt('password123', extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Dev One"}', now(), now(),
    '', '', '', ''
),
(
    '00000000-0000-0000-0000-000000000000',
    '22222222-2222-2222-2222-222222222222',
    'authenticated', 'authenticated', 'dev2@api-caffeine.local',
    extensions.crypt('password123', extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Dev Two"}', now(), now(),
    '', '', '', ''
);

insert into auth.identities (
    id, user_id, provider_id, identity_data, provider, created_at, updated_at, last_sign_in_at
) values
(
    gen_random_uuid(),
    '11111111-1111-1111-1111-111111111111',
    '11111111-1111-1111-1111-111111111111',
    '{"sub":"11111111-1111-1111-1111-111111111111","email":"dev@api-caffeine.local"}',
    'email', now(), now(), now()
),
(
    gen_random_uuid(),
    '22222222-2222-2222-2222-222222222222',
    '22222222-2222-2222-2222-222222222222',
    '{"sub":"22222222-2222-2222-2222-222222222222","email":"dev2@api-caffeine.local"}',
    'email', now(), now(), now()
);

-- Dev One's personal project: a sample collection, request and environment.
with proj as (
    select p.id
    from public.projects p
    join public.organizations o on o.id = p.organization_id and o.type = 'personal'
    where o.owner_id = '11111111-1111-1111-1111-111111111111'
    limit 1
), col as (
    insert into public.collections (project_id, name, position)
    select id, 'Sample API', 0 from proj
    returning id
), env as (
    insert into public.environments (project_id, name)
    select id, 'Local' from proj
    returning id
), vars as (
    insert into public.env_vars (environment_id, key, value, secret, enabled, position)
    select id, 'baseUrl', 'https://httpbin.org', false, true, 0 from env
)
insert into public.requests (collection_id, name, method, url, position)
select id, 'Get anything', 'GET', '{{baseUrl}}/anything', 0 from col;

-- A company with a team, a project and a read-only member.
insert into public.organizations (id, name, type, owner_id)
values ('33333333-3333-3333-3333-333333333333', 'Dev Team', 'company', '11111111-1111-1111-1111-111111111111');

insert into public.organization_members (organization_id, user_id, role) values
    ('33333333-3333-3333-3333-333333333333', '11111111-1111-1111-1111-111111111111', 'owner'),
    ('33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222', 'member');

insert into public.teams (id, organization_id, name)
values ('44444444-4444-4444-4444-444444444444', '33333333-3333-3333-3333-333333333333', 'Backend');

insert into public.team_members (team_id, user_id, role) values
    ('44444444-4444-4444-4444-444444444444', '11111111-1111-1111-1111-111111111111', 'lead'),
    ('44444444-4444-4444-4444-444444444444', '22222222-2222-2222-2222-222222222222', 'member');

insert into public.projects (id, organization_id, name)
values ('55555555-5555-5555-5555-555555555555', '33333333-3333-3333-3333-333333333333', 'Platform');

insert into public.project_members (project_id, user_id, role)
values ('55555555-5555-5555-5555-555555555555', '22222222-2222-2222-2222-222222222222', 'viewer');

insert into public.collections (id, project_id, name, position)
values ('66666666-6666-6666-6666-666666666666', '55555555-5555-5555-5555-555555555555', 'Platform API', 0);

insert into public.requests (collection_id, name, method, url, position)
values ('66666666-6666-6666-6666-666666666666', 'Health', 'GET', 'https://httpbin.org/get', 0);
