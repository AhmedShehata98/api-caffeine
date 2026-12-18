-- Team collaboration, phase 5: realtime.
--
-- postgres_changes on the project content tables. Supabase Realtime applies
-- Row Level Security to INSERT and UPDATE events, so a user only receives rows
-- they can read (has_project_access(project_id, 'viewer')).
--
-- Known limitation: DELETE events are NOT filtered by RLS and carry only the
-- primary key (the default replica identity is deliberately kept: FULL would put
-- the deleted row, including request headers, into the event). Clients ignore
-- ids they do not hold. environments is included (the spec lists only env_vars)
-- so creating, renaming and deleting an environment also reaches teammates.
--
-- Membership tables are not published: role changes and removal are detected by
-- the client through public.project_role() (on project open, on window focus and
-- when a write is rejected).

do $$
declare
    t text;
begin
    foreach t in array array[
        'collections', 'requests', 'pipelines', 'mcp_servers', 'environments', 'env_vars'
    ] loop
        if not exists (
            select 1 from pg_publication_tables
            where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
        ) then
            execute format('alter publication supabase_realtime add table public.%I', t);
        end if;
    end loop;
end $$;
