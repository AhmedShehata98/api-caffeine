import { askName } from "../../../components/dialog/dialogs";
import { useToasts } from "../../../components/toast/toast";
import type { StreamRow } from "../../../lib/ipc/stream";
import { useStreamDrafts } from "../store/drafts";
import { defaultCloseCode, emptyMapping, type ConnectionDraft, type MessageFormat } from "./models";

/** How a message of the list is written again. */
export function formatOf(row: StreamRow, text: string): MessageFormat {
  if (row.format === "binary") return "hex";
  if (!/^\s*[[{]/.test(text)) return "text";
  try {
    JSON.parse(text);
    return "json";
  } catch {
    return "text";
  }
}

/** Asks for a name and keeps the message with the open connection. */
export async function addMessage(connectionId: string, format: MessageFormat, text: string): Promise<void> {
  const name = await askName({ title: "Save message", confirmLabel: "Save", initialValue: text.slice(0, 40) });
  if (name === null || name.trim() === "") return;
  const message = { id: crypto.randomUUID(), name: name.trim(), format, text, onConnect: false };
  useStreamDrafts.getState().edit(connectionId, (d) => ({ ...d, messages: [...d.messages, message] }));
  useToasts.getState().show("Message added. Save the connection to keep it.");
}

/**
 * What a connection is opened with. The rest applies at once, so a change to it
 * never asks for a reconnect.
 */
export const connectedPart = (draft: ConnectionDraft): ConnectionDraft => ({
  ...draft,
  name: "",
  silenceSeconds: 0,
  mapping: emptyMapping(),
  closeCode: defaultCloseCode,
  messages: draft.messages.filter((m) => m.onConnect).map((m) => ({ ...m, id: "", name: "" })),
});
