import { copyText } from "../../../../components/copy";
import { filledButtonClass, smallOutlinedButtonClass } from "../../../../components/buttons";
import { errorTextClass } from "../../../../components/forms";
import type { useCallPage } from "../../hooks/useCallPage";
import type { PageReport } from "../../services/callPage/protocol";
import { Numbers } from "./CallNumbersList";

interface Props {
  page: ReturnType<typeof useCallPage>;
  /** The connection is live and its peer can be called. */
  live: boolean;
  /** Serves the page; `browse` also opens the browser. Answers with the link. */
  onOpen: (browse: boolean) => Promise<string | null>;
}

function headline(report: PageReport | null): string {
  if (!report || report.phase === "idle") return "The call is open in your browser";
  if (report.phase === "starting") return "The call is starting";
  if (report.camera === "asking") return "The browser asks for permission";
  if (report.camera === "check") return "You are checking picture and sound";
  if (report.camera === "sending") return "Your camera and mic";
  return report.sends ? "Sending the test picture" : "Receiving only";
}

/** The call as the app sees it, when the pictures are in the browser (UI_UX_SPEC.md S15). */
export function BrowserCallView({ page, live, onOpen }: Props) {
  const { state, command, close } = page;
  const { status, report, url } = state;

  const copy = async () => {
    // The link works once, so a used one is made anew.
    const link = status === "waiting" && url ? url : await onOpen(false);
    if (link) await copyText(link, "Link copied");
  };
  const openButton = (label: string) => (
    <button type="button" className={filledButtonClass} disabled={!live} onClick={() => void onOpen(true)}>
      {label}
    </button>
  );
  const copyButton = (
    <button type="button" className={smallOutlinedButtonClass} disabled={!live} onClick={() => void copy()}>
      Copy link
    </button>
  );

  let body;
  if (status === "idle") {
    body = (
      <>
        <h3 className="text-base font-semibold">Calls open in your browser</h3>
        <p className="max-w-md text-sm text-on-surface-variant">
          This system&apos;s web view cannot make calls, so your browser does it.
        </p>
        <ul className="text-sm text-on-surface-variant">
          <li>It starts with the test picture.</li>
          <li>Only this computer can open it.</li>
          <li>State and numbers show here.</li>
        </ul>
        {openButton("Open call in browser")}
        {copyButton}
      </>
    );
  } else if (status === "waiting") {
    body = (
      <>
        <p role="status" className="max-w-md text-sm">
          {state.blocked
            ? "Your browser did not open. Copy the link and paste it into a browser on this computer."
            : "Waiting for your browser…"}
        </p>
        {copyButton}
        {openButton("Open again")}
        <button type="button" className={smallOutlinedButtonClass} onClick={close}>
          Cancel
        </button>
      </>
    );
  } else if (status === "closed" || status === "ended") {
    body = (
      <>
        <p role="status" className="text-sm">
          {status === "ended" ? "The call has ended" : "The call page was closed. Camera and mic are off."}
        </p>
        {openButton("Open again")}
      </>
    );
  } else {
    const calling = report !== null && report.phase === "live";
    const own = calling && report.camera !== "off" && report.camera !== "asking";
    body = (
      <>
        <p role="status" className="text-base font-semibold">
          {headline(report)}
        </p>
        <p className="text-sm text-on-surface-variant">Look for the tab “API Caffeine call”.</p>
        {report?.devices.length ? (
          <p className="max-w-md text-sm text-on-surface-variant">{report.devices.join(" · ")}</p>
        ) : null}
        {report?.problems.map((problem) => (
          <p key={problem} role="alert" className={`max-w-md text-sm ${errorTextClass}`}>
            {problem}
          </p>
        ))}
        <div className="flex flex-wrap justify-center gap-2">
          {own ? (
            <>
              <button
                type="button"
                className={smallOutlinedButtonClass}
                onClick={() => command({ type: "mute", muted: !report.muted })}
              >
                {report.muted ? "Unmute" : "Mute"}
              </button>
              <button
                type="button"
                className={smallOutlinedButtonClass}
                onClick={() => command({ type: "camera", on: report.cameraStopped })}
              >
                {report.cameraStopped ? "Start camera" : "Stop camera"}
              </button>
            </>
          ) : null}
          <button
            type="button"
            className={smallOutlinedButtonClass}
            onClick={() => (calling || report?.phase === "starting" ? command({ type: "end" }) : close())}
          >
            {calling ? "End call" : "Cancel"}
          </button>
        </div>
        {calling ? <Numbers numbers={report.numbers} sendOnly={!report.receives} /> : null}
      </>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center gap-3 overflow-y-auto px-6 py-3 text-center">
      {state.problem ? (
        <p role="alert" className={`max-w-md text-sm ${errorTextClass}`}>
          {state.problem}
        </p>
      ) : null}
      {body}
    </div>
  );
}
