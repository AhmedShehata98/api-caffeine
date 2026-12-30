import { validationFailure } from "../../../lib/failure";
import { fail, ok, type Result } from "../../../lib/ipc/result";
import type { StreamPayload } from "../../../lib/ipc/stream";
import type { MessageFormat } from "./models";

const invalid = (message: string) => fail(validationFailure(message));

function hexBytes(text: string): number[] | null {
  const digits = text.replace(/\s+/g, "");
  if (digits.length % 2 !== 0 || !/^[0-9a-f]*$/i.test(digits)) return null;
  return Array.from({ length: digits.length / 2 }, (_, i) => parseInt(digits.slice(i * 2, i * 2 + 2), 16));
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
