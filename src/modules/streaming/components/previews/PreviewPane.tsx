import { SlidersHorizontal } from "lucide-react";

import { smallTextButtonClass } from "../../../../components/buttons";
import type { StreamMapping, StreamPreview, StreamRow } from "../../../../lib/ipc/stream";
import { ConnectedButtonGroup } from "../ConnectedButtonGroup";
import { AnswerPreview } from "./AnswerPreview";
import { NoticesPreview } from "./NoticesPreview";
import { ValuesPreview } from "./ValuesPreview";

const options: { value: StreamPreview; label: string }[] = [
  { value: "answer", label: "AI answer" },
  { value: "notices", label: "Notifications" },
  { value: "values", label: "Live values" },
];

/** The preview chosen, else the one the messages turned out to fit. */
export const shownPreview = (mapping: StreamMapping, rows: StreamRow[]): StreamPreview => {
  if (mapping.preview) return mapping.preview;
  const type = rows.find((row) => row.item)?.item?.type;
  return type === "notice" ? "notices" : type === "values" ? "values" : "answer";
};

/** The paths this preview was told to read. */
const chosenPaths = (kind: StreamPreview, mapping: StreamMapping): string[] =>
  (kind === "values" ? mapping.values : kind === "answer" ? [mapping.text] : [mapping.title, mapping.text]).filter(
    (path) => path.trim() !== "",
  );

interface Props {
  rows: StreamRow[];
  mapping: StreamMapping;
  selected: number | null;
  over: boolean;
  onKind: (preview: StreamPreview) => void;
  onSelect: (sequence: number) => void;
  onFields: () => void;
  onShowRaw: () => void;
}

/** What a user of the stream would see. */
export function PreviewPane({ rows, mapping, selected, over, onKind, onSelect, onFields, onShowRaw }: Props) {
  const kind = shownPreview(mapping, rows);
  const messages = rows.filter((row) => row.kind === "message").length;
  const fitting = rows.filter((row) => row.item).length;
  const paths = chosenPaths(kind, mapping);
  return (
    <section aria-label="Preview" className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-outline-variant p-2">
        <ConnectedButtonGroup label="Preview" value={kind} options={options} onChange={onKind} />
        <button type="button" className={`${smallTextButtonClass} ml-auto shrink-0`} onClick={onFields}>
          <SlidersHorizontal size={16} aria-hidden /> Fields
        </button>
      </div>
      <div tabIndex={0} role="group" aria-label="Preview content" className="min-h-0 flex-1 overflow-y-auto p-4 focus-visible:-outline-offset-2">
        {fitting === 0 ? (
          <p className="p-6 text-center text-sm text-on-surface-variant">
            {messages === 0
              ? "Waiting for messages."
              : paths.length > 0
                ? `Nothing found at ${paths.join(", ")} in ${messages} ${messages === 1 ? "message" : "messages"}.`
                : "These messages do not fit this preview. Choose another one, or say where its text is under Fields."}
          </p>
        ) : kind === "answer" ? (
          <AnswerPreview rows={rows} selected={selected} over={over} marked={mapping.text.trim() === ""} />
        ) : kind === "notices" ? (
          <NoticesPreview rows={rows} selected={selected} onSelect={onSelect} />
        ) : (
          <ValuesPreview rows={rows} />
        )}
      </div>
      {fitting > 0 && fitting < messages ? (
        <div className="flex items-center gap-2 border-t border-outline-variant px-3 py-1 text-xs text-on-surface-variant">
          <span className="min-w-0 truncate">
            {messages - fitting} {messages - fitting === 1 ? "other message" : "other messages"} not shown
          </span>
          <button type="button" className={`${smallTextButtonClass} ml-auto shrink-0`} onClick={onShowRaw}>
            Show in Raw
          </button>
        </div>
      ) : null}
    </section>
  );
}
