-- GraphQL requests are stored as body_type = 'graphql' with the query and
-- variables as JSON in body. Versions of the app before GraphQL support read an
-- unknown body_type as 'none' and would write an empty body over the query when
-- the request is saved, so the type can never change away from 'graphql'.
-- Renaming, moving, duplicating and deleting still work in those versions.

create function public.keep_graphql_body()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    raise exception 'This is a GraphQL request. Update API Caffeine to edit it.';
end;
$$;

create trigger keep_graphql_body before update of body_type on public.requests
    for each row
    when (old.body_type = 'graphql' and new.body_type is distinct from 'graphql')
    execute function public.keep_graphql_body();
