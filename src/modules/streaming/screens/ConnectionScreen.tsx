import { useNavigate, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";

import { separatorClass } from "../../../components/separator";
import { ErrorView, LoadingView } from "../../../components/StateView";
import { useToasts } from "../../../components/toast/toast";
import { failureMessage } from "../../../lib/query";
import { useCanEdit, useCurrentProject, viewerTooltip } from "../../project/project";
import { ConnectionBar } from "../components/connection-bar/ConnectionBar";
import { ReadyView } from "../components/previews/ReadyView";
import { SetupPanel } from "../components/setup/SetupPanel";
import { useStreamConnections } from "../hooks/useStreamConnections";
import { openSaved } from "../services/openConnection";
import { saveConnection } from "../services/saveFlow";
import { isUnsaved, useStreamDrafts } from "../store/drafts";
import { useStreamView } from "../store/view";

/** One connection: its address, what it will do, and its setup. */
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

  if (!open) {
    if (query.isError) return <ErrorView message={failureMessage(query.error)} onRetry={() => void query.refetch()} />;
    return <LoadingView label="Opening the connection…" />;
  }

  const edit = (change: Parameters<ReturnType<typeof useStreamDrafts.getState>["edit"]>[1]) =>
    useStreamDrafts.getState().edit(id, change);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ConnectionBar
        draft={open.draft}
        unsaved={unsaved}
        saveBlocked={saveBlocked}
        onChange={edit}
        onSave={() => void saveConnection(id)}
        onBack={home}
        onSubmit={() => undefined}
      />
      <Group orientation="horizontal" className="min-h-0 flex-1">
        <Panel id="preview" defaultSize="55%" minSize={320}>
          <ReadyView draft={open.draft} />
        </Panel>
        <Separator aria-label="Resize panes" className={`${separatorClass} w-1`} />
        <Panel id="side" minSize={360}>
          <SetupPanel key={id} draft={open.draft} missing={open.missing} onChange={edit} />
        </Panel>
      </Group>
    </div>
  );
}
