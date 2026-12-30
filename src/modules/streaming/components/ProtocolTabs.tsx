import { useNavigate } from "@tanstack/react-router";

import { tabClass, tabListClass } from "../../../components/tabs";
import { connectionPath } from "../constants/paths";
import { availableProtocols, protocolLabels } from "../services/models";
import { isOpen, useStreamSessions } from "../store/sessions";
import { showTab, useStreamView } from "../store/view";

/**
 * The protocols of the section. Another tab returns to what was open there;
 * the one already shown goes to its home.
 */
export function ProtocolTabs({ current }: { current: (typeof availableProtocols)[number] }) {
  const navigate = useNavigate();
  const sessions = useStreamSessions((s) => s.sessions);
  const lastIds = useStreamView((s) => s.lastIds);

  const go = (protocol: (typeof availableProtocols)[number]) => {
    const connectionId = protocol === current ? undefined : lastIds[protocol];
    if (connectionId !== undefined) {
      showTab(protocol, connectionId);
      void navigate({ to: connectionPath, params: { protocol, connectionId } });
      return;
    }
    showTab(protocol, null);
    void navigate({ to: "/streaming/$protocol", params: { protocol } });
  };

  return (
    <nav aria-label="Protocols" className={`${tabListClass} px-2`}>
      {availableProtocols.map((protocol) => {
        const live = Object.values(sessions).filter((s) => s.protocol === protocol && isOpen(s.status)).length;
        return (
          <button
            key={protocol}
            type="button"
            aria-current={protocol === current ? "page" : undefined}
            data-state={protocol === current ? "active" : "inactive"}
            className={tabClass}
            onClick={() => go(protocol)}
          >
            {protocolLabels[protocol]}
            {live > 0 ? <span className="text-xs text-on-surface-variant">{live} live</span> : null}
          </button>
        );
      })}
    </nav>
  );
}
