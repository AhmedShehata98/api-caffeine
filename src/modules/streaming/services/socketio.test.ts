import { describe, expect, it } from "vitest";

import type { StreamRow } from "../../../lib/ipc/stream";
import { acknowledgements, ackText, toFlow } from "./flow";
import { emptyConnectionDraft, placeholders, secretFields, toConnection, toRow, toSocketIo, toWebSocket } from "./models";
import { eventOfPacket, splitArgs, toEventPayload } from "./payload";

const row = (sequence: number, change: Partial<StreamRow>): StreamRow => ({
  sequence,
  atMs: sequence * 10,
  direction: "received",
  kind: "message",
  format: "text",
  participant: 0,
  event: null,
  eventId: null,
  retryMs: null,
  size: 1,
  extract: "",
  item: null,
  ...change,
});

describe("event arguments", () => {
  it("are cut at the commas between them, not inside them", () => {
    expect(splitArgs('{"a":[1,2]}, "x,y", {{count}}')).toEqual(['{"a":[1,2]}', '"x,y"', "{{count}}"]);
    expect(splitArgs("  ")).toEqual([]);
  });

  it("must be JSON, and the event must have a name", () => {
    expect(toEventPayload("message", '{"id":{{id}}}, 2', true)).toEqual({
      ok: true,
      value: { type: "event", name: "message", args: ['{"id":{{id}}}', "2"], ack: true },
    });
    expect(toEventPayload("message", "hello", false).ok).toBe(false);
    expect(toEventPayload(" ", "1", false).ok).toBe(false);
  });

  it("are read back from a packet", () => {
    expect(eventOfPacket('42/chat,7["say",{"a":1},"b"]')).toEqual({ name: "say", args: '{"a":1}, "b"' });
    expect(eventOfPacket("40")).toBeNull();
  });
});

describe("acknowledgements", () => {
  it("are shown on the row of their event, or said to be missing", () => {
    const rows = [
      row(1, { direction: "sent", eventId: "0", event: "message" }),
      row(2, { direction: "sent", eventId: "1", event: "message" }),
      row(3, { kind: "ack", eventId: "0", event: "message" }),
      row(4, { kind: "noAck", eventId: "1", event: "message" }),
    ];
    const answers = acknowledgements(rows);
    expect(ackText(rows[0]!, answers.get(1)!)).toBe("ack 20 ms");
    expect(ackText(rows[1]!, answers.get(2)!)).toBe("no ack");
    // Each event keeps a row of its own, and its answer none.
    expect(toFlow(rows, new Set([3, 4])).map((item) => item.kind)).toEqual(["run", "run"]);
  });
});

describe("a Socket.IO connection", () => {
  const draft = toSocketIo({
    ...emptyConnectionDraft("Chat"),
    request: { ...emptyConnectionDraft().request, url: "wss://example.com/socket.io/" },
  });

  it("takes the server's address, and gives a WebSocket one back", () => {
    expect(draft.request.url).toBe("https://example.com");
    expect(toWebSocket(draft)).toMatchObject({ socketio: null, request: { url: "wss://example.com" } });
  });

  it("keeps an auth payload with a written credential on this device", () => {
    const literal = { ...draft, socketio: { ...draft.socketio!, auth: '{"token":"abc"}' } };
    expect(secretFields(literal)).toEqual([{ key: "io.auth", value: '{"token":"abc"}' }]);
    expect(placeholders(literal).socketio?.auth).toBe("");
    const shared = { ...draft, socketio: { ...draft.socketio!, auth: '{"token":"{{token}}"}' } };
    // Also when an earlier payload of this connection was secret.
    expect(secretFields({ ...shared, secretKeys: ["io.auth"] })).toEqual([]);
  });

  it("comes back from the database as it was saved", () => {
    const saved = {
      ...draft,
      socketio: { ...draft.socketio!, namespace: "/support", transport: "polling" as const },
      messages: [{ id: "m", name: "Hi", format: "json" as const, text: '"hi"', onConnect: true, event: "say", ack: true }],
    };
    const read = toConnection({ ...toRow(saved), id: "1", project_id: "p", protocol: "websocket", version: 1 });
    expect(read.draft.socketio).toEqual(saved.socketio);
    expect(read.draft.messages).toEqual(saved.messages);
  });
});
