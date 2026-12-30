import { create } from "zustand";

type Tab = "sse" | "websocket";

export type SendFormat = "text" | "json" | "base64" | "hex";

/** What is written in the send bar of a connection. */
export interface Composer {
  text: string;
  format: SendFormat;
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
