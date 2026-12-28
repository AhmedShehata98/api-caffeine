-- Rollback of 20261228000000: older app versions can again overwrite a GraphQL query.

drop trigger if exists keep_graphql_body on public.requests;
drop function if exists public.keep_graphql_body();
