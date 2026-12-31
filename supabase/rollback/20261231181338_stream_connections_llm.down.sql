-- Rollback of 20261231181338. Saved LLM connections are lost.
delete from public.stream_connections where protocol = 'llm';
alter table public.stream_connections drop constraint stream_connections_protocol_check;
alter table public.stream_connections add constraint stream_connections_protocol_check
    check (protocol in ('sse', 'websocket', 'webrtc'));
