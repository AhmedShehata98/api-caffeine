import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { useToasts } from "../../../components/toast/toast";
import { useCanEdit, useCurrentProject, viewerTooltip } from "../../project/project";
import type { StreamProtocol } from "../services/models";
import { openSaved } from "../services/openConnection";
import { saveConnection } from "../services/saveFlow";
import { isUnsaved, useStreamDrafts } from "../store/drafts";
import { showTab } from "../store/view";
import { useStreamConnections } from "./useStreamConnections";

/**
 * The connection a screen shows: opened from the list, kept up to date, saved with `Ctrl+S`,
 * and left when it is deleted. `open` is `undefined` while it opens.
 */
export function useConnection(id: string, protocol: StreamProtocol, routed: boolean) {
  const navigate = useNavigate();
  const projectId = useCurrentProject().data?.id;
  const canEdit = useCanEdit();
  const query = useStreamConnections();
  const entry = useStreamDrafts((s) => s.open[id]);
  const open = entry?.projectId === projectId ? entry : undefined;
  const listed = query.data?.find((c) => c.id === id);
  const loaded = query.isSuccess;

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
    if (!gone || !routed) return;
    if (open) {
      useStreamDrafts.getState().discard(id);
      useToasts.getState().show("This connection was deleted");
    }
    showTab(protocol, null);
    void navigate({ to: "/streaming/$protocol", params: { protocol } });
  }, [gone, routed, open, id, protocol, navigate]);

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

  const home = () => {
    showTab(protocol, null);
    void navigate({ to: "/streaming/$protocol", params: { protocol } });
  };

  return { open, query, unsaved, saveBlocked, home };
}
