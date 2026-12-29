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
import { ConnectionBar } from "../components/connection-bar/ConnectionBar";
import { ConnectionSwitcher } from "../components/connection-bar/ConnectionSwitcher";
import { SessionStatus, statusLabel } from "../components/connection-bar/SessionStatus";
import { ProblemView } from "../components/previews/ProblemView";
import { ReadyView } from "../components/previews/ReadyView";
import { SetupPanel } from "../components/setup/SetupPanel";
import { TrafficView } from "../components/traffic/TrafficView";
import { connectionPath } from "../constants/paths";
import { useStreamConnections } from "../hooks/useStreamConnections";
import { connect, disconnect } from "../services/connect";
import { connectionDraftsEqual } from "../services/models";
import { openSaved } from "../services/openConnection";
import { problemText, type ProblemAction } from "../services/problemText";
import { saveConnection } from "../services/saveFlow";
import { isUnsaved, useStreamDrafts } from "../store/drafts";
import { isOpen, useStreamSessions } from "../store/sessions";
import { useStreamView } from "../store/view";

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
  const { connectionId: routeId } = useParams({ strict: false });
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
  const { ref, narrow } = useNarrow();
  /** Setup beside the messages, or in place of the other pane when there is room for one. */
  const [setupShown, setSetupShown] = useState(false);
  const [revealAuth, setRevealAuth] = useState(0);
  const loaded = query.isSuccess;

  const home = () => {
    useStreamView.setState({ lastId: null });
    void navigate({ to: "/streaming/$protocol", params: { protocol: "sse" } });
  };

  useEffect(() => {
    if (open) useStreamView.setState({ lastId: id });
  }, [open, id]);

  const unsaved = open ? isUnsaved(open) : false;
  // Opens a saved connection, and takes a teammate's newer version while nothing was edited.
  const stale = listed && (!open || (!unsaved && open.saved !== null && listed.version > open.saved.version));
  useEffect(() => {
    if (stale && listed) void openSaved(listed);
  }, [stale, listed]);

  const gone = loaded && !listed && (!open || open.saved !== null);
  useEffect(() => {
    if (!gone || routeId === undefined) return;
    if (open) {
      useStreamDrafts.getState().discard(id);
      useToasts.getState().show("This connection was deleted");
    }
    useStreamView.setState({ lastId: null });
    void navigate({ to: "/streaming/$protocol", params: { protocol: "sse" } });
  }, [gone, routeId, open, id, navigate]);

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
  const changed =
    running &&
    !connectionDraftsEqual(
      { ...open.draft, name: "", silenceSeconds: 0 },
      { ...session.applied, name: "", silenceSeconds: 0 },
    );

  const act = (action: ProblemAction) => {
    if (action === "connect") void connect(id);
    else if (action === "openEnvironments") void navigate({ to: "/environments" });
    else if (action === "openSettings") void navigate({ to: "/settings" });
    else if (action === "openAuth") {
      setSetupShown(true);
      setRevealAuth((n) => n + 1);
    } else document.querySelector<HTMLElement>('[aria-label="Stream address"]')?.focus();
  };

  const setup = <SetupPanel key={id} draft={open.draft} missing={open.missing} revealAuth={revealAuth} onChange={edit} />;
  const main = traffic ? (
    <div className="flex h-full min-h-0 flex-col">
      {problem ? (
        <div className="p-2">
          <NoticeBanner
            tone="warning"
            message={`${problemText(problem).title}. ${problem.message}`}
          />
        </div>
      ) : null}
      <div className="min-h-0 flex-1">
        <TrafficView key={`${id}/${traffic.number}`} connectionId={id} session={traffic.number ?? 0} head={traffic.head} />
      </div>
    </div>
  ) : problem ? (
    <ProblemView problem={problem} onAction={act} />
  ) : (
    <ReadyView draft={open.draft} />
  );
  // Before anything arrives the setup is always beside the preview.
  const showSetup = traffic === null && !narrow ? true : setupShown;

  return (
    <div ref={ref} className="flex h-full min-h-0 flex-col">
      <ConnectionBar
        draft={open.draft}
        unsaved={unsaved}
        saveBlocked={saveBlocked}
        switcher={
          <ConnectionSwitcher
            name={open.draft.name}
            currentId={id}
            connections={query.data ?? []}
            onSelect={(connectionId) => void navigate({ to: connectionPath, params: { protocol: "sse", connectionId } })}
          />
        }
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
              {traffic !== null || narrow ? (
                <button
                  type="button"
                  aria-pressed={setupShown}
                  className={smallTextButtonClass}
                  onClick={() => setSetupShown(!setupShown)}
                >
                  Set up
                </button>
              ) : null}
            </div>
          </div>
        }
      >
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
      </ConnectionBar>
      {/* Only changes of state are read out, never messages. */}
      <p role="status" className="sr-only">
        {session ? statusLabel(session) : ""}
      </p>
      <Group orientation="horizontal" className="min-h-0 flex-1">
        {narrow && showSetup ? null : (
          <Panel id="preview" minSize={320}>
            {main}
          </Panel>
        )}
        {showSetup && !narrow ? <Separator aria-label="Resize panes" className={`${separatorClass} w-1`} /> : null}
        {showSetup ? (
          <Panel id="side" defaultSize={narrow ? "100%" : "45%"} minSize={320}>
            {setup}
          </Panel>
        ) : null}
      </Group>
    </div>
  );
}
