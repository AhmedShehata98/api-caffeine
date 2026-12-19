-- User profiles: full_name, trigger-only writes and optional avatar pictures.
-- See docs/DATA_MODEL.md (users).

-- ---------------------------------------------------------------------------
-- 1. users.name -> users.full_name
-- ---------------------------------------------------------------------------

alter table public.users rename column name to full_name;

-- ---------------------------------------------------------------------------
-- 2. Auth triggers write the renamed column
--    The metadata is user-controlled, so the name is cut to the column size
--    instead of failing the sign-up.
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
    org_id uuid;
    project_id uuid;
begin
    insert into public.users (id, email, full_name, avatar_url)
    values (
        new.id,
        nullif(new.email, ''),
        left(coalesce(
            nullif(new.raw_user_meta_data ->> 'full_name', ''),
            nullif(new.raw_user_meta_data ->> 'name', ''),
            nullif(new.raw_user_meta_data ->> 'user_name', '')
        ), 255),
        nullif(new.raw_user_meta_data ->> 'avatar_url', '')
    );

    insert into public.organizations (name, type, owner_id)
    values ('Personal', 'personal', new.id)
    returning id into org_id;

    insert into public.organization_members (organization_id, user_id, role)
    values (org_id, new.id, 'owner');

    insert into public.projects (organization_id, name)
    values (org_id, 'My Workspace')
    returning id into project_id;

    insert into public.project_members (project_id, user_id, role)
    values (project_id, new.id, 'editor');

    return new;
end;
$$;

create or replace function public.handle_user_updated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    update public.users u
    set email = nullif(new.email, ''),
        full_name = left(coalesce(
            nullif(new.raw_user_meta_data ->> 'full_name', ''),
            nullif(new.raw_user_meta_data ->> 'name', ''),
            nullif(new.raw_user_meta_data ->> 'user_name', ''),
            u.full_name
        ), 255),
        avatar_url = coalesce(nullif(new.raw_user_meta_data ->> 'avatar_url', ''), u.avatar_url)
    where u.id = new.id;

    return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Profiles are written by the triggers only. Before, a user could put any
--    email in their own row, and coworkers would see it.
-- ---------------------------------------------------------------------------

drop policy if exists users_update_own on public.users;
revoke insert, update, delete on public.users from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Avatar pictures: public to read, written only in the owner's folder
--    (`<user id>/<file>`).
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy avatars_select_own on storage.objects
    for select to authenticated
    using (
        bucket_id = 'avatars'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    );

create policy avatars_insert_own on storage.objects
    for insert to authenticated
    with check (
        bucket_id = 'avatars'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    );

create policy avatars_delete_own on storage.objects
    for delete to authenticated
    using (
        bucket_id = 'avatars'
        and (storage.foldername(name))[1] = (select auth.uid())::text
    );
