import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { listModels } from "../../../lib/ipc/llm";
import { unwrap } from "../../../lib/query";
import { getSessionStore } from "../../auth/auth";
import { activeEnvironmentSnapshot } from "../../environments/environments";
import { streamTarget } from "../services/connect";
import { modelsUrl } from "../services/llm/endpoint";
import { ensureStreamScope } from "../services/scope";
import { useLlmChats } from "../store/chats";
import type { OpenConnection } from "../store/drafts";

/** How long after the last change of the address or key the models are asked for. */
const settleMs = 600;

/** Counts the changes of `value`, so a query can follow a secret without holding it. */
function useRevision(value: string): number {
  const [state, setState] = useState({ value, revision: 0 });
  if (state.value !== value) setState({ value, revision: state.revision + 1 });
  return state.revision;
}

/**
 * The models of the connection's server. Nothing is asked until the user does something
 * that says they want it: see `askModels`.
 */
export function useModels(open: OpenConnection) {
  const { id, projectId, draft } = open;
  const options = draft.llm;
  const allowed = useLlmChats((s) => s.byId[id]?.askModels ?? 0);
  const url = options ? modelsUrl(draft.request.url, options.api, options.provider) : "";
  const revision = useRevision(JSON.stringify([draft.request.auth, draft.request.headers]));

  const wanted = `${url} ${options?.api ?? ""} ${revision} ${allowed}`;
  const [settled, setSettled] = useState(wanted);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(wanted), settleMs);
    return () => clearTimeout(timer);
  }, [wanted]);

  const latest = useRef(open);
  useEffect(() => {
    latest.current = open;
  });

  return useQuery({
    queryKey: ["llmModels", projectId, id, settled],
    enabled: allowed > 0 && url !== "" && settled === wanted,
    staleTime: Infinity,
    queryFn: async () => {
      await ensureStreamScope(getSessionStore().getState().session.user?.id ?? null, projectId);
      const current = latest.current;
      if (!current.draft.llm) return { models: [], problem: null };
      const request = { ...current.draft.request, url };
      const kind = { type: "llm" as const, request, options: current.draft.llm, chatId: "", messages: [] };
      return unwrap(listModels(streamTarget(id, current, kind), activeEnvironmentSnapshot(projectId)));
    },
  });
}
