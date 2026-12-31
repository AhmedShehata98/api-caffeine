import { create } from "zustand";

import type { MessageFormat, StreamProtocol } from "../services/models";

type Tab = StreamProtocol;

/** What is written in the send bar of a connection. */
export interface Composer {
  text: string;
  format: MessageFormat;
  /** Socket.IO only: the event's name, and whether to ask for an acknowledgement. */
  event?: string;
  ack?: boolean;
  /** Who sends it, among several participants. */
  participant?: number;
  /** Unfolded; until chosen, a Socket.IO composer is and a WebSocket one is not. */
  open?: boolean;
}

/** What was last opened, so the section returns to it, and unsent messages. Memory only. */
export const useStreamView = create<{
  /** The protocol tab shown last. */
  protocol: Tab;
  /** The connection open under each tab; none means its home. */
  lastIds: Partial<Record<Tab, string>>;
  composers: Record<string, Composer>;
}>(() => ({ protocol: "sse", lastIds: {}, composers: {} }));

/** Remembers what a tab shows; `null` is its home. */
export const showTab = (protocol: Tab, connectionId: string | null): void =>
  useStreamView.setState((s) => ({ protocol, lastIds: { ...s.lastIds, [protocol]: connectionId ?? undefined } }));
