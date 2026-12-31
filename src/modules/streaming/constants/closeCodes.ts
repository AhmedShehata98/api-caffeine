/** What the close codes of RFC 6455 and the registry after it mean. */
const meanings: Record<number, string> = {
  1000: "normal closure",
  1001: "going away",
  1002: "protocol error",
  1003: "unsupported data",
  1005: "no code given",
  1006: "lost without a goodbye",
  1007: "invalid data",
  1008: "policy violation",
  1009: "message too big",
  1010: "missing extension",
  1011: "server error",
  1012: "server restarting",
  1013: "try again later",
  1014: "bad gateway",
  1015: "TLS handshake failed",
};

/** Whether an application may put this code in a close frame. */
export const maySend = (code: number): boolean =>
  Number.isInteger(code) &&
  ((code >= 1000 && code <= 1003) || (code >= 1007 && code <= 1014) || (code >= 3000 && code <= 4999));

export function closeMeaning(code: number): string {
  const known = meanings[code];
  if (known) return known;
  if (code >= 3000 && code < 4000) return "registered by a library or framework";
  if (code >= 4000 && code < 5000) return "private to the application";
  return "unknown code";
}
