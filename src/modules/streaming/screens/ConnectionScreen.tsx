import { useNavigate, useParams } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";

import { filledButtonClass, outlinedButtonClass, smallTextButtonClass } from "../../../components/buttons";
import { NoticeBanner } from "../../../components/NoticeBanner";
import { separatorClass } from "../../../components/separator";
import { ErrorView, LoadingView } from "../../../components/StateView";
import { useToasts } from "../../../components/toast/toast";
import { failureMessage } from "../../../lib/query";
import { useCanEdit, useCurrentProject, viewerTooltip } from "../../project/project";
import { CloseMenu } from "../components/connection-bar/CloseMenu";
import { ConnectionBar } from "../components/connection-bar/ConnectionBar";
import { ParticipantBar } from "../components/connection-bar/ParticipantBar";
import { ConnectionSwitcher } from "../components/connection-bar/ConnectionSwitcher";
import { Rewind } from "../components/connection-bar/Rewind";
import { SessionStatus, statusLabel } from "../components/connection-bar/SessionStatus";
import { ChatPreview } from "../components/previews/ChatPreview";
import { PreviewPane, shownPreview } from "../components/previews/PreviewPane";
import { ProblemView } from "../components/previews/ProblemView";
import { ReadyView } from "../components/previews/ReadyView";
import { ProtocolTabs } from "../components/ProtocolTabs";
import { ConnectedButtonGroup } from "../components/ConnectedButtonGroup";
import { FieldsPanel } from "../components/setup/FieldsPanel";
import { SetupPanel } from "../components/setup/SetupPanel";
import { SendBar } from "../components/traffic/SendBar";
import { TrafficView, type TrafficTab } from "../components/traffic/TrafficView";
import { connectionPath } from "../constants/paths";
import { useStreamConnections } from "../hooks/useStreamConnections";
import { connect, disconnect } from "../services/connect";
import { applyMapping } from "../services/mapping";
import { connectionDraftsEqual, isAvailable, mappingsEqual, participantName, toSocketIo } from "../services/models";
import { openSaved } from "../services/openConnection";
import { addMessage, connectedPart } from "../services/savedMessages";
import { problemText, type ProblemAction } from "../services/problemText";
import { saveConnection } from "../services/saveFlow";
import { rowsAt } from "../services/timeline";
import { isUnsaved, useStreamDrafts } from "../store/drafts";
import { isOpen, useStreamSessions } from "../store/sessions";
import { pullRows, useStreamTraffic } from "../store/traffic";
import { showTab } from "../store/view";

/** Below this width the screen shows one pane. */
const twoPanes = 860;

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((element: HTMLDivElement | null) => {
    observer.current?.disconnect();
    if (!element || typeof ResizeObserver === "undefined") return;
    observer.current = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0;
      if (width > 0) setNarrow(width < twoPanes);
    });
    observer.current.observe(element);
  }, []);
  return { ref, narrow };
}

/** One connection: its address, what it will do or what arrived, and its setup. */
export function ConnectionScreen() {
  const navigate = useNavigate();
  const { connectionId: routeId, protocol: routeProtocol } = useParams({ strict: false });
  // The router drops the params before this screen has left, so the last id is held.
  const [id, setId] = useState(routeId ?? "");
  if (routeId !== undefined && routeId !== id) setId(routeId);

  const projectId = useCurrentProject().data?.id;
  const canEdit = useCanEdit();
  const query = useStreamConnections();
  const entry = useStreamDrafts((s) => s.open[id]);
  const open = entry?.projectId === projectId ? entry : undefined;
  const listed = query.data?.find((c) => c.id === id);
  const session = useStreamSessions((s) => s.sessions[id]);
  const known = open?.protocol ?? listed?.protocol ?? routeProtocol;
  const protocol = isAvailable(known) ? known : "sse";
  const webSocket = protocol === "websocket";
  const { ref, narrow } = useNarrow();
  /** Setup beside the messages, or in place of the other pane when there is room for one. */
  const [setupShown, setSetupShown] = useState(false);
  const [revealAuth, setRevealAuth] = useState(0);
  const [fieldsShown, setFieldsShown] = useState(false);
  /** Which side a narrow window shows, once there are messages. */
  const [pane, setPane] = useState<"preview" | "traffic">("preview");
  const [tab, setTab] = useState<TrafficTab>("flow");
  /** The chosen message, the same in the preview and the traffic. */
  const [selection, setSelection] = useState<{ session: number; sequence: number } | null>(null);
  /** The moment of the stream being looked at, when not the newest. */
  const [rewind, setRewind] = useState<{ session: number; moment: number } | null>(null);
  const rows = useStreamTraffic((s) => s.traffic[id]);
  const number = session?.number ?? null;
  const head = session?.head ?? 0;
  const loaded = query.isSuccess;

  const home = () => {
    showTab(protocol, null);
    void navigate({ to: "/streaming/$protocol", params: { protocol } });
  };

  useEffect(() => {
    if (open) showTab(protocol, id);
  }, [open, id, protocol]);

  const unsaved = open ? isUnsaved(open) : false;
  // Opens a saved connection, and takes a teammate's newer version while nothing was edited.
  const outdated = listed && (!open || (!unsaved && open.saved !== null && listed.version > open.saved.version));
  useEffect(() => {
    if (outdated && listed) void openSaved(listed);
  }, [outdated, listed]);

  const gone = loaded && !listed && (!open || open.saved !== null);
  useEffect(() => {
    if (!gone || routeId === undefined) return;
    if (open) {
      useStreamDrafts.getState().discard(id);
      useToasts.getState().show("This connection was deleted");
    }
    showTab(protocol, null);
    void navigate({ to: "/streaming/$protocol", params: { protocol } });
  }, [gone, routeId, open, id, protocol, navigate]);

  const editable = open?.saved?.editable ?? true;
  const saveBlocked = !canEdit
    ? viewerTooltip
    : editable
      ? null
      : "Saved by a newer version of the app. Update to change it.";

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (saveBlocked === null) void saveConnection(id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id, saveBlocked]);

  // Rows are pulled here, so the preview has them when the traffic is hidden.
  useEffect(() => {
    if (number !== null) void pullRows(id, number);
  }, [id, number, head]);

  // The messages already kept are read again when the fields change.
  const mapping = open?.draft.mapping;
  const stale = session && mapping && number !== null && !mappingsEqual(mapping, session.applied.mapping);
  useEffect(() => {
    if (stale) void applyMapping(id);
  }, [stale, id, mapping]);

  const running = session !== undefined && isOpen(session.status);
  const canConnect = open !== undefined && open.draft.request.url.trim() !== "";
  const toggle = useCallback(() => {
    if (running) void disconnect(id);
    else if (canConnect) void connect(id);
  }, [running, canConnect, id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key === "Enter") {
        event.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);

  if (!open) {
    if (query.isError) return <ErrorView message={failureMessage(query.error)} onRetry={() => void query.refetch()} />;
    return <LoadingView label="Opening the connection…" />;
  }

  const edit = (change: Parameters<ReturnType<typeof useStreamDrafts.getState>["edit"]>[1]) =>
    useStreamDrafts.getState().edit(id, change);

  const problem =
    session && (session.status.state === "failed" || session.status.state === "lost" || session.status.state === "reconnecting")
      ? session.status.problem
      : null;
  /** Messages are worth showing once there is a session, unless it never got anywhere. */
  const traffic =
    session && session.number !== null && (session.head > 0 || session.status.state === "live") ? session : null;
  const changed = running && !connectionDraftsEqual(connectedPart(open.draft), connectedPart(session.applied));

  const act = (action: ProblemAction) => {
    if (action === "connect") void connect(id);
    else if (action === "openEnvironments") void navigate({ to: "/environments" });
    else if (action === "openSettings") void navigate({ to: "/settings" });
    else if (action === "switchToSocketIo") {
      edit(toSocketIo);
      void connect(id);
    }
    else if (action === "openAuth") {
      setSetupShown(true);
      setRevealAuth((n) => n + 1);
    } else document.querySelector<HTMLElement>('[aria-label="Stream address"]')?.focus();
  };

  const setup = (
    <SetupPanel key={id} protocol={protocol} draft={open.draft} missing={open.missing} revealAuth={revealAuth} onChange={edit} />
  );
  const sessionNumber = traffic?.number ?? 0;
  /** Those of the session, which the draft may no longer match. */
  const participants = (session?.applied ?? open.draft).participants;
  const names = participants.map(participantName);
  const people = names.length > 1 ? names : [];
  const senders = (names.length > 1 ? names : ["You"]).map((name, i) => ({
    name,
    live: session?.statuses[i]?.state === "live",
  }));
  const allRows = rows?.session === sessionNumber ? rows.rows : [];
  const moment = rewind?.session === sessionNumber ? rewind.moment : null;
  // The preview and the lists take the cut rows, so none of them knows about rewind.
  const shownRows = rowsAt(allRows, moment);
  const selected = selection?.session === sessionNumber ? selection.sequence : null;
  const select = (sequence: number | null) => setSelection(sequence === null ? null : { session: sessionNumber, sequence });
  const over = moment === null && session !== undefined && (session.status.state === "closed" || session.status.state === "lost");

  const preview = traffic && session ? (
    <PreviewPane
      rows={shownRows}
      mapping={open.draft.mapping}
      selected={selected}
      over={over}
      {...(webSocket
        ? {
            chat: (
              <ChatPreview
                key={`${id}/${sessionNumber}`}
                connectionId={id}
                rows={shownRows}
                session={session}
                names={people}
                selected={selected}
                onSelect={select}
              />
            ),
          }
        : {})}
      onKind={(kind) => edit((d) => ({ ...d, mapping: { ...d.mapping, preview: kind } }))}
      onSelect={select}
      onFields={() => {
        setFieldsShown(true);
        setSetupShown(false);
        setPane("traffic");
      }}
      onShowRaw={() => {
        setTab("raw");
        setFieldsShown(false);
        setSetupShown(false);
        setPane("traffic");
      }}
    />
  ) : null;
  const trafficView = traffic ? (
    <TrafficView
      key={`${id}/${sessionNumber}`}
      connectionId={id}
      session={sessionNumber}
      head={traffic.head}
      moment={moment}
      request={webSocket ? traffic.applied.request.url : `${traffic.applied.request.method} ${traffic.applied.request.url}`}
      noun={webSocket ? "messages" : "chunks"}
      people={webSocket ? people : []}
      {...(webSocket ? { onSaveMessage: (format, text) => void addMessage(id, format, text) } : {})}
      tab={tab}
      onTab={setTab}
      selected={selected}
      onSelect={select}
    />
  ) : null;
  const main = traffic ? (
    <div className="flex h-full min-h-0 flex-col">
      {problem ? (
        <div className="p-2">
          <NoticeBanner tone="warning" message={`${problemText(problem).title}. ${problem.message}`} />
        </div>
      ) : null}
      <div className="min-h-0 flex-1">{preview}</div>
    </div>
  ) : problem ? (
    <ProblemView problem={problem} onAction={act} />
  ) : (
    <ReadyView protocol={protocol} draft={open.draft} />
  );
  const side = !traffic ? (
    setup
  ) : fieldsShown ? (
    <FieldsPanel
      key={id}
      kind={shownPreview(open.draft.mapping, shownRows, webSocket)}
      mapping={open.draft.mapping}
      connectionId={id}
      session={sessionNumber}
      head={traffic.head}
      onChange={(next) => edit((d) => ({ ...d, mapping: next }))}
      onClose={() => setFieldsShown(false)}
    />
  ) : setupShown ? (
    setup
  ) : (
    trafficView
  );
  // Before anything arrives the setup is beside the preview; a narrow window shows one.
  const paged = traffic !== null;
  const showMain = !narrow || (paged ? pane === "preview" : !setupShown);
  const showSide = paged ? !narrow || pane === "traffic" : !narrow || setupShown;
  // The chat windows carry each participant's status and buttons.
  const chatShown = webSocket && traffic !== null && showMain && shownPreview(open.draft.mapping, shownRows, true) === "chat";

  return (
    <div ref={ref} className="flex h-full min-h-0 flex-col">
      <ProtocolTabs current={protocol} />
      <ConnectionBar
        wave={
          traffic ? (
            <Rewind
              rows={allRows}
              startedAt={traffic.startedAt}
              lastAt={traffic.lastAt}
              running={running}
              moment={moment}
              onMoment={(next) => setRewind(next === null ? null : { session: sessionNumber, moment: next })}
            />
          ) : null
        }
        draft={open.draft}
        unsaved={unsaved}
        saveBlocked={saveBlocked}
        switcher={
          <ConnectionSwitcher
            name={open.draft.name}
            currentId={id}
            connections={query.data ?? []}
            onSelect={(connectionId) => {
              const next = query.data?.find((c) => c.id === connectionId)?.protocol ?? protocol;
              void navigate({ to: connectionPath, params: { protocol: next, connectionId } });
            }}
          />
        }
        protocol={protocol}
        onChange={edit}
        onSave={() => void saveConnection(id)}
        onBack={home}
        onSubmit={() => {
          if (!running && canConnect) void connect(id);
        }}
        status={
          <div className="flex items-center gap-2">
            <SessionStatus session={session} />
            <div className="ml-auto flex shrink-0 items-center gap-1">
              {changed ? (
                <button type="button" className={smallTextButtonClass} onClick={() => void connect(id)}>
                  Reconnect to apply
                </button>
              ) : null}
              {paged && narrow ? (
                <ConnectedButtonGroup
                  label="Pane"
                  value={pane}
                  options={[
                    { value: "preview", label: "Preview" },
                    { value: "traffic", label: "Traffic" },
                  ]}
                  onChange={setPane}
                />
              ) : null}
              {traffic !== null || narrow ? (
                <button
                  type="button"
                  aria-pressed={setupShown}
                  className={smallTextButtonClass}
                  onClick={() => {
                    setSetupShown(!setupShown);
                    setFieldsShown(false);
                    setPane(setupShown ? "preview" : "traffic");
                  }}
                >
                  Set up
                </button>
              ) : null}
            </div>
          </div>
        }
      >
        <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          title={`${running ? "Disconnect" : "Connect"} (Ctrl+Enter)`}
          className={running ? outlinedButtonClass : filledButtonClass}
          disabled={!running && !canConnect}
          onClick={toggle}
        >
          {running
            ? session.status.state === "connecting"
              ? "Cancel"
              : "Disconnect"
            : session
              ? "Connect again"
              : "Connect"}
        </button>
        {webSocket && session?.status.state === "live" ? <CloseMenu
            connectionId={id}
            socketIo={session.applied.socketio !== null}
            people={people.length > 0 ? senders : []}
          /> : null}
        </div>
      </ConnectionBar>
      {webSocket && session && session.number !== null && people.length > 0 && !chatShown ? (
        <ParticipantBar connectionId={id} names={names} session={session} />
      ) : null}
      {/* Only changes of state are read out, never messages. */}
      <p role="status" className="sr-only">
        {session ? statusLabel(session) : ""}
      </p>
      <Group orientation="horizontal" className="min-h-0 flex-1">
        {showMain ? (
          <Panel id="preview" minSize={320}>
            {main}
          </Panel>
        ) : null}
        {showMain && showSide ? <Separator aria-label="Resize panes" className={`${separatorClass} w-1`} /> : null}
        {showSide ? (
          <Panel id="side" defaultSize={narrow ? "100%" : "45%"} minSize={320}>
            {side}
          </Panel>
        ) : null}
      </Group>
      {webSocket ? <SendBar
          key={id}
          connectionId={id}
          messages={open.draft.messages}
          people={senders}
          socketIo={(running ? session.applied : open.draft).socketio !== null}
        /> : null}
    </div>
  );
}
