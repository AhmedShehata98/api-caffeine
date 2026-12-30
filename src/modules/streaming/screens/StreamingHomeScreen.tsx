import { useNavigate, useParams } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { outlinedButtonClass } from "../../../components/buttons";
import { askConfirm, askName } from "../../../components/dialog/dialogs";
import { ErrorView, LoadingView } from "../../../components/StateView";
import { showFailure } from "../../../components/toast/toast";
import { failureMessage } from "../../../lib/query";
import type { Result } from "../../../lib/ipc/result";
import { useCanEdit, useCurrentProject } from "../../project/project";
import { AddressField } from "../components/home/AddressField";
import { ConnectionList } from "../components/home/ConnectionList";
import { PracticeCards } from "../components/home/PracticeCards";
import { ProtocolTabs } from "../components/ProtocolTabs";
import { connectionPath } from "../constants/paths";
import { useStreamConnections } from "../hooks/useStreamConnections";
import { streamController } from "../services/controller";
import { isAvailable, type StreamConnection, type StreamProtocol } from "../services/models";
import { openNew, openPractice } from "../services/openConnection";
import { closeSession, connect } from "../services/connect";
import { useStreamDrafts } from "../store/drafts";
import { isOpen, markOfSession, useStreamSessions } from "../store/sessions";

const report = (result: Result<unknown>) => {
  if (!result.ok) showFailure(result.failure);
};

async function rename(connection: StreamConnection) {
  const name = await askName({ title: "Rename connection", confirmLabel: "Rename", initialValue: connection.draft.name });
  if (name === null) return;
  const result = await streamController.rename(connection, name);
  report(result);
  // An open copy would otherwise keep the old name and report a conflict on its next save.
  if (result.ok) useStreamDrafts.getState().discard(connection.id);
}

async function remove(connection: StreamConnection) {
  const session = useStreamSessions.getState().sessions[connection.id];
  const closing = session && isOpen(session.status) ? " The open connection will be closed." : "";
  const confirmed = await askConfirm({
    title: "Delete connection",
    message: `Delete "${connection.draft.name}" from this project?${closing}`,
    confirmLabel: "Delete",
    destructive: true,
  });
  if (!confirmed) return;
  const result = await streamController.delete(connection);
  report(result);
  if (!result.ok) return;
  closeSession(connection.id);
  useStreamDrafts.getState().discard(connection.id);
}

const homes = {
  sse: { title: "Server-sent events", about: "Connect to an event stream and see every message as it came." },
  websocket: { title: "WebSocket", about: "Open a socket, send messages and see everything that goes both ways." },
};

/** The home of a protocol: open an address, or one of the saved connections. */
export function StreamingHomeScreen() {
  const navigate = useNavigate();
  const { protocol: routeProtocol } = useParams({ strict: false });
  const protocol = isAvailable(routeProtocol) ? routeProtocol : "sse";
  const projectId = useCurrentProject().data?.id;
  const canEdit = useCanEdit();
  const query = useStreamConnections();
  const sessions = useStreamSessions((s) => s.sessions);
  const all = query.data ?? [];
  const connections = all.filter((c) => c.protocol === protocol);

  const show = (connectionId: string, under: StreamProtocol = protocol) =>
    void navigate({ to: connectionPath, params: { protocol: under, connectionId } });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ProtocolTabs current={protocol} />
      <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6">
        <header className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="font-headline text-headline-s">{homes[protocol].title}</h1>
            <p className="text-sm text-on-surface-variant">{homes[protocol].about}</p>
          </div>
          <button
            type="button"
            className={outlinedButtonClass}
            disabled={projectId === undefined}
            onClick={() => projectId !== undefined && show(openNew(projectId, undefined, protocol))}
          >
            <Plus size={18} aria-hidden /> New connection
          </button>
        </header>
        <AddressField
          protocol={protocol}
          onOpen={(read) => projectId !== undefined && show(openNew(projectId, read.draft, read.protocol), read.protocol)}
        />
        {protocol === "sse" ? (
          <PracticeCards
            onStart={(example) => {
              if (projectId === undefined) return;
              const id = openPractice(projectId, example);
              void connect(id);
              show(id);
            }}
          />
        ) : null}
        {query.isPending ? <LoadingView label="Loading connections…" /> : null}
        {query.isError ? <ErrorView message={failureMessage(query.error)} onRetry={() => void query.refetch()} /> : null}
        {query.isSuccess ? (
          <ConnectionList
            connections={connections}
            canEdit={canEdit}
            markOf={(id) => markOfSession(sessions[id])}
            onOpen={(c) => show(c.id)}
            onRename={(c) => void rename(c)}
            onDuplicate={(c) =>
              void streamController
                .duplicate(c, all.map((x) => x.draft.name))
                .then(report)
            }
            onDelete={(c) => void remove(c)}
          />
        ) : null}
      </div>
      </div>
    </div>
  );
}
