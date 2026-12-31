import { SendHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { errorTextClass } from "../../../../components/forms";
import { IconButton } from "../../../../components/IconButton";
import type { StreamRow } from "../../../../lib/ipc/stream";
import { sendMessage } from "../../services/connect";
import { readPadPoint } from "../../services/pad";
import { pillClass } from "../styles";

/** Bubbles drawn; Raw has them all. */
const bubbleLimit = 200;

interface Props {
  connectionId: string;
  channels: { label: string; live: boolean }[];
  /** The channel written to here. */
  channel: number;
  rows: StreamRow[];
  startedAt: number;
  selected: number | null;
  onSelect: (sequence: number) => void;
}

/** The messages that went over the channels, yours on the right. */
export function MessagesView({ connectionId, channels, channel, rows, startedAt, selected, onSelect }: Props) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  // The pad's points are drawn, not read.
  const all = rows.filter((row) => row.kind === "message" && readPadPoint(row.extract) === null);
  const shown = all.slice(-bubbleLimit);
  const last = shown.at(-1)?.sequence;
  const live = channels[channel]?.live ?? false;
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [last]);

  const send = async () => {
    if (!live || text === "") return;
    setText("");
    const result = await sendMessage(connectionId, channel, { type: "text", text });
    if (result.ok) setError(null);
    else {
      setText(text);
      setError(result.failure.message);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 px-3 pb-3">
      <div
        ref={list}
        role="group"
        tabIndex={0}
        aria-label="Messages of the channels"
        className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto rounded-[1.25rem] bg-stream-well p-3 focus-visible:-outline-offset-2 [&>:first-child]:mt-auto"
      >
        {shown.length === 0 ? <p className="text-center text-sm text-on-surface-variant">No messages yet.</p> : null}
        {all.length > shown.length ? (
          <p className="text-center text-xs text-on-surface-variant">{all.length - shown.length} earlier messages are in Raw</p>
        ) : null}
        {shown.map((row) => {
          const own = row.direction === "sent";
          return (
            <div key={row.sequence} className={`flex shrink-0 flex-col gap-0.5 ${own ? "items-end" : "items-start"}`}>
              <button
                type="button"
                aria-pressed={row.sequence === selected}
                onClick={() => onSelect(row.sequence)}
                className={`state-layer max-w-[80%] rounded-[1.125rem] px-3.5 py-2 text-left text-sm break-words whitespace-pre-wrap aria-pressed:outline-2 aria-pressed:outline-primary ${
                  own ? "bg-primary-container text-on-primary-container" : "bg-stream-raise"
                }`}
              >
                {row.format === "binary" ? <span className="font-mono text-xs">{row.size} B · </span> : null}
                {row.extract}
              </button>
              <span className="px-1.5 text-[11px] text-on-surface-variant tabular-nums">
                {own ? "You" : "Peer"} · {channels[row.participant]?.label ?? "channel"} ·{" "}
                {new Date(startedAt + row.atMs).toLocaleTimeString()}
              </span>
            </div>
          );
        })}
      </div>
      {error ? (
        <p role="alert" className={`px-1 text-xs ${errorTextClass}`}>
          {error}
        </p>
      ) : null}
      <form
        className={`${pillClass} h-11 shrink-0 bg-stream-raise! pr-1 pl-4`}
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <input
          aria-label={`Message on ${channels[channel]?.label ?? "the channel"}`}
          value={text}
          placeholder={live ? "Write a message" : "Connect to send"}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.ctrlKey && event.key === "Enter") {
              // Here it sends; elsewhere on the screen it connects or disconnects.
              event.preventDefault();
              event.stopPropagation();
              void send();
            }
          }}
          className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none! placeholder:text-on-surface-variant"
        />
        <IconButton type="submit" icon={SendHorizontal} label="Send" disabled={!live || text === ""} />
      </form>
    </div>
  );
}
