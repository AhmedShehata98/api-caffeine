/** The SDP in a pasted or received text: by itself, or in `{"sdp": …}`. */
export function sdpOf(text: string): string | null {
  let sdp = text.trim();
  if (sdp.startsWith("{")) {
    try {
      const json: unknown = JSON.parse(sdp);
      const inner = typeof json === "object" && json !== null && "sdp" in json ? json.sdp : null;
      if (typeof inner !== "string") return null;
      sdp = inner;
    } catch {
      return null;
    }
  }
  // Copying often loses the line endings the format asks for.
  const lines = sdp.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "");
  return lines[0]?.startsWith("v=") ? lines.map((line) => `${line}\r\n`).join("") : null;
}
