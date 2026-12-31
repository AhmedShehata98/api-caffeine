import { useCallback, useEffect, useRef, useState } from "react";

import { closeCallPage, openCallPage, sendCallPage } from "../../../lib/ipc/stream";
import { activeEnvironmentSnapshot } from "../../environments/environments";
import type { CallSettings } from "../services/call/settings";
import type { CallPageCommand, CallPageSetup, PageReport } from "../services/callPage/protocol";
import { reportFrom } from "../services/callPage/protocol";
import { secretKeysOf } from "../services/connect";
import type { ConnectionDraft } from "../services/models";
import { emptyPeer, peerKind } from "../services/peer";
import { useCameraOn } from "../store/call";

export interface CallPageState {
  /** `closed`: the tab was closed or reloaded. */
  status: "idle" | "waiting" | "open" | "closed" | "ended";
  url: string | null;
  /** The browser could not be opened. */
  blocked: boolean;
  problem: string | null;
  report: PageReport | null;
}

const idle: CallPageState = { status: "idle", url: null, blocked: false, problem: null, report: null };

/** Only the newest page may be closed: an older one's late goodbye must not end it. */
let pages = 0;

function leave(page: number): void {
  if (page !== pages) return;
  void sendCallPage(JSON.stringify({ type: "gone" }));
  // Time for the page to hear it.
  setTimeout(() => {
    if (page === pages) void closeCallPage();
  }, 500);
}

export interface CallPageOpen {
  draft: ConnectionDraft;
  projectId: string;
  settings: CallSettings;
  browse: boolean;
}

/**
 * The call of one connection, when it runs in the user's browser. The page is closed when
 * `live` goes false or the screen is left.
 */
export function useCallPage(connectionId: string, live: boolean) {
  const [state, setState] = useState(idle);
  const page = useRef(0);

  const close = useCallback(() => {
    if (page.current !== 0) leave(page.current);
    page.current = 0;
    setState(idle);
  }, []);

  useEffect(
    () => () => {
      if (page.current !== 0) leave(page.current);
      page.current = 0;
    },
    [connectionId],
  );
  if (!live && state !== idle) setState(idle);
  useEffect(() => {
    if (live || page.current === 0) return;
    leave(page.current);
    page.current = 0;
  }, [live]);

  const on = state.report !== null && state.report.camera !== "off" && state.status === "open";
  useEffect(() => {
    if (!on) return undefined;
    useCameraOn.setState({ on: true });
    return () => useCameraOn.setState({ on: false });
  }, [on]);

  const open = useCallback(
    async ({ draft, projectId, settings, browse }: CallPageOpen): Promise<string | null> => {
      const peer = draft.peer ?? emptyPeer();
      const setup: CallPageSetup = {
        name: draft.name,
        signaling: peer.signaling,
        relayOnly: peer.relayOnly,
        settings,
        theme: document.documentElement.dataset["theme"] ?? "dark",
      };
      const target = {
        id: connectionId,
        projectId,
        secretKeys: secretKeysOf(draft),
        mapping: draft.mapping,
        kind: peerKind(peer, draft.request),
      };
      const mine = ++pages;
      page.current = mine;
      setState({ ...idle, status: "waiting" });
      const result = await openCallPage(
        target,
        activeEnvironmentSnapshot(projectId),
        JSON.stringify(setup),
        browse,
        (event) => {
          if (page.current !== mine) return;
          if (event.type === "opened") setState((s) => ({ ...s, status: "open" }));
          else if (event.type === "closed") setState((s) => (s.status === "ended" ? s : { ...s, status: "closed" }));
          else {
            const report = reportFrom(event.json);
            setState((s) => {
              const wasLive = s.report?.phase === "live" || s.status === "ended";
              return { ...s, report, status: wasLive && report.phase === "idle" ? "ended" : "open" };
            });
          }
        },
      );
      if (page.current !== mine) return null;
      if (!result.ok) {
        setState({ ...idle, problem: result.failure.message });
        return null;
      }
      const { url, opened } = result.value;
      setState((s) => ({ ...s, url, blocked: browse && !opened }));
      return url;
    },
    [connectionId],
  );

  const command = useCallback((next: CallPageCommand) => void sendCallPage(JSON.stringify(next)), []);

  return { state, open, close, command };
}
