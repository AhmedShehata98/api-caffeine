import { Copy } from "lucide-react";
import { useState } from "react";

import { CodeView } from "../../../components/CodeView";
import { textButtonClass } from "../../../components/dialog/Dialog";
import { copyText } from "../../../components/copy";
import { cut } from "../services/toolForm";

const shownLimit = 256 * 1024;

interface Props {
  /** Indented JSON text, made by Rust. */
  text: string;
  label: string;
  copyLabel?: string;
}

/** A result as JSON. Long text is cut until asked for. Port of `McpJsonResult`. */
export function JsonResult({ text, label, copyLabel = "Copy result JSON" }: Props) {
  const [full, setFull] = useState(false);
  const shown = full ? text : cut(text, shownLimit);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={textButtonClass}
          onClick={() => void copyText(text, "Copied")}
        >
          <Copy size={16} aria-hidden /> {copyLabel}
        </button>
        {shown.length < text.length ? (
          <button type="button" className={textButtonClass} onClick={() => setFull(true)}>
            Load full result
          </button>
        ) : null}
      </div>
      <div className="h-60">
        <CodeView value={shown} readOnly language="json" label={label} />
      </div>
    </div>
  );
}
