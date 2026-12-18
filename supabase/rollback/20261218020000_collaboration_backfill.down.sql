-- Rollback for 20261218020000_collaboration_backfill.sql.
-- Run BEFORE the rpcs and schema rollbacks (this file needs the phase 2 tables).
--
-- * env_vars -> environments.variables: the JSON array is rebuilt from env_vars
--   (the authoritative copy once the app has been using it), then env_vars is
--   emptied. Blank-key or non-object elements of the original JSON were never
--   migrated and are not restored.
-- * owner_id goes back to nullable.
-- * Left in place on purpose (harmless, and the schema rollback removes them):
--   organizations.owner_id/type values, project_members rows, users.name/avatar_url.

do $$
begin
    if exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'environments'
          and column_name = 'variables_legacy'
    ) then
        alter table public.environments rename column variables_legacy to variables;
        comment on column public.environments.variables is null;
    end if;

    update public.environments e
    set variables = coalesce((
        select jsonb_agg(
                   jsonb_build_object('key', v.key, 'value', v.value, 'secret', v.secret, 'enabled', v.enabled)
                   order by v.position, v.created_at)
        from public.env_vars v
        where v.environment_id = e.id
    ), '[]'::jsonb)
    where exists (select 1 from public.env_vars v where v.environment_id = e.id);

    delete from public.env_vars;
end $$;

alter table public.organizations alter column owner_id drop not null;
