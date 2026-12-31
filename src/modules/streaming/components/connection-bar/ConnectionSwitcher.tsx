import { ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useState } from "react";

import { menuContentClass, menuItemClass } from "../../../../components/menu";
import type { StreamConnection } from "../../services/models";
import { markOfSession, useStreamSessions } from "../../store/sessions";
import { StatusMark } from "../StatusMark";

interface Props {
  name: string;
  currentId: string;
  connections: StreamConnection[];
  onSelect: (id: string) => void;
}

/** The name opens the list of connections; typing a letter jumps in it. */
export function ConnectionSwitcher({ name, currentId, connections, onSelect }: Props) {
  const [open, setOpen] = useState(false);
  const sessions = useStreamSessions((s) => s.sessions);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <DropdownMenu.Root open={open} onOpenChange={setOpen}>
      <h1 className="min-w-0">
        <DropdownMenu.Trigger
          title="Switch connection (Ctrl+K)"
          className="state-layer flex h-7 max-w-full items-center gap-1 rounded-tag px-2 font-headline text-lg leading-6 font-medium"
        >
          <span className="truncate">{name}</span>
          <ChevronDown size={18} aria-hidden className="shrink-0 text-on-surface-variant" />
        </DropdownMenu.Trigger>
      </h1>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} className={menuContentClass}>
          {connections.length === 0 ? (
            <DropdownMenu.Label className="px-3 py-2 text-sm text-on-surface-variant">
              Nothing saved in this project yet.
            </DropdownMenu.Label>
          ) : null}
          {connections.map((c) => (
            <DropdownMenu.Item
              key={c.id}
              data-current={c.id === currentId}
              className={menuItemClass}
              onSelect={() => onSelect(c.id)}
            >
              <StatusMark state={markOfSession(sessions[c.id])} />
              <span className="max-w-80 truncate">{c.draft.name}</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
