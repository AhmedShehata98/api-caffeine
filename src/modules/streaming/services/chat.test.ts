import { describe, expect, it } from "vitest";

import type { StreamPreviewItem, StreamRow } from "../../../lib/ipc/stream";
import { chatMessage, chatOf } from "./chat";

const row = (
  sequence: number,
  direction: "sent" | "received",
  item: StreamPreviewItem,
  participant = 0,
): StreamRow => ({
  sequence,
  atMs: sequence,
  direction,
  kind: "message",
  format: "text",
  participant,
  event: null,
  eventId: null,
  retryMs: null,
  size: 1,
  extract: "",
  item,
});

const said = (text: string, id: string | null, sender: string | null = null): StreamPreviewItem => ({
  type: "chat",
  text,
  id,
  sender,
});

describe("chatOf", () => {
  it("says when the participant got and lost the connection, once for each change", () => {
    const note = (sequence: number, kind: StreamRow["kind"]): StreamRow => ({ ...row(sequence, "received", said("", null)), kind, item: null });
    const rows = [note(1, "open"), note(2, "open"), note(3, "drop"), note(4, "resume")];
    expect(chatOf(rows, 0).lines.map((line) => line.connected)).toEqual([true, false, true]);
  });

  it("shows an own message once when the server sends it back with its ID", () => {
    const rows = [
      row(1, "sent", said("Hello", "a")),
      row(2, "received", said("Hello", "a", "Ali")),
      row(3, "received", said("Hello", "a", "Ali"), 1),
      row(4, "sent", said("Again", null)),
      row(5, "received", said("Again", null, "Ali")),
    ];
    expect(chatOf(rows, 0).bubbles.map((b) => [b.sequence, b.sender])).toEqual([
      [1, "You"],
      [4, "You"],
      [5, "Ali"],
    ]);
    // The other participant never sent it, so it is new to them.
    expect(chatOf(rows, 1).bubbles.map((b) => b.sender)).toEqual(["Ali"]);
  });

  it("keeps a typing notice until that person writes", () => {
    const typing = row(1, "received", { type: "typing", sender: "Sara" });
    expect(chatOf([typing], 0).typing).toEqual({ sequence: 1, sender: "Sara" });
    expect(chatOf([typing, row(2, "received", said("Hi", "m", "Sara"))], 0).typing).toBeNull();
  });
});

describe("chatMessage", () => {
  it("puts the text into the server's format without breaking it", () => {
    expect(chatMessage('{"say":{"words":"{{text}}"},"ref":"{{$id}}"}', 'a "b" $& {{$id}}', "r1")).toBe(
      '{"say":{"words":"a \\"b\\" $& {{$id}}"},"ref":"r1"}',
    );
    expect(chatMessage("", "Hello", "r2")).toBe('{"type":"message","text":"Hello","id":"r2"}');
    expect(chatMessage("MSG {{text}}", "Hello", "r3")).toBe("MSG Hello");
  });
});
