-- Saved streaming connections of a project (SSE, later WebSocket and WebRTC).
-- Secret values stay on the device: rows hold empty strings or {{variable}} references,
-- and `secret_keys` names the fields. Traffic is never stored.
create table public.stream_connections (
    id uuid primary key default gen_random_uuid(),
    project_id uuid not null references public.projects (id) on delete cascade,
    protocol text not null check (protocol in ('sse', 'websocket', 'webrtc')),
    name text not null check (length(btrim(name)) between 1 and 255),
    url text not null default '',
    settings jsonb not null default '{"v": 1}'::jsonb,
    messages jsonb not null default '[]'::jsonb,
    preview jsonb not null default '{}'::jsonb,
    checks jsonb not null default '[]'::jsonb,
    secret_keys jsonb not null default '[]'::jsonb,
    version integer not null default 1,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    -- No user name or password in the address: it is visible to the whole project.
    constraint stream_connections_url check (url !~* '^([a-z][a-z0-9+.-]*://)?[^/?#]*@'),
    constraint stream_connections_json check (
        jsonb_typeof(settings) = 'object' and jsonb_typeof(messages) = 'array'
        and jsonb_typeof(preview) = 'object' and jsonb_typeof(checks) = 'array'
        and jsonb_typeof(secret_keys) = 'array'
        and not jsonb_path_exists(secret_keys, '$[*] ? (@.type() != "string")')
    )
);

create index stream_connections_project_id_idx on public.stream_connections (project_id);

create trigger set_updated_at before update on public.stream_connections
    for each row execute function public.set_updated_at();
create trigger trg_20_lock_project before update on public.stream_connections
    for each row execute function public.lock_column('project_id');
create trigger trg_30_bump_version before update on public.stream_connections
    for each row execute function public.bump_version();
create trigger audit_change after insert or update or delete on public.stream_connections
    for each row execute function public.audit_row_change('stream_connection');

alter table public.stream_connections enable row level security;

create policy stream_connections_select_viewer on public.stream_connections for select to authenticated
    using (public.has_project_access(project_id, 'viewer'));
create policy stream_connections_insert_editor on public.stream_connections for insert to authenticated
    with check (public.has_project_access(project_id, 'editor'));
create policy stream_connections_update_editor on public.stream_connections for update to authenticated
    using (public.has_project_access(project_id, 'editor'))
    with check (public.has_project_access(project_id, 'editor'));
create policy stream_connections_delete_editor on public.stream_connections for delete to authenticated
    using (public.has_project_access(project_id, 'editor'));

alter publication supabase_realtime add table public.stream_connections;
