import { create } from "zustand";

import { validationFailure } from "../../../lib/failure";
import {
  approveMcpServer,
  connectMcpServer,
  disconnectMcpServer,
  retainMcpServers,
  setMcpScope,
  type ConnectionStatus,
  type McpApprovalSummary,
  type McpConnectReply,
  type McpEvent,
  type NegotiatedEra,
} from "../../../lib/ipc/mcp";
import { fail, ok, type Result } from "../../../lib/ipc/result";
import type { McpServer } from "../services/models";
import { useMonitorTicks } from "./monitorTicks";

type Disconnected = Extract<ConnectionStatus, { state: "disconnected" }>;

export interface Connection {
  /** Tells events and replies of an earlier attempt apart. */
  token: number;
  busy: boolean;
  phase: "opening" | "approval" | "connected" | "disconnected";
  approval?: McpApprovalSummary;
  era?: NegotiatedEra;
  /** What the server advertised, such as `tools`. */
  capabilities?: string[];
  serverInfo?: Record<string, unknown>;
  failure?: Disconnected["failure"];
}

interface State {
  /** The project Rust has open; connecting waits for it. */
  readyProjectId: string | null;
  connections: Record<string, Connection>;
  setScope: (userId: string | null, projectId: string | null) => Promise<void>;
  connect: (server: McpServer) => Promise<Result<void>>;
  approve: (serverId: string, remember: boolean) => Promise<Result<void>>;
  disconnect: (serverId: string) => Promise<Result<void>>;
  /** Ends the sessions of servers the catalog no longer lists. */
  retain: (projectId: string, ids: string[]) => Promise<Result<void>>;
}

let nextToken = 0;
let scopeGeneration = 0;
/** Scope changes reach Rust in the order they happened. */
let scopeQueue: Promise<unknown> = Promise.resolve();

export const useConnections = create<State>((set, get) => {
  const current = (id: string, token: number) => get().connections[id]?.token === token;

  const put = (id: string, connection: Connection) =>
    set((s) => ({ connections: { ...s.connections, [id]: connection } }));

  const patch = (id: string, token: number, change: Partial<Connection>) => {
    const found = get().connections[id];
    if (found?.token === token) put(id, { ...found, ...change });
  };

  const drop = (id: string) =>
    set((s) => {
      const { [id]: _gone, ...rest } = s.connections;
      return { connections: rest };
    });

  const onEvent = (id: string, token: number) => (event: McpEvent) => {
    if (event.type === "monitor") {
      useMonitorTicks.getState().bump(id);
      return;
    }
    if (event.type !== "status") return;
    const status = event.data;
    if (status.state === "connected") {
      patch(id, token, { phase: "connected", era: status.era, serverInfo: status.serverInfo });
    } else if (status.state === "disconnected") {
      patch(id, token, { phase: "disconnected", failure: status.failure });
    }
  };

  const settle = (id: string, token: number, reply: Result<McpConnectReply>): Result<void> => {
    if (!current(id, token)) return ok(undefined);
    if (!reply.ok) {
      drop(id);
      return reply;
    }
    if (reply.value.outcome === "needsApproval") {
      patch(id, token, { busy: false, phase: "approval", approval: reply.value.approval });
      return ok(undefined);
    }
    // A server that already exited has reported it: keep that.
    const gone = get().connections[id]?.phase === "disconnected";
    patch(
      id,
      token,
      gone
        ? { busy: false }
        : { busy: false, phase: "connected", era: reply.value.era, capabilities: reply.value.capabilities },
    );
    const { rememberFailure } = reply.value;
    return rememberFailure === null ? ok(undefined) : fail({ kind: "storage", message: rememberFailure });
  };

  return {
    readyProjectId: null,
    connections: {},

    async setScope(userId, projectId) {
      const generation = ++scopeGeneration;
      set({ readyProjectId: null, connections: {} });
      const next = scopeQueue.then(() => setMcpScope(userId, projectId));
      scopeQueue = next.catch(() => undefined);
      await next;
      if (generation === scopeGeneration && userId !== null) set({ readyProjectId: projectId });
    },

    async connect(server) {
      const before = get().connections[server.id];
      if (before?.busy) return fail(validationFailure("Wait for this server operation to finish."));
      const token = ++nextToken;
      put(server.id, { token, busy: true, phase: "opening" });
      // A session that died on its own still holds its slot in Rust.
      if (before) {
        const stopped = await disconnectMcpServer(server.id);
        if (!stopped.ok) return settle(server.id, token, stopped);
      }
      if (!current(server.id, token)) return ok(undefined);
      const reply = await connectMcpServer(
        { id: server.id, projectId: server.projectId, draft: server.draft },
        onEvent(server.id, token),
      );
      return settle(server.id, token, reply);
    },

    async approve(serverId, remember) {
      const found = get().connections[serverId];
      if (found?.phase !== "approval") return fail(validationFailure("Request a fresh launch approval."));
      patch(serverId, found.token, { busy: true, phase: "opening" });
      return settle(serverId, found.token, await approveMcpServer(serverId, remember));
    },

    async disconnect(serverId) {
      const found = get().connections[serverId];
      if (!found) return ok(undefined);
      if (found.busy) return fail(validationFailure("Wait for this server operation to finish."));
      patch(serverId, found.token, { busy: true });
      const result = await disconnectMcpServer(serverId);
      if (current(serverId, found.token)) drop(serverId);
      return result;
    },

    async retain(projectId, ids) {
      if (get().readyProjectId !== projectId) return ok(undefined);
      for (const id of Object.keys(get().connections)) if (!ids.includes(id)) drop(id);
      return retainMcpServers(projectId, ids);
    },
  };
});
