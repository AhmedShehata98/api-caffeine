import { useEffect, useState, useSyncExternalStore } from "react";

import { ToastHost } from "../../../components/toast/ToastHost";
import { CallView } from "../components/call/CallView";
import { Call, type CallTarget } from "../services/call/call";
import { iceServers, nextCommand, postOffer, readSetup, sendReport } from "../services/callPage/pageApi";
import { commandFrom, reportOf, type CallPageCommand, type CallPageSetup } from "../services/callPage/protocol";
import { usesAddress } from "../services/peer";

const closedText = "API Caffeine was closed. Camera and mic are off. You can close this tab.";
const leftText = "The call was left in API Caffeine. Camera and mic are off. You can close this tab.";

function targetOf(setup: CallPageSetup): CallTarget {
  const { signaling } = setup;
  if (signaling === "practice") return { type: "practice" };
  return {
    type: "peer",
    config: async () => ({ iceServers: await iceServers(), iceTransportPolicy: setup.relayOnly ? "relay" : "all" }),
    signal: usesAddress(signaling)
      ? { type: "http", post: postOffer }
      : { type: "manual", offers: signaling === "offer" },
  };
}

function obey(call: Call, command: Exclude<CallPageCommand, { type: "gone" }>): void {
  if (command.type === "mute") call.setMuted(command.muted);
  else if (command.type === "camera") void call.setCameraStopped(!command.on);
  else call.end();
}

/** The call, in the user's own browser (UI_UX_SPEC.md S15). Served by the app on this computer. */
export function CallPage() {
  const [call] = useState(() => new Call());
  const state = useSyncExternalStore(call.subscribe, call.getState);
  const [setup, setSetup] = useState<CallPageSetup | null>(null);
  /** Why the page can do nothing more. */
  const [over, setOver] = useState<string | null>(null);
  /** The call was live, so an idle one now has ended. */
  const [wasLive, setWasLive] = useState(false);
  if (state.phase === "live" && !wasLive) setWasLive(true);
  const ended = wasLive && state.phase === "idle";

  useEffect(() => {
    let stopped = false;
    const run = async () => {
      const read = JSON.parse(await readSetup()) as CallPageSetup;
      document.documentElement.dataset["theme"] = read.theme;
      setSetup(read);
      while (!stopped) {
        const text = await nextCommand();
        const command = text === null ? null : commandFrom(text);
        if (command?.type === "gone") {
          call.end();
          setOver(leftText);
          return;
        }
        if (command) obey(call, command);
      }
    };
    run().catch(() => {
      if (stopped) return;
      call.end();
      setOver(closedText);
    });
    const leave = () => call.end();
    window.addEventListener("pagehide", leave);
    return () => {
      stopped = true;
      window.removeEventListener("pagehide", leave);
      call.end();
    };
  }, [call]);

  // A report that cannot be sent is not repeated: the wait for a command notices the app is gone.
  useEffect(() => {
    void sendReport(JSON.stringify(reportOf(state))).catch(() => undefined);
  }, [state]);

  return (
    <main className="mx-auto flex h-dvh max-w-200 flex-col gap-3 p-4">
      <h1 className="truncate text-lg font-semibold">{setup?.name ?? "API Caffeine"}</h1>
      {state.camera === "asking" ? (
        <p role="status" className="text-sm text-on-surface-variant">
          Your browser asks for your camera and microphone. Choose Allow.
        </p>
      ) : null}
      {over || ended || !setup ? (
        <p role="status" className="text-sm text-on-surface-variant">
          {over ?? (ended ? "The call has ended. You can close this tab." : "Loading…")}
        </p>
      ) : (
        <div className="min-h-0 flex-1">
          <CallView
            call={call}
            state={state}
            live
            signaling={setup.signaling}
            onStart={() => void call.start(targetOf(setup), setup.settings)}
          />
        </div>
      )}
      <ToastHost />
    </main>
  );
}
