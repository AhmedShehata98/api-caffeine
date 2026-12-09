create table public.pipelines (
    id uuid primary key default gen_random_uuid(),
    workspace_id uuid not null references public.workspaces (id) on delete cascade,
    name text not null check (length(trim(name)) > 0),
    format_version integer not null default 1 check (format_version > 0),
    revision integer not null default 1 check (revision > 0),
    definition jsonb not null default '{"steps": []}'::jsonb
        check (jsonb_typeof(definition) = 'object'),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index pipelines_workspace_id_idx on public.pipelines (workspace_id);

create trigger set_updated_at before update on public.pipelines
    for each row execute function public.set_updated_at();

alter table public.pipelines enable row level security;

create policy pipelines_all_member on public.pipelines
    for all to authenticated
    using (public.is_workspace_member(workspace_id))
    with check (public.is_workspace_member(workspace_id));
