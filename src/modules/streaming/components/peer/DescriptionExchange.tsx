import { Copy } from "lucide-react";
import { useState } from "react";

import { filledButtonClass, outlinedButtonClass } from "../../../../components/buttons";
import { copyText } from "../../../../components/copy";
import { errorTextClass, textAreaClass } from "../../../../components/forms";
import type { DescriptionKind, Exchange } from "../../services/call/link";
import { maskSdp } from "../../services/peer";

const descriptions = "w-full font-mono text-xs";

interface Props extends Exchange {
  /** Says why the text cannot be used, or `null`. */
  onUse: (text: string) => Promise<string | null>;
}

/** Copy and paste signaling: hand over this side's description, take the other's. */
export function DescriptionExchange({ own, wanted, onUse }: Props) {
  return (
    <>
      {own === null ? null : (
        <section aria-label={`Your ${own.kind}`} className="flex flex-col items-start gap-2">
          <h2 className="text-title-m">Your {own.kind}</h2>
          <p className="text-sm text-on-surface-variant">Copy it and give it to the other side.</p>
          <pre
            tabIndex={0}
            aria-label={`Text of your ${own.kind}`}
            className={`${descriptions} max-h-32 overflow-auto rounded-2xl bg-stream-well p-3`}
          >
            {maskSdp(own.sdp)}
          </pre>
          <button
            type="button"
            className={outlinedButtonClass}
            onClick={() => void copyText(own.sdp, `The ${own.kind} is copied`)}
          >
            <Copy size={18} aria-hidden /> Copy {own.kind}
          </button>
        </section>
      )}
      {wanted === null ? (
        <p role="status" className="text-sm text-on-surface-variant">
          Waiting for the other side.
        </p>
      ) : (
        <PasteForm key={wanted} wanted={wanted} onUse={onUse} />
      )}
    </>
  );
}

function PasteForm({ wanted, onUse }: { wanted: DescriptionKind; onUse: Props["onUse"] }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const use = async () => {
    const problem = await onUse(text);
    setError(problem);
    if (problem === null) setText("");
  };

  return (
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
  );
}
