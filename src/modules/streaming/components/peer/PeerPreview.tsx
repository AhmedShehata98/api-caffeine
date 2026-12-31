import { useState } from "react";

import type { StreamPeer, StreamRow } from "../../../../lib/ipc/stream";
import { useCall } from "../../hooks/useCall";
import { useCallPage } from "../../hooks/useCallPage";
import { callsOpenInBrowser } from "../../services/callPage/where";
import type { CallSettings } from "../../services/call/settings";
import { callTarget } from "../../services/callTarget";
import { isReliable } from "../../services/peer";
import { isOpen, type Session } from "../../store/sessions";
import { BrowserCallView } from "../call/BrowserCallView";
import { CallView } from "../call/CallView";
import { ConnectedButtonGroup } from "../ConnectedButtonGroup";
import { MessagesView } from "./MessagesView";
import { PadView } from "./PadView";

interface Props {
  connectionId: string;
  session: Session;
  peer: StreamPeer;
  /** As set up now; a call takes them when it starts. */
  callSettings: CallSettings;
  rows: StreamRow[];
  selected: number | null;
  onSelect: (sequence: number) => void;
}

/** What the channels carry: a conversation, or a drawing that may lose points. */
export function PeerPreview({ connectionId, session, peer, callSettings, rows, selected, onSelect }: Props) {
  const [view, setView] = useState<"messages" | "pad" | "call">("messages");
  const running = isOpen(session.status);
  const live = session.status.state === "live";
  // Above the tabs, so a call goes on while the channels are looked at.
  const { call, state } = useCall(connectionId, live);
  const inBrowser = callsOpenInBrowser();
  const page = useCallPage(connectionId, live);
  const channels = peer.channels.map((c) => ({ label: c.label, live: running && c.open }));
  // The first of each kind; with one kind only, the first channel serves both.
  const reliable = Math.max(0, peer.channels.findIndex(isReliable));
  const lossy = peer.channels.findIndex((c) => !isReliable(c));
  const pad = lossy === -1 ? reliable : lossy;
  const chosen = peer.channels[pad];

  return (
    <section aria-label="Preview" className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 px-3 pt-3 pb-2">
        <ConnectedButtonGroup
          label="Preview"
          value={view}
          options={[
            { value: "messages", label: "Messages" },
            { value: "pad", label: "Shared pad" },
            { value: "call", label: "Call" },
          ]}
          onChange={setView}
        />
      </div>
      <div className="min-h-0 flex-1">
        {view === "call" && inBrowser ? (
          <BrowserCallView
            page={page}
            live={live}
            onOpen={(browse) =>
              page.open({ draft: session.applied, projectId: session.projectId, settings: callSettings, browse })
            }
          />
        ) : view === "call" ? (
          <CallView
            call={call}
            state={state}
            live={live}
            signaling={session.applied.peer?.signaling ?? "practice"}
            onStart={() => void call.start(callTarget(connectionId, session.projectId, session.applied), callSettings)}
          />
        ) : view === "messages" ? (
          <MessagesView
            connectionId={connectionId}
            channels={channels}
            channel={reliable}
            rows={rows}
            startedAt={session.startedAt}
            selected={selected}
            onSelect={onSelect}
          />
        ) : (
          <PadView
            connectionId={connectionId}
            channel={pad}
            name={chosen?.label ?? "channel"}
            reliable={chosen !== undefined && isReliable(chosen)}
            rows={rows.filter((row) => row.participant === pad)}
            live={channels[pad]?.live ?? false}
          />
        )}
      </div>
    </section>
  );
}
