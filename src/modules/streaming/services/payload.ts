import { validationFailure } from "../../../lib/failure";
import { fail, ok, type Result } from "../../../lib/ipc/result";
import type { StreamPayload } from "../../../lib/ipc/stream";
import { defaultEvent, type MessageFormat, type SavedMessage } from "./models";

const invalid = (message: string) => fail(validationFailure(message));

function hexBytes(text: string): number[] | null {
  const digits = text.replace(/\s+/g, "");
  if (digits.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(digits)) return null;
  return Array.from({ length: digits.length / 2 }, (_, i) => parseInt(digits.slice(i * 2, i * 2 + 2), 16));
}

/** Arguments as typed, `{"a":1}, "two"`, cut at the commas between them. */
export function splitArgs(text: string): string[] {
  const args: string[] = [];
  let depth = 0;
  let quoted = false;
  let from = 0;
  for (let at = 0; at < text.length; at++) {
    const c = text[at];
    if (quoted) {
      if (c === "\\") at++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") depth--;
    else if (c === "," && depth === 0) {
      args.push(text.slice(from, at).trim());
      from = at + 1;
    }
  }
  args.push(text.slice(from).trim());
  return args.length === 1 && args[0] === "" ? [] : args;
}

const isJson = (text: string): boolean => {
  try {
    // A variable may stand for a value: it is filled in only when sent.
    JSON.parse(text.replace(/\{\{[^{}]*\}\}/g, "0"));
    return true;
  } catch {
    return false;
  }
};

/** A Socket.IO event as typed: its name, and its arguments as JSON values. */
export function toEventPayload(name: string, text: string, ack: boolean): Result<StreamPayload> {
  const args = splitArgs(text);
  if (name.trim() === "") return invalid("Name the event.");
  const bad = args.findIndex((arg) => !isJson(arg));
  if (bad >= 0) return invalid(`Argument ${bad + 1} is not valid JSON. Put text in quotes.`);
  return ok({ type: "event", name: name.trim(), args, ack });
}

/** A saved message as this kind of connection sends it. */
export const toMessagePayload = (message: SavedMessage, socketIo: boolean): Result<StreamPayload> =>
  socketIo
    ? toEventPayload(message.event ?? defaultEvent, message.text, message.ack ?? false)
    : toPayload(message.format, message.text);

/** The name and arguments of an event, from its packet such as `42/chat,["hi",1]`. */
export function eventOfPacket(packet: string): { name: string; args: string } | null {
  try {
    const data: unknown = JSON.parse(packet.slice(packet.indexOf("[")));
    if (!Array.isArray(data) || typeof data[0] !== "string") return null;
    return { name: data[0], args: data.slice(1).map((arg) => JSON.stringify(arg)).join(", ") };
  } catch {
    return null;
  }
}

/** What is typed in the send bar as what Rust sends, or why it cannot be. */
export function toPayload(format: MessageFormat, text: string): Result<StreamPayload> {
  switch (format) {
    case "text":
      return ok({ type: "text", text });
    case "json":
      try {
        // A variable may stand for a value: it is filled in only when sent.
        JSON.parse(text.replace(/\{\{[^{}]*\}\}/g, "0"));
      } catch {
        return invalid("This is not valid JSON.");
      }
      return ok({ type: "text", text });
    case "base64":
      // Rust says so if it is not Base64.
      return ok({ type: "base64", data: text.replace(/\s+/g, "") });
    default: {
      const bytes = hexBytes(text);
      if (!bytes) return invalid("Enter pairs of hex digits, such as 00 ff 7a.");
      // In pieces: a call takes only so many arguments.
      let binary = "";
      for (let at = 0; at < bytes.length; at += 8192) binary += String.fromCharCode(...bytes.slice(at, at + 8192));
      return ok({ type: "base64", data: btoa(binary) });
    }
  }
}
