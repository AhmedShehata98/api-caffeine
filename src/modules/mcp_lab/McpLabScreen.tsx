import { Network, Plus, RefreshCw, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";

import { readMcpSecrets } from "../../lib/ipc/mcp";
import { failureMessage } from "../../lib/query";
import { askConfirm } from "../../lib/ui/dialogs";
import { filledButtonClass, textButtonClass } from "../../lib/ui/Dialog";
import { fieldClass } from "../../lib/ui/forms";
import { showFailure } from "../../lib/ui/toast";
import { useCurrentProject } from "../project/project";
import { ApprovalDialog } from "./ApprovalDialog";
import { useConnections } from "./connections";
import { mcpCatalog } from "./instance";
import type { McpServer } from "./models";
import { refreshMcpServers, useMcpServers } from "./queries";
import { useLabPreferences } from "./preferences";
import { ServerPanel } from "./ServerPanel";
import { ServerDialog } from "./ServerDialog";
import { connectionLabel } from "./status";

interface Editing {
  projectId: string;
  server: McpServer | null;
  secrets: Record<string, string>;
}

const sidebarPanel = "servers";

const dot = {
  Connected: "bg-status-2xx",
  "Auth needed": "bg-status-4xx",
  Disconnected: "bg-on-surface-variant",
  Idle: "bg-on-surface-variant",
};

const connect = async (server: McpServer) => {
  const result = await useConnections.getState().connect(server);
  if (!result.ok) showFailure(result.failure);
};

const disconnect = async (id: string) => {
  const result = await useConnections.getState().disconnect(id);
  if (!result.ok) showFailure(result.failure);
};

const approve = async (id: string, remember: boolean) => {
  const result = await useConnections.getState().approve(id, remember);
  if (!result.ok) showFailure(result.failure);
};

const remove = async (server: McpServer) => {
  const confirmed = await askConfirm({
    title: "Delete MCP server",
    message: `Disconnect and delete "${server.draft.name}" from this project?`,
    confirmLabel: "Delete",
    destructive: true,
  });
  if (!confirmed) return;
  const stopped = await useConnections.getState().disconnect(server.id);
  const result = stopped.ok ? await mcpCatalog.delete(server.projectId, server.id) : stopped;
  await refreshMcpServers(server.projectId);
  if (!result.ok) showFailure(result.failure);
};

/** The server list and the selected server. Port of `McpLabScreen`. */
export function McpLabScreen() {
  const projectId = useCurrentProject().data?.id;
  const query = useMcpServers();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<Editing | null>(null);
  const filterRef = useRef<HTMLInputElement>(null);
  const connections = useConnections((s) => s.connections);
  const ready = useConnections((s) => s.readyProjectId !== null && s.readyProjectId === projectId);
  const prefsLoaded = useLabPreferences((s) => s.loaded);
  const sidebarRatio = useLabPreferences((s) => s.prefs.sidebarRatio);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        filterRef.current?.focus();
        filterRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const servers = query.data ?? [];
  const selected = servers.find((s) => s.id === selectedId) ?? null;
  const shown = servers.filter((s) => s.draft.name.toLowerCase().includes(filter.toLowerCase()));
  /** A dialog opened in another project must not act on this one. */
  const open = editing !== null && editing.projectId === projectId ? editing : null;
  const waiting = Object.entries(connections).find(([, c]) => c.phase === "approval" && !c.busy);

  const edit = async (server: McpServer | null) => {
    if (projectId === undefined) return;
    let secrets: Record<string, string> = {};
    if (server && server.draft.secretKeys.length > 0) {
      const read = await readMcpSecrets(projectId, server.id);
      if (!read.ok) {
        showFailure(read.failure);
        return;
      }
      secrets = read.value;
    }
    setEditing({ projectId, server, secrets });
  };

  return (
    <div className="h-full">
      <Group
        key={prefsLoaded ? "ready" : "loading"}
        orientation="horizontal"
        onLayoutChanged={(layout) => {
          const ratio = (layout[sidebarPanel] ?? 0) / 100;
          if (ratio > 0 && Math.abs(ratio - sidebarRatio) > 0.002) {
            void useLabPreferences
              .getState()
              .update({ sidebarRatio: ratio })
              .then((saved) => {
                if (!saved.ok) showFailure(saved.failure);
              });
          }
        }}
      >
        <Panel id={sidebarPanel} defaultSize={`${sidebarRatio * 100}%`} minSize={240} maxSize="55%">
          <aside className="flex h-full flex-col gap-3 bg-surface-container p-4">
            <div className="flex items-center gap-2">
              <h1 className="min-w-0 flex-1 truncate font-medium">MCP servers</h1>
              <button
                type="button"
                aria-label="Refresh servers"
                title="Refresh servers"
                disabled={query.isFetching || projectId === undefined}
                onClick={() => projectId !== undefined && void refreshMcpServers(projectId)}
                className="rounded-full p-2 hover:bg-surface-high disabled:opacity-50"
              >
                <RefreshCw size={18} aria-hidden />
              </button>
            </div>
            <label className="relative block">
              <span className="sr-only">Filter servers</span>
              <Search size={16} aria-hidden className="absolute top-3 left-3 text-on-surface-variant" />
              <input
                ref={filterRef}
                value={filter}
                placeholder="Filter servers (Ctrl+K)"
                onChange={(e) => setFilter(e.target.value)}
                className={`${fieldClass} pl-9`}
              />
            </label>
            <button
              type="button"
              className={`${filledButtonClass} gap-2`}
              disabled={!ready || query.isPending}
              onClick={() => void edit(null)}
            >
              <Plus size={18} aria-hidden /> Add server
            </button>
            {query.isPending ? <p className="text-sm text-on-surface-variant">Loading servers…</p> : null}
            {query.isError ? (
              <div className="text-sm">
                <p>{failureMessage(query.error)}</p>
                <button type="button" className={textButtonClass} onClick={() => void query.refetch()}>
                  Retry
                </button>
              </div>
            ) : null}
            <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto">
              {shown.map((server) => {
                const label = connectionLabel(connections[server.id]);
                return (
                  <li key={server.id}>
                    <button
                      type="button"
                      title={server.draft.name}
                      aria-current={server.id === selected?.id}
                      onClick={() => setSelectedId(server.id)}
                      className={`flex w-full items-center gap-2 rounded-card px-3 py-2.5 text-left text-sm ${
                        server.id === selected?.id ? "bg-primary-container/55" : "hover:bg-surface-high"
                      }`}
                    >
                      <span
                        role="img"
                        aria-label={label === "Disconnected" ? "Idle" : label}
                        className={`h-2 w-2 shrink-0 rounded-full ${dot[label]}`}
                      />
                      <span className="min-w-0 flex-1 truncate">{server.draft.name}</span>
                      <span className="w-13 shrink-0 truncate text-center font-mono text-[11px]">
                        {server.draft.transport.toUpperCase()}
                      </span>
                    </button>
                  </li>
                );
              })}
              {shown.length === 0 && query.isSuccess ? (
                <li className="pt-6 text-center text-sm text-on-surface-variant">
                  {filter === "" ? "No servers yet" : "No matching servers"}
                </li>
              ) : null}
            </ul>
            <p className="truncate text-xs text-on-surface-variant">
              {servers.length} {servers.length === 1 ? "server" : "servers"}
            </p>
          </aside>
        </Panel>
        <Separator className="w-px bg-outline-variant" />
        <Panel id="details" minSize={400}>
          {selected ? (
            <ServerPanel
              key={selected.id}
              server={selected}
              connection={connections[selected.id]}
              ready={ready}
              onConnect={() => void connect(selected)}
              onDisconnect={() => void disconnect(selected.id)}
              onEdit={() => void edit(selected)}
              onDelete={() => void remove(selected)}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
              <Network size={40} aria-hidden className="text-on-surface-variant" />
              <h2 className="font-headline text-xl">Your MCP project</h2>
              <p className="text-sm text-on-surface-variant">
                Add a server or select one to review its connection settings.
              </p>
            </div>
          )}
        </Panel>
      </Group>
      {open === null ? null : (
        <ServerDialog
          projectId={open.projectId}
          server={open.server}
          secrets={open.secrets}
          onClose={(saved) => {
            setEditing(null);
            if (saved) setSelectedId(saved.id);
          }}
        />
      )}
      {waiting?.[1].approval ? (
        <ApprovalDialog
          key={waiting[1].token}
          approval={waiting[1].approval}
          onApprove={(remember) => void approve(waiting[0], remember)}
          onCancel={() => void disconnect(waiting[0])}
        />
      ) : null}
    </div>
  );
}
