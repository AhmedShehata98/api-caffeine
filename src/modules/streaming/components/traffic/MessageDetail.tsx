import { BookmarkPlus, Copy, ListChecks, X } from "lucide-react";
import { useEffect, useState } from "react";

import { CodeView } from "../../../../components/CodeView";
import { copyText } from "../../../../components/copy";
import { IconButton } from "../../../../components/IconButton";
import { SegmentedControl } from "../../../../components/SegmentedControl";
import { readStreamMessage, type StreamRow } from "../../../../lib/ipc/stream";
import { checkFromMessage, type CheckRule } from "../../services/checks";
import { formatOf } from "../../services/savedMessages";
import type { MessageFormat } from "../../services/models";

interface Props {
  connectionId: string;
  session: number;
  row: StreamRow;
  onClose: () => void;
  onSave?: (format: MessageFormat, text: string) => void;
  /** The acknowledgement of this event. */
  answer?: StreamRow | undefined;
  onCheck?: (rule: CheckRule) => void;
}

/** The selected message: its fields, then its text as it came or laid out. */
export function MessageDetail({ connectionId, session, row, onClose, onSave, answer, onCheck }: Props) {
  const [view, setView] = useState<"raw" | "pretty">("raw");
  const [loaded, setLoaded] = useState<{ key: string; text: string } | null>(null);
  const key = `${session}/${row.sequence}/${view}`;

  useEffect(() => {
    let stale = false;
    void readStreamMessage(connectionId, session, row.sequence, view).then((result) => {
      if (!stale) setLoaded({ key, text: result.ok ? result.value : result.failure.message });
    });
    return () => {
      stale = true;
    };
  }, [connectionId, session, row.sequence, view, key]);

  const text = loaded?.key === key ? loaded.text : "";
  const fields = [
    ["Event", row.event],
    ["ID", row.eventId],
    ["Format", row.format === "binary" ? "Binary" : null],
    ["Retry", row.retryMs === null ? null : `${row.retryMs} ms`],
    ["Size", `${row.size} B`],
  ].filter((field): field is [string, string] => field[1] !== null);

  return (
    <section aria-label="Message details" className="mx-2 flex h-[calc(100%-0.5rem)] min-h-0 flex-col gap-2 rounded-2xl bg-stream-well p-2.5">
      <div className="flex items-center gap-3">
        <dl className="flex min-w-0 flex-1 gap-3 overflow-hidden text-xs">
          {fields.map(([name, value]) => (
            <div key={name} className="flex min-w-0 gap-1">
              <dt className="shrink-0 text-on-surface-variant">{name}</dt>
              <dd className="truncate font-mono">{value}</dd>
            </div>
          ))}
        </dl>
        <SegmentedControl
          dense
          label="Message view"
          value={view}
          options={[
            { value: "raw", label: "Raw" },
            { value: "pretty", label: "Pretty" },
          ]}
          onChange={setView}
        />
        {onSave && row.kind === "message" ? (
          <IconButton
            icon={BookmarkPlus}
            label="Save message"
            size="dense"
            disabled={text === ""}
            onClick={() => onSave(formatOf(row, text), text)}
          />
        ) : null}
        {onCheck && row.kind === "message" && row.direction === "received" && row.format === "text" ? (
          <IconButton
            icon={ListChecks}
            label="Check this"
            tooltip="Check for this message"
            size="dense"
            disabled={text === ""}
            onClick={() => onCheck(checkFromMessage(row, text))}
          />
        ) : null}
        <IconButton icon={Copy} label="Copy message" size="dense" onClick={() => void copyText(text, "Message copied")} />
        <IconButton icon={X} label="Close details" size="dense" onClick={onClose} />
      </div>
      {answer ? (
        <p className="truncate text-xs" title={answer.extract}>
          <span className="text-on-surface-variant">Answer </span>
          <span className="font-mono">{answer.extract}</span>
        </p>
      ) : null}
      <div className="min-h-0 flex-1">
        <CodeView readOnly label="Message text" value={text} language={view === "pretty" && /^[[{]/.test(text) ? "json" : null} />
      </div>
    </section>
  );
}
