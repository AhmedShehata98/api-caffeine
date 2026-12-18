-- Before/after row counts for the collaboration rollout.
--
-- Works on the OLD schema (workspaces, environments.variables) and the NEW one
-- (projects, env_vars), so the same file brackets the whole upgrade:
--
--   psql "$DB_URL" -v stage=before -f supabase/verification/collaboration_counts.sql   -- before `supabase db push`
--   supabase db push
--   psql "$DB_URL" -v stage=after  -f supabase/verification/collaboration_counts.sql   -- compares and FAILS on any mismatch
--
-- Never run it against production without reading it first: it only reads
-- application tables and writes to its own verification.collab_counts table.
--
-- Compared metrics must be equal: organizations, organization_members, projects,
-- collections, requests, pipelines, mcp_servers, environments, env_variable_rows.
-- env_variable_rows counts variables with a non-blank key (the only ones that
-- can become rows); blanks are reported as env_elements_skipped (informational).
-- Checked on the after stage: secret_values_on_server = 0, owners_missing = 0,
-- members_without_project_role = 0.

\set ON_ERROR_STOP on

create schema if not exists verification;
create table if not exists verification.collab_counts (
    stage text not null,
    metric text not null,
    n bigint not null,
    taken_at timestamptz not null default now(),
    primary key (stage, metric)
);
-- Not exposed through the API, and deny-all for good measure.
alter table verification.collab_counts enable row level security;

create or replace function verification.collect_counts(p_stage text)
returns void
language plpgsql
as $$
declare
    proj regclass := coalesce(to_regclass('public.projects'), to_regclass('public.workspaces'));
    t text;
    n bigint;
    total bigint;
    usable bigint;
    elements text := $q$
        select count(*) filter (where jsonb_typeof(el) = 'object') as objects,
               count(*) filter (where jsonb_typeof(el) = 'object'
                                 and btrim(coalesce(el ->> 'key', '')) <> '') as usable
        from public.environments e,
             lateral jsonb_array_elements(
                 case when jsonb_typeof(coalesce(to_jsonb(e) -> 'variables', to_jsonb(e) -> 'variables_legacy')) = 'array'
                      then coalesce(to_jsonb(e) -> 'variables', to_jsonb(e) -> 'variables_legacy')
                      else '[]'::jsonb end) el
    $q$;
begin
    if p_stage not in ('before', 'after') then
        raise exception 'stage must be before or after';
    end if;
    delete from verification.collab_counts where stage = p_stage;

    foreach t in array array['organizations', 'organization_members', 'collections', 'requests',
                             'pipelines', 'mcp_servers', 'environments', 'users'] loop
        execute format('select count(*) from public.%I', t) into n;
        insert into verification.collab_counts (stage, metric, n) values (p_stage, t, n);
    end loop;

    execute format('select count(*) from %s', proj) into n;
    insert into verification.collab_counts (stage, metric, n) values (p_stage, 'projects', n);

    execute elements into total, usable;
    insert into verification.collab_counts (stage, metric, n) values
        (p_stage, 'env_elements_skipped', total - usable);

    if to_regclass('public.env_vars') is not null and p_stage = 'after' then
        execute 'select count(*) from public.env_vars' into n;
    else
        n := usable;
    end if;
    insert into verification.collab_counts (stage, metric, n) values (p_stage, 'env_variable_rows', n);

    if p_stage = 'before' then
        -- Roles the new CHECK constraint would reject (must be 0 before upgrading).
        execute $q$select count(*) from public.organization_members where role not in ('owner', 'admin', 'member')$q$ into n;
        insert into verification.collab_counts (stage, metric, n) values (p_stage, 'org_members_unexpected_role', n);
        execute $q$select count(*) from public.organizations o where not exists
                   (select 1 from public.organization_members m where m.organization_id = o.id)$q$ into n;
        insert into verification.collab_counts (stage, metric, n) values (p_stage, 'organizations_without_members', n);
    else
        execute 'select count(*) from public.env_vars where secret and value <> ''''' into n;
        insert into verification.collab_counts (stage, metric, n) values (p_stage, 'secret_values_on_server', n);
        execute $q$select count(*) from public.organizations o where not exists (
                       select 1 from public.organization_members m
                       where m.organization_id = o.id and m.user_id = o.owner_id and m.role = 'owner')$q$ into n;
        insert into verification.collab_counts (stage, metric, n) values (p_stage, 'owners_missing', n);
        execute $q$select count(*) from public.projects p
                   join public.organization_members m on m.organization_id = p.organization_id
                   where not exists (select 1 from public.project_members pm
                                     where pm.project_id = p.id and pm.user_id = m.user_id)$q$ into n;
        insert into verification.collab_counts (stage, metric, n) values (p_stage, 'members_without_project_role', n);
    end if;
end;
$$;

select verification.collect_counts(:'stage');

-- Side by side. status is MISMATCH only for compared metrics that differ and for
-- after-only invariants that are not zero.
create or replace function verification.report_counts()
returns table (metric text, before_n bigint, after_n bigint, status text)
language sql
stable
as $$
    select coalesce(b.metric, a.metric), b.n, a.n,
           case
               when coalesce(b.metric, a.metric) in
                    ('secret_values_on_server', 'owners_missing', 'members_without_project_role')
                    then case when coalesce(a.n, 0) = 0 then 'ok' else 'MISMATCH' end
               when coalesce(b.metric, a.metric) in
                    ('env_elements_skipped', 'org_members_unexpected_role', 'organizations_without_members')
                    then case when coalesce(b.n, 0) = 0 or coalesce(b.metric, a.metric) = 'env_elements_skipped'
                              then 'info' else 'CHECK BEFORE UPGRADING' end
               when b.n is null or a.n is null then 'incomplete'
               when b.n = a.n then 'ok'
               else 'MISMATCH'
           end
    from (select * from verification.collab_counts where stage = 'before') b
    full join (select * from verification.collab_counts where stage = 'after') a using (metric)
    order by 1;
$$;

select * from verification.report_counts();

do $$
begin
    if exists (select 1 from verification.report_counts() where status = 'MISMATCH') then
        raise exception 'Collaboration migration verification FAILED: see the table above.';
    end if;
end $$;
