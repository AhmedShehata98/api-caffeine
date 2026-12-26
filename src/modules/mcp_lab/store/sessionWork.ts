import { useMemo } from "react";
import { create } from "zustand";

import {
  getMcpPrompt,
  readMcpResource,
  type McpPrompt,
  type McpPromptResult,
  type McpResourceRead,
  type McpTemplateInput,
} from "../../../lib/ipc/mcp";
import type { Result } from "../../../lib/ipc/result";
import { useConnections } from "./connections";

/** One operation the user ran: Read resource or Get prompt. */
export interface Run<T> {
  running: boolean;
  outcome: Result<T> | null;
  /** What was run, which later edits do not change. */
  submitted: string;
  durationMs: number | null;
  /** Last run wins; a clear counts as a newer one. */
  revision: number;
}

export interface TemplateDraft {
  /** Null: the URI is typed by hand. */
  source: string | null;
  values: McpTemplateInput[];
}

export interface PromptDraft {
  name: string | null;
  arguments: Record<string, string>;
}

/** What the user typed and got for resources and prompts. Memory only, per connection. */
export interface SessionWork {
  connection: number;
  resourceUri: string;
  template: TemplateDraft;
  resourceRun: Run<McpResourceRead>;
  prompt: PromptDraft;
  promptRun: Run<McpPromptResult>;
}

const idle = <T>(): Run<T> => ({ running: false, outcome: null, submitted: "", durationMs: null, revision: 0 });

const fresh = (connection: number): SessionWork => ({
  connection,
  resourceUri: "",
  template: { source: null, values: [] },
  resourceRun: idle(),
  prompt: { name: null, arguments: {} },
  promptRun: idle(),
});

/** The session this work belongs to is still the one open. */
const active = (serverId: string, connection: number) =>
  useConnections.getState().connections[serverId]?.token === connection;

type RunKey = "resourceRun" | "promptRun";

interface State {
  work: Record<string, SessionWork>;
  patch: (serverId: string, connection: number, change: Partial<Omit<SessionWork, "connection">>) => void;
  readResource: (serverId: string, connection: number) => Promise<void>;
  getPrompt: (serverId: string, connection: number, prompt: McpPrompt) => Promise<void>;
  clear: (serverId: string, connection: number, key: RunKey) => void;
}

export const useSessionWork = create<State>((set, get) => {
  const entry = (serverId: string, connection: number): SessionWork => {
    const found = get().work[serverId];
    return found?.connection === connection ? found : fresh(connection);
  };
  const put = (serverId: string, next: SessionWork) => set((s) => ({ work: { ...s.work, [serverId]: next } }));

  async function run<T>(
    serverId: string,
    connection: number,
    key: RunKey,
    submitted: string,
    send: (work: SessionWork) => Promise<Result<T>>,
  ) {
    if (!active(serverId, connection)) return;
    const before = entry(serverId, connection);
    const revision = (before[key] as Run<unknown>).revision + 1;
    put(serverId, {
      ...before,
      [key]: { running: true, outcome: null, submitted, durationMs: null, revision },
    });
    const started = performance.now();
    const outcome = await send(before);
    const now = get().work[serverId];
    // The session ended, or a newer run or a clear replaced this one.
    if (!active(serverId, connection) || now?.connection !== connection) return;
    if ((now[key] as Run<unknown>).revision !== revision) return;
    put(serverId, {
      ...now,
      [key]: { running: false, outcome, submitted, durationMs: Math.round(performance.now() - started), revision },
    });
  }

  return {
    work: {},

    patch(serverId, connection, change) {
      if (!active(serverId, connection)) return;
      put(serverId, { ...entry(serverId, connection), ...change });
    },

    readResource: (serverId, connection) => {
      const uri = entry(serverId, connection).resourceUri;
      return run(serverId, connection, "resourceRun", uri, (work) => readMcpResource(serverId, work.resourceUri));
    },

    getPrompt: (serverId, connection, prompt) =>
      run(serverId, connection, "promptRun", prompt.name, (work) =>
        getMcpPrompt(serverId, prompt, work.prompt.arguments),
      ),

    clear(serverId, connection, key) {
      const found = get().work[serverId];
      if (found?.connection !== connection) return;
      put(serverId, { ...found, [key]: { ...idle(), revision: (found[key] as Run<unknown>).revision + 1 } });
    },
  };
});

/** The work of this server's current connection. */
export function useSession(serverId: string, connection: number): SessionWork {
  const found = useSessionWork((s) => (s.work[serverId]?.connection === connection ? s.work[serverId] : undefined));
  return useMemo(() => found ?? fresh(connection), [found, connection]);
}
