import { useEffect, useState } from "react";

import type { Failure } from "../../../lib/failure";
import { readResponseBody } from "../../../lib/ipc/requests";
import type { ResponseMeta } from "../services/models";

export interface ResponseText {
  /** The body as received (invalid UTF-8 shown as U+FFFD). */
  raw: string;
  /** Formatted JSON or XML, when there is a formatted view. */
  pretty: string | null;
}

export type ResponseBodyState =
  | { status: "loading" }
  | { status: "ready"; text: ResponseText }
  | { status: "failed"; failure: Failure };

const decoder = new TextDecoder("utf-8");

/** Reads a response body from Rust as bytes and decodes it. The body stays in Rust until shown. */
export function useResponseBody(response: ResponseMeta): ResponseBodyState {
  const [state, setState] = useState<{ bodyId: string; value: ResponseBodyState } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const raw = await readResponseBody(response.bodyId, "raw");
      if (!raw.ok) {
        if (!cancelled) setState({ bodyId: response.bodyId, value: { status: "failed", failure: raw.failure } });
        return;
      }
      let pretty: string | null = null;
      if (response.hasPretty) {
        const formatted = await readResponseBody(response.bodyId, "pretty");
        if (formatted.ok) pretty = decoder.decode(formatted.value);
      }
      if (!cancelled) {
        setState({
          bodyId: response.bodyId,
          value: { status: "ready", text: { raw: decoder.decode(raw.value), pretty } },
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [response.bodyId, response.hasPretty]);

  return state?.bodyId === response.bodyId ? state.value : { status: "loading" };
}
