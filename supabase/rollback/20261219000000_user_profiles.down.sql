-- Rollback of 20261219000000: users.name, client profile updates, no avatar policies.
-- The avatars bucket and its files are kept: users.avatar_url may point at them.

drop policy if exists avatars_select_own on storage.objects;
drop policy if exists avatars_insert_own on storage.objects;
drop policy if exists avatars_delete_own on storage.objects;

grant insert, update, delete on public.users to anon, authenticated;
create policy users_update_own on public.users
    for update to authenticated
    using (id = (select auth.uid()))
    with check (id = (select auth.uid()));

alter table public.users rename column full_name to name;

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
    insert into public.users (id, email, name, avatar_url)
    values (
        new.id,
        nullif(new.email, ''),
        coalesce(
            nullif(new.raw_user_meta_data ->> 'full_name', ''),
            nullif(new.raw_user_meta_data ->> 'name', ''),
            nullif(new.raw_user_meta_data ->> 'user_name', '')
        ),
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
        name = coalesce(
            nullif(new.raw_user_meta_data ->> 'full_name', ''),
            nullif(new.raw_user_meta_data ->> 'name', ''),
            nullif(new.raw_user_meta_data ->> 'user_name', ''),
            u.name
        ),
        avatar_url = coalesce(nullif(new.raw_user_meta_data ->> 'avatar_url', ''), u.avatar_url)
    where u.id = new.id;

    return new;
end;
$$;
