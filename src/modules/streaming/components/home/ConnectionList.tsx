import { Copy, EllipsisVertical, Pencil, Search, Trash2 } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";

import { IconButton } from "../../../../components/IconButton";
import { menuContentClass, menuDangerClass, menuItemClass } from "../../../../components/menu";
import { viewerTooltip } from "../../../project/project";
import { protocolLabels, type StreamConnection, type StreamMark } from "../../services/models";
import { StatusMark } from "../StatusMark";
import { pillClass, segmentedListClass } from "../styles";

interface Props {
  connections: StreamConnection[];
  canEdit: boolean;
  markOf: (id: string) => StreamMark;
  /** Where the connection stands, in words. */
  stateOf: (id: string) => string;
  onOpen: (connection: StreamConnection) => void;
  onRename: (connection: StreamConnection) => void;
  onDuplicate: (connection: StreamConnection) => void;
  onDelete: (connection: StreamConnection) => void;
}

const stateTone: Record<StreamMark, string> = {
  idle: "text-on-surface-variant",
  connecting: "text-status-3xx",
  live: "text-status-2xx",
  reconnecting: "text-status-4xx",
  failed: "text-status-5xx",
};

/** What kind of connection it is: the method for SSE, else the protocol it speaks. */
const kindOf = (connection: StreamConnection): string => {
  if (connection.protocol === "sse") return connection.draft.request.method;
  return connection.draft.socketio ? "Socket.IO" : protocolLabels[connection.protocol];
};

export function ConnectionList({ connections, canEdit, markOf, stateOf, onOpen, onRename, onDuplicate, onDelete }: Props) {
  const [filter, setFilter] = useState("");
  const needle = filter.trim().toLowerCase();
  const shown = connections.filter((c) => `${c.draft.name} ${c.draft.request.url}`.toLowerCase().includes(needle));

  return (
    <section aria-labelledby="connections-heading" className="mt-3 flex w-full flex-col gap-3">
      <h2 id="connections-heading" className="text-title-m font-semibold">
        Your connections
      </h2>
      {connections.length === 0 ? (
        <p className="text-sm text-on-surface-variant">Nothing saved in this project yet.</p>
      ) : (
        <>
          <label className={`${pillClass} h-10 gap-2 px-4`}>
            <span className="sr-only">Filter connections</span>
            <Search size={16} aria-hidden className="shrink-0 text-on-surface-variant" />
            <input
              value={filter}
              placeholder="Filter connections"
              onChange={(e) => setFilter(e.target.value)}
              className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-on-surface-variant"
            />
          </label>
          <ul className={segmentedListClass}>
            {shown.map((connection) => {
              const mark = markOf(connection.id);
              return (
                <li key={connection.id}>
                  <div className="flex items-center gap-1 pr-2">
                    <button
                      type="button"
                      title={connection.draft.name}
                      onClick={() => onOpen(connection)}
                      className="state-layer flex min-h-14 min-w-0 flex-1 items-center gap-3.5 rounded-[inherit] py-2 pr-2 pl-4 text-left -outline-offset-2"
                    >
                      <StatusMark state={mark} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate text-sm font-semibold">{connection.draft.name}</span>
                        <span className="truncate font-mono text-xs text-on-surface-variant">
                          {connection.draft.request.url}
                        </span>
                      </span>
                      <span className="shrink-0 rounded-tag bg-stream-top px-2 py-1 text-xs font-semibold">
                        {kindOf(connection)}
                      </span>
                      <span className={`w-26 shrink-0 truncate text-right text-xs @max-[700px]:hidden ${stateTone[mark]}`}>
                        {stateOf(connection.id)}
                      </span>
                    </button>
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger asChild>
                    <IconButton
                      icon={EllipsisVertical}
                      label={`Actions for ${connection.draft.name}`}
                      tooltip={canEdit ? "Actions" : viewerTooltip}
                      size="dense"
                      disabled={!canEdit}
                    />
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content align="end" sideOffset={4} className={menuContentClass}>
                      <DropdownMenu.Item
                        className={menuItemClass}
                        disabled={!connection.editable}
                        onSelect={() => onRename(connection)}
                      >
                        <Pencil size={18} aria-hidden /> Rename
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        className={menuItemClass}
                        disabled={!connection.editable}
                        onSelect={() => onDuplicate(connection)}
                      >
                        <Copy size={18} aria-hidden /> Duplicate
                      </DropdownMenu.Item>
                      <DropdownMenu.Item
                        className={`${menuItemClass} ${menuDangerClass}`}
                        onSelect={() => onDelete(connection)}
                      >
                        <Trash2 size={18} aria-hidden /> Delete
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
                  </div>
                </li>
              );
            })}
            {shown.length === 0 ? (
              <li>
                <p className="px-4 py-4 text-sm text-on-surface-variant">No matching connections</p>
              </li>
            ) : null}
          </ul>
        </>
      )}
    </section>
  );
}
