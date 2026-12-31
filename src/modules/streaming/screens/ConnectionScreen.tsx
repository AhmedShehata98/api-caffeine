import { useNavigate, useParams } from "@tanstack/react-router";
import { Plug, SlidersHorizontal } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";

import { filledButtonClass } from "../../../components/buttons";
import { IconButton } from "../../../components/IconButton";
import { ErrorView, LoadingView } from "../../../components/StateView";
import { useToasts } from "../../../components/toast/toast";
import { failureMessage } from "../../../lib/query";
import { useActiveEnvironment } from "../../environments/environments";
import { useCanEdit, useCurrentProject, viewerTooltip } from "../../project/project";
import { AddressInput } from "../components/connection-bar/AddressInput";
import { CameraSign } from "../components/connection-bar/CameraSign";
import { CloseMenu } from "../components/connection-bar/CloseMenu";
import { ConnectionBar } from "../components/connection-bar/ConnectionBar";
import { ParticipantBar } from "../components/connection-bar/ParticipantBar";
import { ConnectionSwitcher } from "../components/connection-bar/ConnectionSwitcher";
import { Facts } from "../components/connection-bar/Facts";
import { Rewind } from "../components/connection-bar/Rewind";
import { SessionBanners } from "../components/connection-bar/SessionBanners";
import { SessionStatus, statusLabel } from "../components/connection-bar/SessionStatus";
import { ChatPreview } from "../components/previews/ChatPreview";
import { ConnectingView } from "../components/previews/ConnectingView";
import { FailureTests } from "../components/previews/FailureTests";
import { ExchangeView } from "../components/peer/ExchangeView";
import { MediaCall } from "../components/peer/MediaCall";
import { PathPanel } from "../components/peer/PathPanel";
import { PeerPreview } from "../components/peer/PeerPreview";
import { PeerSteps } from "../components/peer/PeerSteps";
import { PreviewPane, shownPreview } from "../components/previews/PreviewPane";
import { ProblemView } from "../components/previews/ProblemView";
import { ReadyView } from "../components/previews/ReadyView";
import { ScriptItems } from "../components/connection-bar/ScriptItems";
import { ProtocolTabs } from "../components/ProtocolTabs";
import { ConnectedButtonGroup } from "../components/ConnectedButtonGroup";
import { FieldsPanel } from "../components/setup/FieldsPanel";
import { SetupPanel } from "../components/setup/SetupPanel";
import { SendBar } from "../components/traffic/SendBar";
import { TrafficView, type TrafficTab } from "../components/traffic/TrafficView";
import { largeTonalButtonClass, paneClass } from "../components/styles";
import { connectionPath } from "../constants/paths";
import { useStreamConnections } from "../hooks/useStreamConnections";
import { connect, disconnect } from "../services/connect";
import { exportSession } from "../services/exportSession";
import { eventStreamTests, failureTests } from "../services/failureTests";
import { applyMapping } from "../services/mapping";
import { connectionDraftsEqual, isAvailable, mappingsEqual, participantName, toSocketIo } from "../services/models";
import { openSaved } from "../services/openConnection";
import { emptyPeer, isMediaOnly, usesAddress } from "../services/peer";
import { addMessage, connectedPart } from "../services/savedMessages";
import type { ProblemAction } from "../services/problemText";
import { saveConnection } from "../services/saveFlow";
import { resumeReport } from "../services/resume";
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
  const environment = useActiveEnvironment();
  const query = useStreamConnections();
  const entry = useStreamDrafts((s) => s.open[id]);
  const open = entry?.projectId === projectId ? entry : undefined;
  const listed = query.data?.find((c) => c.id === id);
  const session = useStreamSessions((s) => s.sessions[id]);
  const known = open?.protocol ?? listed?.protocol ?? routeProtocol;
  const protocol = isAvailable(known) ? known : "sse";
  const webSocket = protocol === "websocket";
  const webRtc = protocol === "webrtc";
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
  const signaling = webRtc ? (open?.draft.peer?.signaling ?? "practice") : null;
  /** A call to a media server: there is nothing to connect. */
  const mediaOnly = signaling !== null && isMediaOnly(signaling);
  const canConnect =
    open !== undefined &&
    !mediaOnly &&
    (open.draft.request.url.trim() !== "" || (signaling !== null && !usesAddress(signaling)));
  const actionRef = useRef<HTMLButtonElement>(null);
  /** Connecting from the address removes that field, so the focus moves on to Disconnect. */
  const focusAction = useRef(false);
  const start = useCallback(() => {
    focusAction.current = document.activeElement?.closest("[data-address]") != null;
    setPane("preview");
    void connect(id);
  }, [id]);
  const toggle = useCallback(() => {
    if (running) void disconnect(id);
    else if (canConnect) start();
  }, [running, canConnect, id, start]);
  useEffect(() => {
    if (!running || !focusAction.current) return undefined;
    focusAction.current = false;
    // After the key press that connected: moved during it, that press would also click Disconnect.
    const timer = setTimeout(() => {
      if (document.activeElement === document.body) actionRef.current?.focus();
    });
    return () => clearTimeout(timer);
  }, [running]);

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
    if (action === "connect") start();
    else if (action === "openEnvironments") void navigate({ to: "/environments" });
    else if (action === "openSettings") void navigate({ to: "/settings" });
    else if (action === "switchToSocketIo") {
      edit(toSocketIo);
      start();
    }
    else if (action === "openAuth") {
      setSetupShown(true);
      setPane("traffic");
      setRevealAuth((n) => n + 1);
    } else document.querySelector<HTMLElement>('[aria-label="Stream address"]')?.focus();
  };

  /** The address is in the bar until there is something to watch. */
  const showAddress = !running && traffic === null;
  const addressInput = (
    <AddressInput
      protocol={protocol}
      draft={open.draft}
      onChange={edit}
      onSubmit={() => {
        if (!running && canConnect) start();
      }}
    />
  );
  const setup = (
    <SetupPanel
      key={id}
      protocol={protocol}
      draft={open.draft}
      missing={open.missing}
      revealAuth={revealAuth}
      onChange={edit}
      saveBlocked={saveBlocked}
      address={showAddress ? null : addressInput}
      onReconnect={changed ? start : null}
      onClose={
        traffic === null
          ? undefined
          : () => {
              setSetupShown(false);
              setPane("preview");
            }
      }
    />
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
  const report = webSocket ? null : resumeReport(shownRows);
  const selected = selection?.session === sessionNumber ? selection.sequence : null;
  const select = (sequence: number | null) => setSelection(sequence === null ? null : { session: sessionNumber, sequence });
  const over = moment === null && session !== undefined && (session.status.state === "closed" || session.status.state === "lost");

  const applied = session?.applied ?? open.draft;
  const target = showAddress
    ? null
    : webRtc && !usesAddress(applied.peer?.signaling ?? "practice")
      ? applied.peer?.signaling === "practice"
        ? "Practice peer"
        : "Copy and paste"
      : applied.request.url.replace(/^\w+:\/\//, "");

  const peer = session?.peer ?? null;
  /** Set once both sides have met; until then the way is what there is to see. */
  const met = peer !== null && peer.steps[3]?.state === "done";
  const preview = traffic && session ? webRtc && peer ? (
    <PeerPreview
      key={`${id}/${sessionNumber}`}
      connectionId={id}
      session={session}
      peer={peer}
      callSettings={(open.draft.peer ?? emptyPeer()).call}
      rows={shownRows}
      selected={selected}
      onSelect={select}
    />
  ) : (
    <PreviewPane
      rows={shownRows}
      mapping={open.draft.mapping}
      selected={selected}
      over={over}
      live={moment === null && session.status.state === "live"}
      fieldsShown={fieldsShown}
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
        setFieldsShown(!fieldsShown);
        setSetupShown(false);
        setPane(fieldsShown ? "preview" : "traffic");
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
      request={webRtc ? (target ?? "") : webSocket ? traffic.applied.request.url : `${traffic.applied.request.method} ${traffic.applied.request.url}`}
      noun={webSocket || webRtc ? "messages" : "chunks"}
      {...(webRtc
        ? {
            peer: {
              channels: (peer?.channels ?? []).map((c) => c.label),
              path: <PathPanel peer={peer} samples={session?.samples ?? []} />,
            },
          }
        : {})}
      people={webSocket ? people : []}
      {...(webSocket ? { onSaveMessage: (format, text) => void addMessage(id, format, text) } : {})}
      tab={tab}
      onTab={setTab}
      selected={selected}
      onSelect={select}
      checks={open.draft.checks}
      onChecks={(change) => edit((d) => ({ ...d, checks: change(d.checks) }))}
      webSocket={webSocket}
    />
  ) : null;
  // Before anything arrives the setup is beside the preview; a narrow window shows one.
  const paged = traffic !== null;
  const showMain = !narrow || pane === "preview";
  const showSide = !narrow || pane === "traffic";
  // The chat windows carry each participant's status and buttons.
  const chatShown = webSocket && traffic !== null && showMain && shownPreview(open.draft.mapping, shownRows, true) === "chat";
  const way =
    !webRtc || !session || met ? null : peer?.waiting === "offer" || peer?.waiting === "answer" || peer?.waiting === "peer" ? (
      <ExchangeView connectionId={id} peer={peer} />
    ) : problem ? (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto max-w-155 px-7 pt-6">
          <PeerSteps peer={peer} />
        </div>
        <ProblemView problem={problem} onAction={act} />
      </div>
    ) : session.status.state === "connecting" ? (
      <div className="flex h-full flex-col justify-center overflow-y-auto p-6">
        <div className="mx-auto w-full max-w-155">
          <PeerSteps peer={peer} />
        </div>
      </div>
    ) : null;
  const main = mediaOnly ? (
    <MediaCall key={id} connectionId={id} projectId={open.projectId} draft={open.draft} />
  ) : way ?? (traffic && session ? (
    <div className="flex h-full min-h-0 flex-col">
      <SessionBanners session={session} moment={moment} onLive={() => setRewind(null)} />
      {webSocket && people.length > 0 && !chatShown ? (
        <ParticipantBar connectionId={id} names={names} session={session} />
      ) : null}
      <div className="min-h-0 flex-1">{preview}</div>
      {protocol === "sse" && report ? (
        <p role="status" className="shrink-0 px-4 pt-2 text-center text-sm text-on-surface-variant">
          {report}
        </p>
      ) : null}
      {!webRtc && session.status.state === "live" ? (
        <FailureTests
          tests={
            webSocket
              ? failureTests({
                  connectionId: id,
                  socketIo: session.applied.socketio !== null,
                  chat: shownPreview(open.draft.mapping, shownRows, true) === "chat",
                  people: senders,
                })
              : eventStreamTests(id, session.applied.request.url)
          }
          production={environment?.isProduction ? environment.name : null}
        />
      ) : null}
    </div>
  ) : problem ? (
    <ProblemView problem={problem} onAction={act} />
  ) : session?.status.state === "connecting" ? (
    <ConnectingView protocol={protocol} socketIo={session.applied.socketio !== null} />
  ) : (
    <ReadyView protocol={protocol} draft={open.draft} />
  ));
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
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1">{trafficView}</div>
      {webSocket || (webRtc && met && tab !== "path" && peer.channels.length > 0) ? (
        <SendBar
          key={id}
          connectionId={id}
          messages={open.draft.messages}
          people={
            webRtc ? (peer?.channels ?? []).map((c) => ({ name: c.label, live: running && c.open })) : senders
          }
          channels={webRtc}
          socketIo={(running ? session.applied : open.draft).socketio !== null}
        />
      ) : null}
    </div>
  );
  const sheetName = fieldsShown ? "Fields" : setupShown ? "Set up" : null;
  const connecting = session?.status.state === "connecting";
  return (
    <div ref={ref} className="@container flex h-full min-h-0 flex-col bg-stream-page">
      <ProtocolTabs current={protocol} />
      <div className="flex min-h-0 flex-1 flex-col gap-2 px-2 pt-1 pb-2">
        <ConnectionBar
          draft={open.draft}
          unsaved={unsaved}
          saveBlocked={saveBlocked}
          onChange={edit}
          onSave={() => void saveConnection(id)}
          onBack={home}
          more={
            webSocket ? (
              <ScriptItems
                connectionId={id}
                sent={session?.steps ?? []}
                script={open.draft.script}
                canKeep={saveBlocked === null}
                onScript={(script) => edit((d) => ({ ...d, script }))}
              />
            ) : null
          }
          onExport={
            session && session.number !== null && session.head > 0
              ? () => void exportSession(id, sessionNumber, open.draft.name)
              : null
          }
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
          status={
            <>
              <SessionStatus session={session} target={target} />
              <CameraSign />
            </>
          }
          setup={
            traffic === null ? null : (
              <span className="relative shrink-0">
                <IconButton
                  icon={SlidersHorizontal}
                  label={changed && !setupShown ? "Set up, changes not applied" : "Set up"}
                  tooltip="Set up"
                  aria-pressed={setupShown}
                  className="aria-pressed:bg-secondary-container aria-pressed:text-on-secondary-container"
                  onClick={() => {
                    setSetupShown(!setupShown);
                    setFieldsShown(false);
                    setPane(setupShown ? "preview" : "traffic");
                  }}
                />
                {changed && !setupShown ? (
                  <span aria-hidden className="pointer-events-none absolute top-1 right-1 size-2 rounded-full bg-primary" />
                ) : null}
              </span>
            )
          }
          actions={
            <div className="flex shrink-0 gap-0.5">
              {running ? (
                <button
                  ref={actionRef}
                  type="button"
                  title="Disconnect (Ctrl+Enter)"
                  className={`${largeTonalButtonClass} ${webSocket && session.status.state === "live" ? "rounded-r-lg!" : ""}`}
                  onClick={toggle}
                >
                  {connecting ? "Cancel" : "Disconnect"}
                </button>
              ) : mediaOnly ? null : (
                <button
                  ref={actionRef}
                  type="button"
                  title="Connect (Ctrl+Enter)"
                  className={`${filledButtonClass} h-12! px-6!`}
                  disabled={!canConnect}
                  onClick={toggle}
                >
                  <Plug size={18} aria-hidden /> {session ? "Connect again" : "Connect"}
                </button>
              )}
              {webSocket && session?.status.state === "live" ? (
                <CloseMenu
                  connectionId={id}
                  socketIo={session.applied.socketio !== null}
                  people={people.length > 0 ? senders : []}
                />
              ) : null}
            </div>
          }
        >
          {showAddress ? (
            addressInput
          ) : (
            <>
              <Rewind
                rows={allRows}
                startedAt={session?.startedAt ?? 0}
                lastAt={session?.lastAt ?? 0}
                running={running}
                connecting={connecting}
                live={session?.status.state === "live"}
                moment={moment}
                onMoment={(next) => setRewind(next === null ? null : { session: sessionNumber, moment: next })}
              />
              {session && session.head > 0 ? <Facts sent={session.sent} received={session.received} /> : null}
            </>
          )}
        </ConnectionBar>
        {narrow ? (
          <div className="flex shrink-0 justify-center">
            <ConnectedButtonGroup
              label="Pane"
              value={pane}
              options={[
                { value: "preview", label: paged ? "Preview" : "Overview" },
                { value: "traffic", label: paged ? (sheetName ?? "Traffic") : "Set up" },
              ]}
              onChange={setPane}
            />
          </div>
        ) : null}
        {/* Only changes of state are read out, never messages. */}
        <p role="status" className="sr-only">
          {session ? statusLabel(session) : ""}
        </p>
        <Group orientation="horizontal" className="min-h-0 flex-1">
          {showMain ? (
            <Panel id="preview" minSize={320}>
              <div className={`${paneClass} h-full min-h-0 overflow-hidden`}>{main}</div>
            </Panel>
          ) : null}
          {showMain && showSide ? (
            <Separator aria-label="Resize panes" className="group flex w-3 shrink-0 items-center justify-center outline-none!">
              <span className="h-10 w-1 rounded-full bg-input-border transition-[height,background-color] group-hover:h-16 group-hover:bg-primary group-focus-visible:h-16 group-focus-visible:bg-primary group-data-[separator=active]:bg-primary" />
            </Separator>
          ) : null}
          {showSide ? (
            <Panel
              id="side"
              defaultSize={narrow ? "100%" : 400}
              minSize={320}
              {...(narrow ? {} : { maxSize: 640, groupResizeBehavior: "preserve-pixel-size" as const })}
            >
              <div className={`${paneClass} h-full min-h-0 overflow-hidden`}>{side}</div>
            </Panel>
          ) : null}
        </Group>
      </div>
    </div>
  );
}
