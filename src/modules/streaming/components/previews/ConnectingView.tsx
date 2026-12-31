import type { StreamProtocol } from "../../services/models";
import { Loader } from "../Loader";

/** Between Connect and the first reply. */
export function ConnectingView({ protocol, socketIo }: { protocol: StreamProtocol; socketIo: boolean }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-on-surface-variant">
      <Loader label="Connecting to the server" size={72} />
      <h2 className="font-headline text-headline-m text-on-surface">Waiting for the server</h2>
      <p className="text-sm">
        {socketIo
          ? "Asking for a session, then moving it to a WebSocket."
          : protocol === "websocket"
            ? "Asking to switch to WebSocket."
            : "The request is sent. No reply yet."}
      </p>
    </div>
  );
}
