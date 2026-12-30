import type { StreamPayload, StreamRow } from "../../../lib/ipc/stream";
import { useStreamDrafts } from "../store/drafts";
import { sendMessage } from "./connect";
import { defaultEvent } from "./models";
import { toEventPayload } from "./payload";

/** What the chat sends when no template was written; Rust reads it back. */
export const defaultChatSend = '{"type":"message","text":"{{text}}","id":"{{$id}}"}';

export interface Bubble {
  sequence: number;
  own: boolean;
  sender: string;
  text: string;
}

export interface Chat {
  bubbles: Bubble[];
  /** The last typing notice that no message has followed. */
  typing: { sequence: number; sender: string } | null;
}

/** What one participant sees. The server's copy of an own message is not shown again. */
export function chatOf(rows: StreamRow[], participant: number): Chat {
  const bubbles: Bubble[] = [];
  const sent = new Set<string>();
  let typing: Chat["typing"] = null;
  for (const row of rows) {
    const item = row.item;
    if (row.participant !== participant || !item) continue;
    const own = row.direction === "sent";
    if (item.type === "typing") {
      typing = { sequence: row.sequence, sender: item.sender ?? "Someone" };
      continue;
    }
    if (item.type !== "chat") continue;
    if (item.id !== null) {
      if (own) sent.add(item.id);
      else if (sent.has(item.id)) continue;
    }
    const sender = own ? "You" : (item.sender ?? "Server");
    if (typing?.sender === sender) typing = null;
    bubbles.push({ sequence: row.sequence, own, sender, text: item.text });
  }
  return { bubbles, typing };
}

/** Puts what was written in the server's own message format. */
export function chatMessage(template: string, text: string, id: string): string {
  const fill = (value: string) => value.replaceAll("{{$id}}", () => id).replaceAll("{{text}}", () => text);
  const source = template.trim() || defaultChatSend;
  try {
    // Filled value by value, so quotes in the text stay inside it.
    return JSON.stringify(JSON.parse(source, (_, value: unknown) => (typeof value === "string" ? fill(value) : value)));
  } catch {
    return fill(source);
  }
}

export const sendChat = (connectionId: string, participant: number, text: string) => {
  const template = useStreamDrafts.getState().open[connectionId]?.draft.mapping.send ?? "";
  const message = chatMessage(template, text, crypto.randomUUID());
  if (!useStreamDrafts.getState().open[connectionId]?.draft.socketio) {
    return sendMessage(connectionId, participant, { type: "text", text: message });
  }
  // Socket.IO takes values, so a plain text goes as a JSON string.
  const event = toEventPayload(defaultEvent, message, false);
  const asText: StreamPayload = { type: "event", name: defaultEvent, args: [JSON.stringify(message)], ack: false };
  return sendMessage(connectionId, participant, event.ok ? event.value : asText);
};
