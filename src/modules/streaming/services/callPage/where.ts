/**
 * Where a call runs. A webview without WebRTC, as WebKitGTK on Linux has none, hands it
 * to the user's browser (PRD D10). `VITE_CALL_PAGE=1` does so anywhere, to try it.
 */
export const callsOpenInBrowser = (): boolean =>
  import.meta.env.VITE_CALL_PAGE === "1" ||
  (typeof RTCPeerConnection === "undefined" && navigator.userAgent.includes("Linux"));
