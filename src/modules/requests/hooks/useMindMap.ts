import { useEffect, useState } from "react";

import type { MindMap } from "../../../lib/ipc/bindings/mind_map";
import { responseMindMap } from "../../../lib/ipc/requests";
import type { Failure } from "../../../lib/failure";

export type MindMapState =
  | { status: "idle" | "loading" }
  | { status: "ready"; map: MindMap }
  | { status: "failed"; failure: Failure };

/** Builds the mind map in Rust the first time it is asked for, then keeps it. */
export function useMindMap(bodyId: string, wanted: boolean): MindMapState {
  const [state, setState] = useState<{ bodyId: string; value: MindMapState } | null>(null);
  const loaded = state?.bodyId === bodyId;

  useEffect(() => {
    if (!wanted || loaded) return undefined;
    let cancelled = false;
    void responseMindMap(bodyId).then((result) => {
      if (cancelled) return;
      setState({
        bodyId,
        value: result.ok ? { status: "ready", map: result.value } : { status: "failed", failure: result.failure },
      });
    });
    return () => {
      cancelled = true;
    };
  }, [bodyId, wanted, loaded]);

  if (loaded && state) return state.value;
  return { status: wanted ? "loading" : "idle" };
}
