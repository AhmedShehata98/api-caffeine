import { useNavigate } from "@tanstack/react-router";
import { BotMessageSquare, Cable, Plus, Radio, Waypoints } from "lucide-react";

import { useCurrentProject } from "../../project/project";
import { connectionPath } from "../constants/paths";
import { availableProtocols, protocolLabels } from "../services/models";
import { openNew } from "../services/openConnection";
import { isOpen, useStreamSessions } from "../store/sessions";
import { showTab, useStreamView } from "../store/view";
import { smallTonalButtonClass } from "./styles";

type Protocol = (typeof availableProtocols)[number];

const icons: Record<Protocol, typeof Radio> = { sse: Radio, websocket: Cable, webrtc: Waypoints, llm: BotMessageSquare };

/**
 * The protocols of the section, and a way to a blank connection. Another tab returns to what was
 * open there; the one already shown goes to its home.
 */
export function ProtocolTabs({ current }: { current: Protocol }) {
  const navigate = useNavigate();
  const sessions = useStreamSessions((s) => s.sessions);
  const lastIds = useStreamView((s) => s.lastIds);
  const projectId = useCurrentProject().data?.id;

  const show = (protocol: Protocol, connectionId: string) =>
    void navigate({ to: connectionPath, params: { protocol, connectionId } });

  const go = (protocol: Protocol) => {
    const connectionId = protocol === current ? undefined : lastIds[protocol];
    if (connectionId !== undefined) {
      showTab(protocol, connectionId);
      show(protocol, connectionId);
      return;
    }
    showTab(protocol, null);
    void navigate({ to: "/streaming/$protocol", params: { protocol } });
  };

  return (
    <div className="flex h-12 shrink-0 items-center gap-2 pr-3 pl-2">
      <nav aria-label="Protocols" className="scrollbar-none flex h-full min-w-0 flex-1 overflow-x-auto">
        {availableProtocols.map((protocol) => {
          const live = Object.values(sessions).filter((s) => s.protocol === protocol && isOpen(s.status)).length;
          const Icon = icons[protocol];
          return (
            <button
              key={protocol}
              type="button"
              aria-current={protocol === current ? "page" : undefined}
              className="state-layer relative inline-flex shrink-0 items-center gap-2 rounded-xl px-4 text-title-s whitespace-nowrap text-on-surface-variant -outline-offset-3 aria-[current=page]:text-on-surface aria-[current=page]:after:absolute aria-[current=page]:after:inset-x-4 aria-[current=page]:after:bottom-0 aria-[current=page]:after:h-[3px] aria-[current=page]:after:rounded-t-full aria-[current=page]:after:bg-primary aria-[current=page]:[&>svg]:text-primary"
              onClick={() => go(protocol)}
            >
              <Icon size={18} aria-hidden />
              {protocolLabels[protocol]}
              {live > 0 ? (
                <span className="rounded-full bg-status-2xx/16 px-1.5 text-label-s text-status-2xx">{live} live</span>
              ) : null}
            </button>
          );
        })}
      </nav>
      <button
        type="button"
        className={smallTonalButtonClass}
        disabled={projectId === undefined}
        onClick={() => projectId !== undefined && show(current, openNew(projectId, undefined, current))}
      >
        <Plus size={16} aria-hidden /> New connection
      </button>
    </div>
  );
}
