import type { StreamProblem } from "../../../lib/ipc/stream";

export type ProblemAction = "editAddress" | "openAuth" | "connect" | "openEnvironments" | "openSettings" | "switchToSocketIo";

export const actionLabels: Record<ProblemAction, string> = {
  editAddress: "Edit address",
  openAuth: "Open Auth",
  connect: "Connect again",
  openEnvironments: "Open Environments",
  openSettings: "Open Settings",
  switchToSocketIo: "Switch to Socket.IO",
};

/** The heading over Rust's sentence, and the one thing to do next. */
export function problemText({ reason, reply }: StreamProblem): { title: string; action: ProblemAction } {
  const status = reply?.status;
  switch (reason) {
    case "notAStream":
      return { title: "This address does not return an event stream", action: "editAddress" };
    case "unauthorized":
      return { title: `The server answered ${status ?? 401} ${status === 403 ? "Forbidden" : "Unauthorized"}`, action: "openAuth" };
    case "httpStatus":
      return { title: `The server answered ${status ?? "with an error"}`, action: "connect" };
    case "hostNotFound":
      return { title: "The address could not be found", action: "editAddress" };
    case "noAnswer":
    case "timedOut":
      return { title: "The server did not answer", action: "connect" };
    case "certificate":
      return { title: "The server's certificate is not trusted", action: "connect" };
    case "proxy":
      return { title: "The proxy did not answer", action: "openSettings" };
    case "missingVariable":
      return { title: "A variable has no value", action: "openEnvironments" };
    case "missingSecret":
      return { title: "A secret is not set on this device", action: "openAuth" };
    case "invalidAddress":
      return { title: "The address is not valid", action: "editAddress" };
    case "messageTooLarge":
      return { title: "A message was too large", action: "connect" };
    case "connectionLost":
      return { title: "The connection was lost", action: "connect" };
    case "refused":
      return { title: "The server refused to open a WebSocket", action: "openAuth" };
    case "invalidMessage":
      return { title: "Something set to be sent is not valid", action: "connect" };
    case "socketIoServer":
      return { title: "This is a Socket.IO server", action: "switchToSocketIo" };
    case "namespaceRefused":
      return { title: "The server refused the namespace", action: "openAuth" };
    case "invalidDescription":
      return { title: "The offer or answer cannot be used", action: "connect" };
    case "noPath":
      return { title: "No way to the other side worked", action: "connect" };
    case "unsupportedVersion":
      return { title: "This Socket.IO version is not supported", action: "editAddress" };
    case "protocol":
      return { title: "The server did not follow the WebSocket protocol", action: "connect" };
  }
}
