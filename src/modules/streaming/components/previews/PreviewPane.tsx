import { SlidersHorizontal } from "lucide-react";
import type { ReactNode } from "react";

import { smallTextButtonClass } from "../../../../components/buttons";
import type { StreamMapping, StreamPreview, StreamRow } from "../../../../lib/ipc/stream";
import { ConnectedButtonGroup } from "../ConnectedButtonGroup";
import { Loader } from "../Loader";
import { AnswerPreview } from "./AnswerPreview";
import { NoticesPreview } from "./NoticesPreview";
import { ValuesPreview } from "./ValuesPreview";

const options: { value: StreamPreview; label: string }[] = [
  { value: "answer", label: "AI answer" },
  { value: "notices", label: "Notifications" },
  { value: "values", label: "Live values" },
];

const socketOptions: typeof options = [
  { value: "chat", label: "Chat" },
  { value: "values", label: "Live values" },
];

/** The preview chosen, else the one the messages turned out to fit. */
export const shownPreview = (mapping: StreamMapping, rows: StreamRow[], socket = false): StreamPreview => {
  if (mapping.preview) return mapping.preview;
  if (socket) return rows.some((row) => row.direction === "received" && row.item?.type === "values") ? "values" : "chat";
  const type = rows.find((row) => row.item)?.item?.type;
  return type === "notice" ? "notices" : type === "values" ? "values" : "answer";
};

/** The paths this preview was told to read. */
const chosenPaths = (kind: StreamPreview, mapping: StreamMapping): string[] =>
  (kind === "values" ? mapping.values : kind === "notices" ? [mapping.title, mapping.text] : [mapping.text]).filter(
    (path) => path.trim() !== "",
  );

interface Props {
  rows: StreamRow[];
  mapping: StreamMapping;
  selected: number | null;
  over: boolean;
  /** Connected and showing the newest, so more can arrive. */
  live: boolean;
  /** The Fields sheet is open. */
  fieldsShown: boolean;
  /** The chat windows; given for a WebSocket, which has other previews. */
  chat?: ReactNode;
  onKind: (preview: StreamPreview) => void;
  onSelect: (sequence: number) => void;
  onFields: () => void;
  onShowRaw: () => void;
}

/** What a user of the stream would see. */
export function PreviewPane({ rows, mapping, selected, over, live, fieldsShown, chat, onKind, onSelect, onFields, onShowRaw }: Props) {
  const kind = shownPreview(mapping, rows, chat !== undefined);
  const messages = rows.filter((row) => row.kind === "message").length;
  const fitting = rows.filter((row) => row.item).length;
  const paths = chosenPaths(kind, mapping);
  // Every participant receives the same numbers, so one set of them is drawn.
  const counted = rows.find((row) => row.item?.type === "values")?.participant;
  return (
    <section aria-label="Preview" className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-2">
        <ConnectedButtonGroup label="Preview" value={kind} options={chat === undefined ? options : socketOptions} onChange={onKind} />
        <button
          type="button"
          aria-pressed={fieldsShown}
          className={`${smallTextButtonClass} ml-auto shrink-0 aria-pressed:bg-secondary-container aria-pressed:text-on-secondary-container`}
          onClick={onFields}
        >
          <SlidersHorizontal size={16} aria-hidden /> Fields
        </button>
      </div>
      {kind === "chat" ? (
        <div className="min-h-0 flex-1">{chat}</div>
      ) : fitting > 0 && kind === "answer" ? (
        <div className="min-h-0 flex-1">
          <AnswerPreview rows={rows} selected={selected} over={over} live={live} marked={mapping.text.trim() === ""} />
        </div>
      ) : (
        <div tabIndex={0} role="group" aria-label="Preview content" className="min-h-0 flex-1 overflow-y-auto px-4 pt-1 pb-4 focus-visible:-outline-offset-2">
          {fitting === 0 ? (
            <div className="flex flex-col items-center gap-3 p-6 text-center text-sm text-on-surface-variant">
              {messages === 0 && live ? <Loader label="Waiting for the first message" /> : null}
              <p>
                {messages === 0
                  ? "Waiting for messages."
                  : paths.length > 0
                    ? `Nothing found at ${paths.join(", ")} in ${messages} ${messages === 1 ? "message" : "messages"}.`
                    : "These messages do not fit this preview. Choose another one, or say where its text is under Fields."}
              </p>
            </div>
          ) : kind === "notices" ? (
            <NoticesPreview rows={rows} selected={selected} onSelect={onSelect} />
          ) : (
            <ValuesPreview rows={rows.filter((row) => row.participant === counted)} />
          )}
        </div>
      )}
      {fitting > 0 && fitting < messages ? (
        <button
          type="button"
          title="Show in Raw"
          className="state-layer mx-auto mb-2 shrink-0 rounded-xl px-2.5 py-1 text-xs text-on-surface-variant underline"
          onClick={onShowRaw}
        >
          {messages - fitting} {messages - fitting === 1 ? "other message" : "other messages"} not shown
        </button>
      ) : null}
    </section>
  );
}
