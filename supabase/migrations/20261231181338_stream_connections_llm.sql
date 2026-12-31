-- Streaming: chats with a model are saved connections too.
alter table public.stream_connections drop constraint stream_connections_protocol_check;
alter table public.stream_connections add constraint stream_connections_protocol_check
    check (protocol in ('sse', 'websocket', 'webrtc', 'llm'));
