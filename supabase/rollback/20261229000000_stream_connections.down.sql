-- Rollback of 20261229000000. Saved streaming connections are lost.
-- Dropping the table also removes it from the supabase_realtime publication.
drop table if exists public.stream_connections;
