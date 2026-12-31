import { Copy } from "lucide-react";
import { useState } from "react";

import { filledButtonClass, outlinedButtonClass } from "../../../../components/buttons";
import { copyText } from "../../../../components/copy";
import { errorTextClass, textAreaClass } from "../../../../components/forms";
import type { StreamPeer } from "../../../../lib/ipc/stream";
import { describePeer } from "../../services/connect";
import { maskSdp } from "../../services/peer";
import { PeerSteps } from "./PeerSteps";

const descriptions = "w-full font-mono text-xs";

/** Copy and paste signaling: hand over this side's description, take the other's. */
export function ExchangeView({ connectionId, peer }: { connectionId: string; peer: StreamPeer }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const answering = peer.answer !== null;
  const own = answering ? peer.answer : peer.offer;
  const name = answering ? "answer" : "offer";
  // What is asked for next; nothing while the other side only has to act.
  const wanted = peer.waiting === "offer" ? "offer" : peer.waiting === "answer" ? "answer" : null;

  const use = async () => {
    const result = await describePeer(connectionId, text);
    setError(result.ok ? null : result.failure.message);
    if (result.ok) setText("");
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="mx-auto flex max-w-155 flex-col gap-4">
        <PeerSteps peer={peer} />
        {own === null ? null : (
          <section aria-label={`Your ${name}`} className="flex flex-col items-start gap-2">
            <h2 className="text-title-m">Your {name}</h2>
            <p className="text-sm text-on-surface-variant">Copy it and give it to the other side.</p>
            <pre
              tabIndex={0}
              aria-label={`Text of your ${name}`}
              className={`${descriptions} max-h-32 overflow-auto rounded-2xl bg-stream-well p-3`}
            >
              {maskSdp(own)}
            </pre>
            <button type="button" className={outlinedButtonClass} onClick={() => void copyText(own, `The ${name} is copied`)}>
              <Copy size={18} aria-hidden /> Copy {name}
            </button>
          </section>
        )}
        {wanted === null ? (
          <p role="status" className="text-sm text-on-surface-variant">
            Waiting for the other side.
          </p>
        ) : (
          <form
            aria-label={`Their ${wanted}`}
            className="flex flex-col items-start gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void use();
            }}
          >
            <h2 className="text-title-m">Their {wanted}</h2>
            <textarea
              aria-label={`Paste the ${wanted}`}
              placeholder={'Example: v=0 … or {"type":"' + wanted + '","sdp":"v=0 …"}'}
              rows={4}
              spellCheck={false}
              value={text}
              aria-invalid={error ? true : undefined}
              onChange={(event) => {
                setText(event.target.value);
                setError(null);
              }}
              className={`${textAreaClass} font-mono text-xs`}
            />
            {error ? (
              <p role="alert" className={errorTextClass}>
                {error}
              </p>
            ) : null}
            <button type="submit" className={filledButtonClass} disabled={text.trim() === ""}>
              Use this {wanted}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
