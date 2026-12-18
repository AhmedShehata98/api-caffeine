-- Rollback for 20261218030000_collaboration_realtime.sql (run first).
do $$
declare
    t text;
begin
    foreach t in array array[
        'collections', 'requests', 'pipelines', 'mcp_servers', 'environments', 'env_vars'
    ] loop
        if exists (
            select 1 from pg_publication_tables
            where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
        ) then
            execute format('alter publication supabase_realtime drop table public.%I', t);
        end if;
    end loop;
end $$;
