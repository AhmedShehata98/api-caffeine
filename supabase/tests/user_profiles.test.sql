-- Run with `supabase test db`; fixtures are rolled back.
-- Profiles follow the auth user and cannot be edited directly; avatar files
-- can only be written in the owner's folder.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(17);

insert into auth.users (id, email, raw_user_meta_data) values
    ('a5000000-0000-0000-0000-000000000001', 'ada@profiles.test', '{"full_name":"Ada Lovelace"}'),
    ('a5000000-0000-0000-0000-000000000002', 'git@profiles.test', '{"user_name":"octo","avatar_url":"https://example.test/o.png"}'),
    ('a5000000-0000-0000-0000-000000000003', null, '{}'),
    ('a5000000-0000-0000-0000-000000000004', 'long@profiles.test', jsonb_build_object('full_name', repeat('x', 300)));

select has_column('public', 'users', 'full_name', 'users has full_name');
select hasnt_column('public', 'users', 'name', 'users.name is gone');
select is((select full_name from public.users where id = 'a5000000-0000-0000-0000-000000000001')::text, 'Ada Lovelace', 'Sign-up copies the full name');
select is((select email from public.users where id = 'a5000000-0000-0000-0000-000000000001')::text, 'ada@profiles.test', 'Sign-up copies the email');
select is((select avatar_url from public.users where id = 'a5000000-0000-0000-0000-000000000001'), null, 'The avatar is optional');
select is((select full_name from public.users where id = 'a5000000-0000-0000-0000-000000000002')::text, 'octo', 'GitHub without a full name uses the user name');
select is((select avatar_url from public.users where id = 'a5000000-0000-0000-0000-000000000002'), 'https://example.test/o.png', 'GitHub avatar is copied');
select is((select length(full_name) from public.users where id = 'a5000000-0000-0000-0000-000000000004'), 255, 'A too long name is cut instead of failing the sign-up');

update auth.users set raw_user_meta_data = raw_user_meta_data || '{"avatar_url":"https://example.test/a.png"}'
where id = 'a5000000-0000-0000-0000-000000000001';
select is((select avatar_url from public.users where id = 'a5000000-0000-0000-0000-000000000001'), 'https://example.test/a.png', 'An uploaded avatar reaches the profile');

update auth.users set email = 'kept@profiles.test', raw_user_meta_data = '{"full_name":"Kept Guest"}'
where id = 'a5000000-0000-0000-0000-000000000003';
select is((select full_name || ' ' || email from public.users where id = 'a5000000-0000-0000-0000-000000000003'), 'Kept Guest kept@profiles.test', 'An upgraded guest gets a name and email');

select is((select public::text || file_size_limit || array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'avatars'), 'true2097152image/png,image/jpeg,image/webp', 'The avatars bucket is public, 2 MB, pictures only');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a5000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok($$ update public.users set email = 'boss@profiles.test' where id = 'a5000000-0000-0000-0000-000000000001' $$, '42501', null, 'A user cannot write their own profile email');
select throws_ok($$ update public.users set full_name = 'Someone Else' where id = 'a5000000-0000-0000-0000-000000000001' $$, '42501', null, 'A user cannot write their own profile name');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('avatars', 'a5000000-0000-0000-0000-000000000001/1.png') $$, 'A user can store a picture in their folder');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('avatars', 'a5000000-0000-0000-0000-000000000002/1.png') $$, '42501', null, 'A user cannot store a picture in another folder');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('avatars', '1.png') $$, '42501', null, 'A user cannot store a picture outside a folder');
set local role anon;
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('avatars', 'a5000000-0000-0000-0000-000000000001/2.png') $$, '42501', null, 'Signed-out clients cannot store pictures');

select * from finish();
rollback;
