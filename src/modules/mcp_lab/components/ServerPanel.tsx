import { Unlink } from "lucide-react";
import { useState } from "react";

import { filledButtonClass } from "../../../components/dialog/Dialog";
import { SegmentedControl } from "../../../components/SegmentedControl";
import { Switch } from "../../../components/Switch";
import { showFailure } from "../../../components/toast/toast";
import type { Connection } from "../store/connections";
import type { McpServer } from "../services/models";
import { useLabPreferences } from "../store/preferences";
import { ServerDetails } from "./ServerDetails";
import { PromptsView } from "./PromptsView";
import { MonitorView } from "./MonitorView";
import { ResourcesView } from "./ResourcesView";
import { ToolsView } from "./ToolsView";

interface Props {
  server: McpServer;
  connection: Connection | undefined;
  ready: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

type View = "settings" | "tools" | "prompts" | "resources" | "protocol" | "console" | "network";

/** The selected server: its settings, and its tools once connected. Port of `_details`. */
export function ServerPanel(props: Props) {
  const { server, connection, onDisconnect } = props;
  const [chosen, setChosen] = useState<View>("settings");
  const confirm = useLabPreferences((s) => s.prefs.confirmDestructiveTools);
  const pinned = useLabPreferences((s) => s.prefs.monitorPinned);
  const connected = connection?.phase === "connected";
  const advertised = (capability: string) => connected && connection.capabilities?.includes(capability) === true;
  // Once a session has opened, its traffic is kept until the next connect or disconnect.
  const monitored = connection !== undefined && connection.phase !== "opening" && connection.phase !== "approval";
  const transportView: "console" | "network" = server.draft.transport === "stdio" ? "console" : "network";
  const has: Record<View, boolean> = {
    settings: true,
    tools: advertised("tools"),
    prompts: advertised("prompts"),
    resources: advertised("resources"),
    protocol: monitored,
    console: monitored && transportView === "console",
    network: monitored && transportView === "network",
  };
  const view: View = has[chosen] ? chosen : "settings";

  const openResources = () => setChosen("resources");

  if (!(has.tools || has.prompts || has.resources || monitored) || connection === undefined) {
    return <ServerDetails {...props} />;
  }
  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 px-6 pt-4">
        {view === "settings" ? null : (
          <div className="flex items-center gap-3">
            <h2 className="min-w-0 flex-1 truncate font-headline text-title-l">{server.draft.name}</h2>
            <button
              type="button"
              className={filledButtonClass}
              disabled={connection.busy}
              onClick={onDisconnect}
            >
              <Unlink size={18} aria-hidden /> Disconnect
            </button>
          </div>
        )}
        <SegmentedControl
          label="View"
          value={view}
          options={[
            { value: "settings", label: "Settings" },
            ...(has.tools ? [{ value: "tools" as const, label: "Tools" }] : []),
            ...(has.prompts ? [{ value: "prompts" as const, label: "Prompts" }] : []),
            ...(has.resources ? [{ value: "resources" as const, label: "Resources" }] : []),
            ...(monitored ? [{ value: "protocol" as const, label: "Protocol" }] : []),
            ...(monitored
              ? [{ value: transportView, label: transportView === "console" ? "Console" : "Network" }]
              : []),
          ]}
          onChange={setChosen}
        />
        <Switch
          label="Confirm destructive tool calls"
          description="Server annotations are hints; review each marked call before sending."
          checked={confirm}
          onCheckedChange={(checked) =>
            void useLabPreferences
              .getState()
              .update({ confirmDestructiveTools: checked })
              .then((saved) => {
                if (!saved.ok) showFailure(saved.failure);
              })
          }
        />
      </div>
      <div className="min-h-0 flex-1">
        {view === "tools" ? (
          <ToolsView
            key={connection.token}
            serverId={server.id}
            connection={connection.token}
            onOpenResources={has.resources ? openResources : undefined}
          />
        ) : view === "prompts" ? (
          <PromptsView
            key={connection.token}
            serverId={server.id}
            connection={connection.token}
            onOpenResources={has.resources ? openResources : undefined}
          />
        ) : view === "resources" ? (
          <ResourcesView key={connection.token} serverId={server.id} connection={connection.token} />
        ) : view === "protocol" || view === "console" || view === "network" ? (
          <MonitorView
            key={`${connection.token}-${view}`}
            serverId={server.id}
            connection={connection}
            kind={view}
            pinned={pinned}
            onPinChanged={(value) =>
              void useLabPreferences
                .getState()
                .update({ monitorPinned: value })
                .then((saved) => {
                  if (!saved.ok) showFailure(saved.failure);
                })
            }
          />
        ) : (
          <ServerDetails {...props} />
        )}
      </div>
    </div>
  );
}
