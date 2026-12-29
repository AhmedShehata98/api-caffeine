import { Channel, invoke } from "@tauri-apps/api/core";

import type { HttpRequestDraft, ResponseMeta } from "./bindings/request";
import type { MindMap } from "./bindings/mind_map";
import type { PathSegment } from "./bindings/schema_test";
import { fail, ok, toFailure, type Result } from "./result";

export type { ResponseMeta } from "./bindings/request";

/**
 * Sends a request in Rust. `values` are the active environment's variables, and
 * `missingSecrets` the secret names that have no value on this device (the request does
 * not go out if it uses one). One running request per `requestId`. `onEventStream` is
 * called while the body is still arriving, if the reply is a stream of events.
 */
export async function sendRequest(
  requestId: string,
  draft: HttpRequestDraft,
  values: Record<string, string>,
  missingSecrets: string[],
  onEventStream: () => void,
): Promise<Result<ResponseMeta>> {
  try {
    const eventStream = new Channel<null>();
    eventStream.onmessage = onEventStream;
    return ok(await invoke<ResponseMeta>("send_request", { requestId, draft, values, missingSecrets, eventStream }));
  } catch (error) {
    return fail(toFailure(error));
  }
}

/** Stops a running request. Harmless when it already finished. */
export async function cancelRequest(requestId: string): Promise<void> {
  try {
    await invoke("cancel_request", { requestId });
  } catch {
    // Nothing to stop.
  }
}

/** The body as bytes: `raw` as received, or `pretty` (formatted UTF-8 text). */
export async function readResponseBody(bodyId: string, view: "raw" | "pretty"): Promise<Result<Uint8Array>> {
  try {
    return ok(new Uint8Array(await invoke<ArrayBuffer>("read_response_body", { bodyId, view })));
  } catch (error) {
    return fail(toFailure(error));
  }
}

/** Lets Rust drop a body the UI no longer shows. */
export async function releaseResponse(bodyId: string): Promise<void> {
  try {
    await invoke("release_response", { bodyId });
  } catch {
    // It is gone already.
  }
}

/** Where the value at `path` begins in the body (a UTF-16 offset into the `raw` or `pretty` text). */
export async function responseJsonLocation(
  bodyId: string,
  view: "raw" | "pretty",
  path: PathSegment[],
): Promise<number | null> {
  try {
    return await invoke<number | null>("response_json_location", { bodyId, view, path });
  } catch {
    return null;
  }
}

/** The nodes of the Mind Map view; the map says why when it cannot be drawn. */
export async function responseMindMap(bodyId: string): Promise<Result<MindMap>> {
  try {
    return ok(await invoke<MindMap>("response_mind_map", { bodyId }));
  } catch (error) {
    return fail(toFailure(error));
  }
}
