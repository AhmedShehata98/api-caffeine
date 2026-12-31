import { smallTextButtonClass } from "../../../../components/buttons";
import { useSilence } from "../../hooks/useSilence";
import { problemText } from "../../services/problemText";
import type { Session } from "../../store/sessions";
import { Banner } from "../Banner";
import { closedLabel } from "./SessionStatus";

interface Props {
  session: Session;
  /** The moment looked at, in ms since the session began; `null` is now. */
  moment: number | null;
  onLive: () => void;
}

/** What is wrong or unusual about the session, in full sentences. */
export function SessionBanners({ session, moment, onLive }: Props) {
  const silence = useSilence(session);
  const { status } = session;
  const problem =
    status.state === "failed" || status.state === "lost" || status.state === "reconnecting" ? status.problem : null;
  const unresponsive = status.state === "live" && status.unresponsive;
  const closed = status.state === "closed" && status.by !== "user" && status.code !== null ? closedLabel(status, session.protocol === "webrtc" ? "peer" : "server") : null;
  if (moment === null && silence === null && !problem && !unresponsive && closed === null) return null;
  return (
    <div className="flex shrink-0 flex-col gap-2 px-3 pt-3">
      {moment === null ? null : (
        <Banner
          action={
            <button type="button" className={`${smallTextButtonClass} shrink-0`} onClick={onLive}>
              Back to live
            </button>
          }
        >
          You see the stream as it was at {new Date(session.startedAt + moment).toLocaleTimeString()}. It stays connected.
        </Banner>
      )}
      {problem ? <Banner tone="warning">{`${problemText(problem).title}. ${problem.message}`}</Banner> : null}
      {unresponsive ? <Banner tone="warning">The server is not answering pings.</Banner> : null}
      {closed === null ? null : <Banner>{closed}</Banner>}
      {silence === null ? null : <Banner tone="warning">Nothing received for {silence} s</Banner>}
    </div>
  );
}
