import { useNavigate, useParams } from "@tanstack/react-router";

import { smallTextButtonClass } from "../../../components/buttons";
import { askConfirm, askName } from "../../../components/dialog/dialogs";
import { ErrorView, LoadingView } from "../../../components/StateView";
import { showFailure, useToasts } from "../../../components/toast/toast";
import { clearChats, deleteChats } from "../../../lib/ipc/llm";
import { failureMessage } from "../../../lib/query";
import type { Result } from "../../../lib/ipc/result";
import { useCanEdit, useCurrentProject } from "../../project/project";
import { AddressField } from "../components/home/AddressField";
import { ConnectionList } from "../components/home/ConnectionList";
import { PracticeCards } from "../components/home/PracticeCards";
import { statusLabel } from "../components/connection-bar/SessionStatus";
import { ProviderPicker } from "../components/llm/ProviderPicker";
import { ProtocolTabs } from "../components/ProtocolTabs";
import { paneClass } from "../components/styles";
import { connectionPath } from "../constants/paths";
import { llmProvider } from "../constants/llmProviders";
import { useStreamConnections } from "../hooks/useStreamConnections";
import { streamController } from "../services/controller";
import { newLlmDraft } from "../services/llm/draft";
import { emptyConnectionDraft, isAvailable, type StreamConnection, type StreamProtocol } from "../services/models";
import { openNew, openPractice } from "../services/openConnection";
import { closeSession, connect } from "../services/connect";
import { useStreamDrafts } from "../store/drafts";
import { allowModels, discardLlmChats } from "../store/chats";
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
  const chats = connection.protocol === "llm" ? " Its chats on this device are deleted too." : "";
  const confirmed = await askConfirm({
    title: "Delete connection",
    message: `Delete "${connection.draft.name}" from this project?${closing}${chats}`,
    confirmLabel: "Delete",
    destructive: true,
  });
  if (!confirmed) return;
  const result = await streamController.delete(connection);
  report(result);
  if (!result.ok) return;
  closeSession(connection.id);
  useStreamDrafts.getState().discard(connection.id);
  if (connection.protocol !== "llm") return;
  report(await deleteChats({ projectId: connection.projectId, connectionId: connection.id }));
}

async function removeAllChats(projectId: string) {
  const confirmed = await askConfirm({
    title: "Delete all chats",
    message: "Delete every chat of your account on this device? Connections stay.",
    confirmLabel: "Delete all",
    destructive: true,
  });
  if (!confirmed) return;
  const result = await clearChats(projectId);
  report(result);
  if (!result.ok) return;
  discardLlmChats();
  useToasts.getState().show("Chats deleted");
}

const homes = {
  sse: {
    title: "Read a stream",
    about: "One request, many events. Watch an AI answer grow, or see events the way your app would.",
  },
  websocket: {
    title: "Talk both ways",
    about: "Open a WebSocket or a Socket.IO connection as several users at once, and see who gets what.",
  },
  webrtc: {
    title: "Peer to peer",
    about: "Open WebRTC data channels, and see each step on the way to the other side when it does not work.",
  },
  llm: {
    title: "Chat with a model",
    about: "Pick an API, add your key and ask. See the answer as your users would, and every event behind it.",
  },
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
    <div className="flex h-full min-h-0 flex-col bg-stream-page">
      <ProtocolTabs current={protocol} />
      <div className="min-h-0 flex-1 px-2 pt-1 pb-2">
        <div className={`${paneClass} @container h-full overflow-y-auto`}>
          <div className="mx-auto flex w-full max-w-[55rem] flex-col gap-3 px-8 pt-9 pb-10 @max-[700px]:px-4 @max-[700px]:py-6">
            <header>
              <h1 className="font-headline text-[2.8125rem] leading-[3.25rem] tracking-tight text-balance @max-[700px]:text-headline-l">
                {homes[protocol].title}
              </h1>
              <p className="mt-2 max-w-[60ch] text-base text-on-surface-variant">{homes[protocol].about}</p>
            </header>
            {/* An address alone does not say WebRTC; it is entered in the connection. */}
            {protocol === "webrtc" || protocol === "llm" ? null : (
              <AddressField
                protocol={protocol}
                onOpen={(read) => projectId !== undefined && show(openNew(projectId, read.draft, read.protocol), read.protocol)}
              />
            )}
            {protocol === "llm" ? (
              <ProviderPicker
                disabled={projectId === undefined}
                onPick={(provider) => {
                  if (projectId === undefined) return;
                  const draft = newLlmDraft(emptyConnectionDraft(llmProvider(provider).name), provider);
                  const id = openNew(projectId, draft, "llm");
                  // Picking a provider is asking for its models, once there is a key.
                  if (draft.request.auth.type === "none") allowModels(id);
                  show(id);
                }}
              />
            ) : null}
            <PracticeCards
              protocol={protocol}
              onStart={(example) => {
                if (projectId === undefined) return;
                const id = openPractice(projectId, protocol, example);
                // A chat connects with each question, not once.
                if (protocol !== "llm") void connect(id);
                show(id);
              }}
            />
            {query.isPending ? <LoadingView label="Loading connections…" /> : null}
            {query.isError ? <ErrorView message={failureMessage(query.error)} onRetry={() => void query.refetch()} /> : null}
            {query.isSuccess ? (
              <ConnectionList
                connections={connections}
                canEdit={canEdit}
                markOf={(id) => markOfSession(sessions[id])}
                stateOf={(id) => statusLabel(sessions[id])}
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
            {protocol === "llm" && projectId !== undefined ? (
              <button type="button" className={`${smallTextButtonClass} self-start`} onClick={() => void removeAllChats(projectId)}>
                Delete all chats on this device
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
