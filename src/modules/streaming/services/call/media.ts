/** The user's camera and microphone: what can go wrong, and what to say then. */
export type MediaKind = "audio" | "video";

export type MediaProblem = "blocked" | "busy" | "missing" | "stopped" | "unknown";

export const deviceName = (kind: MediaKind): string => (kind === "video" ? "camera" : "microphone");

/** `getUserMedia` says what failed only by the name of the error. */
export function mediaProblem(error: unknown): MediaProblem {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "blocked";
  if (name === "NotReadableError" || name === "AbortError") return "busy";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "missing";
  return "unknown";
}

export function mediaProblemText(kind: MediaKind, problem: MediaProblem): string {
  const device = deviceName(kind);
  switch (problem) {
    case "blocked":
      return `This computer does not let the app use the ${device}. Allow it in the system's privacy settings, then try again.`;
    case "busy":
      return `Another app is using the ${device}. Close it there or choose another ${device}, then try again.`;
    case "missing":
      return `No ${device} was found.`;
    case "stopped":
      return kind === "video"
        ? "The camera stopped: it was unplugged, or something else took it. Sound goes on, but the peer gets no picture."
        : "The microphone stopped: it was unplugged, or something else took it. The picture goes on, but the peer hears nothing.";
    case "unknown":
      return `The ${device} could not be started.`;
  }
}
