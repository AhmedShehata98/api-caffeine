-- Team collaboration, phase 4: backfill existing data into the new model.
--
-- Nothing is moved or deleted: workspaces already became projects in phase 2,
-- so collections, requests, pipelines, mcp_servers and environments keep their
-- ids and stay in the same project. What this migration does:
--
--   1. organizations: set owner_id (and type for shared orgs), then NOT NULL.
--   2. project_members: give every existing organization member an editor role
--      on every project of their organization (the owner as the spec requires;
--      other members keep the full access they had in the old model).
--   3. env_vars: one row per variable from environments.variables. The old
--      column is renamed to variables_legacy (kept untouched as the safety net;
--      drop it in a later migration once production is verified).
--   4. users: fill name / avatar_url from the sign-in provider metadata.
--
-- The migration counts rows before and after and ABORTS (rolling everything
-- back) if anything does not match. A standalone before/after check for any
-- database lives in supabase/verification/collaboration_counts.sql.
-- Rollback: supabase/rollback/20261218020000_collaboration_backfill.down.sql.
-- Idempotent: running it twice changes nothing the second time.

do $$
declare
    orphans text;
    before_counts jsonb;
    after_counts jsonb;
    expected_env_rows bigint;
    expected_access bigint;
    secret_values bigint;
    legacy_present boolean;
begin
    ----------------------------------------------------------------------
    -- Pre-checks. Fail loudly instead of guessing.
    ----------------------------------------------------------------------
    select string_agg(o.id::text, ', ') into orphans
    from public.organizations o
    where not exists (
        select 1 from public.organization_members m where m.organization_id = o.id
    );
    if orphans is not null then
        raise exception 'Organizations without any member cannot be migrated: %', orphans
            using hint = 'Delete these organizations or add a member, then rerun.';
    end if;

    select exists (
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'environments' and column_name = 'variables'
    ) into legacy_present;

    before_counts := jsonb_build_object(
        'organizations', (select count(*) from public.organizations),
        'organization_members', (select count(*) from public.organization_members),
        'projects', (select count(*) from public.projects),
        'collections', (select count(*) from public.collections),
        'requests', (select count(*) from public.requests),
        'pipelines', (select count(*) from public.pipelines),
        'mcp_servers', (select count(*) from public.mcp_servers),
        'environments', (select count(*) from public.environments)
    );

    ----------------------------------------------------------------------
    -- 1. Organization owner and type
    ----------------------------------------------------------------------
    -- An organization without an owner member (should not exist) gets its
    -- earliest member promoted, so every organization ends with one owner.
    update public.organization_members m
    set role = 'owner'
    from (
        select distinct on (m2.organization_id) m2.organization_id, m2.user_id
        from public.organization_members m2
        where not exists (
            select 1 from public.organization_members o
            where o.organization_id = m2.organization_id and o.role = 'owner'
        )
        order by m2.organization_id, m2.created_at, m2.user_id
    ) pick
    where m.organization_id = pick.organization_id and m.user_id = pick.user_id;

    update public.organizations o
    set owner_id = m.user_id
    from public.organization_members m
    where m.organization_id = o.id and m.role = 'owner' and o.owner_id is distinct from m.user_id;

    -- More than one member means the organization was shared in the old model.
    update public.organizations o
    set type = 'company'
    where o.type = 'personal'
      and (select count(*) from public.organization_members m where m.organization_id = o.id) > 1;

    alter table public.organizations alter column owner_id set not null;

    ----------------------------------------------------------------------
    -- 2. Project access
    ----------------------------------------------------------------------
    insert into public.project_members (project_id, user_id, role)
    select p.id, m.user_id, 'editor'
    from public.projects p
    join public.organization_members m on m.organization_id = p.organization_id
    on conflict (project_id, user_id) do nothing;

    ----------------------------------------------------------------------
    -- 3. env_vars from environments.variables
    ----------------------------------------------------------------------
    if legacy_present then
        -- Elements that are not objects, or have a blank key, cannot become rows.
        select count(*) into expected_env_rows
        from public.environments e,
             lateral jsonb_array_elements(
                 case when jsonb_typeof(e.variables) = 'array' then e.variables else '[]'::jsonb end
             ) as el(v)
        where jsonb_typeof(el.v) = 'object'
          and btrim(coalesce(el.v ->> 'key', '')) <> ''
          and not exists (select 1 from public.env_vars x where x.environment_id = e.id);

        -- Secret rows never carry a value on the server (the real value lives in
        -- the device's secure storage); a legacy secret with a value is blanked.
        insert into public.env_vars (environment_id, key, value, secret, enabled, position)
        select e.id,
               el.v ->> 'key',
               case when s.secret then '' else coalesce(el.v ->> 'value', '') end,
               s.secret,
               case when jsonb_typeof(el.v -> 'enabled') = 'boolean' then (el.v ->> 'enabled')::boolean else true end,
               (el.ord - 1)::integer
        from public.environments e,
             lateral jsonb_array_elements(
                 case when jsonb_typeof(e.variables) = 'array' then e.variables else '[]'::jsonb end
             ) with ordinality as el(v, ord),
             lateral (
                 select case when jsonb_typeof(el.v -> 'secret') = 'boolean'
                             then (el.v ->> 'secret')::boolean else false end as secret
             ) s
        where jsonb_typeof(el.v) = 'object'
          and btrim(coalesce(el.v ->> 'key', '')) <> ''
          and not exists (select 1 from public.env_vars x where x.environment_id = e.id);

        alter table public.environments rename column variables to variables_legacy;
        comment on column public.environments.variables_legacy is
            'Deprecated: replaced by public.env_vars. Kept as a safety net; drop after the collaboration rollout is verified.';
    end if;

    ----------------------------------------------------------------------
    -- 4. Profiles
    ----------------------------------------------------------------------
    update public.users u
    set name = coalesce(
            u.name,
            nullif(a.raw_user_meta_data ->> 'full_name', ''),
            nullif(a.raw_user_meta_data ->> 'name', ''),
            nullif(a.raw_user_meta_data ->> 'user_name', '')
        ),
        avatar_url = coalesce(u.avatar_url, nullif(a.raw_user_meta_data ->> 'avatar_url', ''))
    from auth.users a
    where a.id = u.id
      and (u.name is null or u.avatar_url is null);

    ----------------------------------------------------------------------
    -- Verification: nothing lost, every rule satisfied. Any failure aborts.
    ----------------------------------------------------------------------
    after_counts := jsonb_build_object(
        'organizations', (select count(*) from public.organizations),
        'organization_members', (select count(*) from public.organization_members),
        'projects', (select count(*) from public.projects),
        'collections', (select count(*) from public.collections),
        'requests', (select count(*) from public.requests),
        'pipelines', (select count(*) from public.pipelines),
        'mcp_servers', (select count(*) from public.mcp_servers),
        'environments', (select count(*) from public.environments)
    );
    if before_counts is distinct from after_counts then
        raise exception 'Row counts changed during the backfill. before=% after=%', before_counts, after_counts;
    end if;

    if exists (
        select 1 from public.organizations o
        where o.owner_id is null
           or not exists (
               select 1 from public.organization_members m
               where m.organization_id = o.id and m.user_id = o.owner_id and m.role = 'owner'
           )
    ) then
        raise exception 'An organization has no consistent owner after the backfill.';
    end if;

    select count(*) into expected_access
    from public.projects p
    join public.organization_members m on m.organization_id = p.organization_id
    where not exists (
        select 1 from public.project_members pm where pm.project_id = p.id and pm.user_id = m.user_id
    );
    if expected_access <> 0 then
        raise exception '% organization members still have no project role.', expected_access;
    end if;

    if legacy_present then
        if (select count(*) from public.env_vars) <> expected_env_rows then
            raise exception 'env_vars has % rows, expected %.',
                (select count(*) from public.env_vars), expected_env_rows;
        end if;
        select count(*) into secret_values from public.env_vars where secret and value <> '';
        if secret_values <> 0 then
            raise exception '% secret variables still carry a value.', secret_values;
        end if;
    end if;

    raise notice 'Collaboration backfill verified: % | env_vars rows: %',
        after_counts, (select count(*) from public.env_vars);
end $$;
