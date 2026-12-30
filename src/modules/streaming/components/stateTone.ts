import type { StreamMark } from "../services/models";

/** The colour of a connection's state, in words. */
export const stateTone: Record<StreamMark, string> = {
  idle: "text-on-surface-variant",
  connecting: "text-status-3xx",
  live: "text-status-2xx",
  reconnecting: "text-status-4xx",
  failed: "text-status-5xx",
};
