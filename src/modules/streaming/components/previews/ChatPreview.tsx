import { SendHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Avatar } from "../Avatar";
import { errorTextClass } from "../../../../components/forms";
import { IconButton } from "../../../../components/IconButton";
import type { StreamRow } from "../../../../lib/ipc/stream";
import { chatOf, sendChat } from "../../services/chat";
import { deliveriesOf, deliveryLimitMs, type Delivery } from "../../services/delivery";
import { isOpen, type Session } from "../../store/sessions";
import { ParticipantButton } from "../connection-bar/ParticipantButton";
import { pillClass } from "../styles";
import { ChatBubbles } from "./ChatBubbles";

const typingFor = 5000;
/** Bubbles drawn in one window; drawing thousands stalls the app. Raw has them all. */
const bubbleLimit = 200;

interface Props {
  connectionId: string;
  rows: StreamRow[];
  session: Session;
  /** One window each; none for a session without participants. */
  names: string[];
  selected: number | null;
  onSelect: (sequence: number) => void;
}

/** True for a while after each new typing notice. */
function useTyping(sequence: number | null) {
  const [over, setOver] = useState<number | null>(null);
  useEffect(() => {
    if (sequence === null) return;
    const timer = setTimeout(() => setOver(sequence), typingFor);
    return () => clearTimeout(timer);
  }, [sequence]);
  return sequence !== null && sequence !== over;
}

/** Delivery of each sent message, looked at again when the next wait runs out. */
function useDeliveries(rows: StreamRow[], session: Session, count: number) {
  const [now, setNow] = useState(() => Date.now());
  const elapsed = now - session.startedAt;
  const deliveries =
    count > 1
      ? deliveriesOf(rows, {
          count,
          elapsed,
          over: !isOpen(session.status),
          live: session.statuses.map((status) => status.state === "live"),
        })
      : new Map<number, Delivery[]>();
  const waiting = rows.find((row) => deliveries.get(row.sequence)?.some((d) => d.state === "waiting"));
  const due = waiting ? session.startedAt + waiting.atMs + deliveryLimitMs : null;
  useEffect(() => {
    if (due === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, due - Date.now()));
    return () => clearTimeout(timer);
  }, [due]);
  return deliveries;
}

type WindowProps = Props & { index: number; deliveries: Map<number, Delivery[]> };

function ChatWindow({ connectionId, rows, session, names, selected, onSelect, index, deliveries }: WindowProps) {
  const several = names.length > 1;
  const name = several ? (names[index] ?? `User ${index + 1}`) : "You";
  const status = session.statuses[index] ?? session.status;
  const live = status.state === "live";
  const { bubbles: all, lines, typing } = chatOf(rows, index);
  const bubbles = all.slice(-bubbleLimit);
  const isTyping = useTyping(typing?.sequence ?? null) && live;
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const last = bubbles.at(-1)?.sequence;
  const marks = last === undefined ? 0 : (deliveries.get(last)?.length ?? 0);

  useEffect(() => {
    const element = list.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [last, marks, isTyping]);

  const send = async () => {
    if (!live || text === "") return;
    setText("");
    const result = await sendChat(connectionId, index, text);
    if (result.ok) {
      setError(null);
      return;
    }
    setText(text);
    setError(result.failure.message);
  };

  return (
    <section aria-label={`Chat of ${name}`} className="flex min-w-55 flex-1 flex-col overflow-hidden rounded-[1.25rem] bg-stream-well">
      <header className="flex min-w-0 items-center gap-2.5 pt-3 pr-2.5 pb-2 pl-3.5 whitespace-nowrap">
        <Avatar name={name} index={index} size={36} className={live ? "" : "grayscale"} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">{name}</h2>
          <p className="text-xs text-on-surface-variant">{live ? "Online" : "Offline"}</p>
        </div>
        {several ? (
          <ParticipantButton
            compact
            connectionId={connectionId}
            index={index}
            name={name}
            status={status}
            running={isOpen(session.status)}
          />
        ) : null}
      </header>
      <div
        ref={list}
        role="group"
        tabIndex={0}
        aria-label={`Messages of ${name}`}
        className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-3.5 pt-1.5 pb-2.5 focus-visible:-outline-offset-2 [&>:first-child]:mt-auto"
      >
        {bubbles.length === 0 ? <p className="text-center text-sm text-on-surface-variant">No messages yet.</p> : null}
        {all.length > bubbles.length ? (
          <p className="text-center text-xs text-on-surface-variant">{all.length - bubbles.length} earlier messages are in Raw</p>
        ) : null}
        <ChatBubbles
          bubbles={bubbles}
          // Lines from before the oldest bubble shown would pile up without their messages.
          lines={all.length > bubbles.length ? lines.filter((line) => line.sequence >= (bubbles[0]?.sequence ?? 0)) : lines}
          index={index}
          names={names}
          startedAt={session.startedAt}
          selected={selected}
          deliveries={deliveries}
          onSelect={onSelect}
        />
        {isTyping && typing ? (
          <p className="flex shrink-0 items-center gap-1 self-start rounded-[1.125rem] bg-stream-raise px-3.5 py-3">
            <span className="sr-only">{typing.sender} is typing…</span>
            {[0, 150, 300].map((delay) => (
              <span
                key={delay}
                aria-hidden
                className="size-1.75 rounded-full bg-on-surface-variant motion-safe:animate-stream-typing"
                style={{ animationDelay: `${delay}ms` }}
              />
            ))}
          </p>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className={`px-3 text-xs ${errorTextClass}`}>
          {error}
        </p>
      ) : null}
      <form
        className={`${pillClass} mx-2.5 mb-2.5 h-11 shrink-0 bg-stream-raise! pr-1 pl-4`}
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <input
          aria-label={`Message as ${name}`}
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
        <IconButton type="submit" icon={SendHorizontal} label={`Send as ${name}`} disabled={!live || text === ""} />
      </form>
    </section>
  );
}

/** The conversation as each participant sees it, side by side. */
export function ChatPreview(props: Props) {
  const deliveries = useDeliveries(props.rows, props.session, props.names.length);
  return (
    <div className="flex h-full min-h-0 gap-2 overflow-x-auto px-3 pb-2">
      {(props.names.length > 1 ? props.names : ["You"]).map((_, index) => (
        // Told apart by place, as their sockets are.
        // oxlint-disable-next-line react/no-array-index-key
        <ChatWindow key={index} {...props} index={index} deliveries={deliveries} />
      ))}
    </div>
  );
}
