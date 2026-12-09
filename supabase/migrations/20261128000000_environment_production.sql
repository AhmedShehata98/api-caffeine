alter table public.environments
    add column is_production boolean not null default false;
