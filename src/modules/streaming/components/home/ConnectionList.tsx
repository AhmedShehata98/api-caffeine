import { Copy, EllipsisVertical, Pencil, Search, Trash2 } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";

import { fieldClass } from "../../../../components/forms";
import { IconButton } from "../../../../components/IconButton";
import { listRowClass } from "../../../../components/list";
import { menuContentClass, menuDangerClass, menuItemClass } from "../../../../components/menu";
import { viewerTooltip } from "../../../project/project";
import type { StreamConnection } from "../../services/models";
import { StatusMark, type StreamMark } from "../StatusMark";

interface Props {
  connections: StreamConnection[];
  canEdit: boolean;
  markOf: (id: string) => StreamMark;
  onOpen: (connection: StreamConnection) => void;
  onRename: (connection: StreamConnection) => void;
  onDuplicate: (connection: StreamConnection) => void;
  onDelete: (connection: StreamConnection) => void;
}

const kindLabels = { sse: "SSE", websocket: "WebSocket", webrtc: "WebRTC" };

export function ConnectionList({ connections, canEdit, markOf, onOpen, onRename, onDuplicate, onDelete }: Props) {
  const [filter, setFilter] = useState("");
  const needle = filter.trim().toLowerCase();
  const shown = connections.filter((c) => `${c.draft.name} ${c.draft.request.url}`.toLowerCase().includes(needle));

  return (
    <section aria-labelledby="connections-heading" className="flex w-full flex-col gap-2">
      <h2 id="connections-heading" className="text-title-s">
        Your connections
      </h2>
      {connections.length === 0 ? (
        <p className="text-sm text-on-surface-variant">Nothing saved in this project yet.</p>
      ) : (
        <>
          <label className="relative block">
            <span className="sr-only">Filter connections</span>
            <Search size={16} aria-hidden className="absolute top-3 left-3 text-on-surface-variant" />
            <input
              value={filter}
              placeholder="Filter connections"
              onChange={(e) => setFilter(e.target.value)}
              className={`${fieldClass} pl-9`}
            />
          </label>
          <ul className="flex flex-col gap-1">
            {shown.map((connection) => (
              <li key={connection.id} className="flex items-center gap-1">
                <button
                  type="button"
                  title={connection.draft.name}
                  onClick={() => onOpen(connection)}
                  className={`${listRowClass} min-w-0 flex-1 gap-3 px-3! text-left text-sm focus-visible:-outline-offset-2`}
                >
                  <StatusMark state={markOf(connection.id)} />
                  <span className="w-48 shrink-0 truncate">{connection.draft.name}</span>
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-on-surface-variant">
                    {connection.draft.request.url}
                  </span>
                  <span className="shrink-0 font-mono text-xs">{kindLabels[connection.protocol]}</span>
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
              </li>
            ))}
            {shown.length === 0 ? <li className="py-4 text-sm text-on-surface-variant">No matching connections</li> : null}
          </ul>
        </>
      )}
    </section>
  );
}
