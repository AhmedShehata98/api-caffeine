import { useMemo } from "react";
import { create } from "zustand";

import { callMcpTool, type McpTool, type McpToolCall } from "../../../lib/ipc/mcp";
import type { Result } from "../../../lib/ipc/result";
import { useConnections } from "./connections";

/** What the user typed for the tool they picked. Memory only. */
export interface ToolDraft {
  tool: string | null;
  /** Arguments as JSON text. */
  text: string;
  raw: boolean;
}

export interface ToolWork {
  /** The connection this belongs to: a new connection starts clean. */
  connection: number;
  draft: ToolDraft;
  /** The tool and input of the last call, which later edits do not change. */
  submitted: McpTool | null;
  running: boolean;
  outcome: Result<McpToolCall> | null;
  durationMs: number | null;
  /** Last call wins. */
  revision: number;
}

/** The session this work belongs to is still the one open. */
const active = (serverId: string, connection: number) =>
  useConnections.getState().connections[serverId]?.token === connection;

export const emptyDraft: ToolDraft = { tool: null, text: "{}", raw: false };

const fresh = (connection: number): ToolWork => ({
  connection,
  draft: emptyDraft,
  submitted: null,
  running: false,
  outcome: null,
  durationMs: null,
  revision: 0,
});

interface State {
  work: Record<string, ToolWork>;
  setDraft: (serverId: string, connection: number, draft: ToolDraft) => void;
  /** `validate` set: check against the tool's input schema. Unset: raw JSON as written. */
  call: (serverId: string, connection: number, tool: McpTool, validate: boolean) => Promise<void>;
  clearResult: (serverId: string, connection: number) => void;
}

export const useToolWork = create<State>((set, get) => {
  const entry = (serverId: string, connection: number): ToolWork => {
    const found = get().work[serverId];
    return found?.connection === connection ? found : fresh(connection);
  };
  const put = (serverId: string, next: ToolWork) => set((s) => ({ work: { ...s.work, [serverId]: next } }));

  return {
    work: {},

    setDraft(serverId, connection, draft) {
      if (!active(serverId, connection)) return;
      put(serverId, { ...entry(serverId, connection), draft });
    },

    async call(serverId, connection, tool, validate) {
      if (!active(serverId, connection)) return;
      const before = entry(serverId, connection);
      const revision = before.revision + 1;
      put(serverId, { ...before, submitted: tool, running: true, outcome: null, durationMs: null, revision });
      const started = performance.now();
      const outcome = await callMcpTool(serverId, tool.name, before.draft.text, validate ? tool.inputSchema : null, tool.outputSchema);
      const now = get().work[serverId];
      // The session ended or a newer call or a clear replaced this one.
      if (!active(serverId, connection) || now?.connection !== connection || now.revision !== revision) return;
      put(serverId, { ...now, running: false, outcome, durationMs: Math.round(performance.now() - started) });
    },

    clearResult(serverId, connection) {
      const found = get().work[serverId];
      if (found?.connection !== connection) return;
      put(serverId, {
        ...found,
        revision: found.revision + 1,
        submitted: null,
        running: false,
        outcome: null,
        durationMs: null,
      });
    },
  };
});

/** The work of this server's current connection. */
export function useWork(serverId: string, connection: number): ToolWork {
  const found = useToolWork((s) => (s.work[serverId]?.connection === connection ? s.work[serverId] : undefined));
  return useMemo(() => found ?? fresh(connection), [found, connection]);
}
