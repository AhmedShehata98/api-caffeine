import { parseCurlCommand } from "../../../lib/ipc/import";
import { fail, ok, type Result } from "../../../lib/ipc/result";
import { validationFailure } from "../../../lib/failure";
import { paramsFromUrl } from "../../requests/requests";
import { emptyConnectionDraft, protocolLabels, toSocketIo, type ConnectionDraft, type StreamProtocol } from "./models";

export interface ReadAddress {
  draft: ConnectionDraft;
  protocol: StreamProtocol;
  /** What was recognised, for the line under the field. */
  summary: string;
  /** What a cURL command held that cannot be used. */
  skipped: string[];
}

export const isCurl = (text: string): boolean => /^\s*curl(\.exe)?\s/i.test(text);

/** A short name from the address: host and path, without scheme or query. */
export function nameFromAddress(url: string): string {
  const name = url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").split(/[?#]/)[0]?.replace(/\/+$/, "") ?? "";
  return name.slice(0, 80) || "New stream";
}

/** A `ws` address is a WebSocket; anything else opens under `fallback`. */
const protocolOf = (url: string, fallback: StreamProtocol): StreamProtocol => (/^wss?:\/\//i.test(url) ? "websocket" : fallback);

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** What a pasted address or cURL command would open. Nothing is sent. */
export async function readAddress(text: string, fallback: StreamProtocol = "sse"): Promise<Result<ReadAddress>> {
  const input = text.trim();
  const empty = emptyConnectionDraft();
  if (!isCurl(input)) {
    if (/\s/.test(input.replace(/\{\{[^{}]*\}\}/g, ""))) {
      return fail(validationFailure("Paste one address, or a command that starts with curl."));
    }
    const draft = {
      ...empty,
      name: nameFromAddress(input),
      request: { ...empty.request, url: input, params: paramsFromUrl(input, []) },
    };
    // Only a Socket.IO server is asked at this path.
    if (/\/socket\.io\/?(\?|#|$)/i.test(input)) {
      return ok({ draft: toSocketIo(draft), protocol: "websocket", summary: "Socket.IO", skipped: [] });
    }
    const protocol = protocolOf(input, fallback);
    const summary = protocol === "sse" ? "SSE · GET" : protocol === "webrtc" ? "WebRTC · the offer is POSTed here" : "WebSocket";
    return ok({ draft, protocol, summary, skipped: [] });
  }
  const parsed = await parseCurlCommand(input);
  if (!parsed.ok) return parsed;
  const request = parsed.value.requests[0]?.draft;
  if (!request) return fail(validationFailure("This command holds no request."));
  const headers = request.headers.length;
  const protocol = protocolOf(request.url, fallback);
  const method = protocol === "sse" ? ` · ${request.method}` : "";
  const from = headers > 0 ? `, ${count(headers, "header")} from cURL` : " from cURL";
  const summary = `${protocolLabels[protocol]}${method}${from}`;
  return ok({
    draft: { ...empty, name: nameFromAddress(request.url), request },
    protocol,
    summary,
    skipped: parsed.value.skipped,
  });
}
