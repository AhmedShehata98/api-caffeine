import { SendHorizontal } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";

import { Avatar } from "../Avatar";
import { errorTextClass, fieldClass } from "../../../../components/forms";
import { IconButton } from "../../../../components/IconButton";
import type { StreamRow } from "../../../../lib/ipc/stream";
import { chatOf, sendChat } from "../../services/chat";
import { deliveriesOf, deliveryLimitMs, type Delivery } from "../../services/delivery";
import { isOpen, type Session } from "../../store/sessions";
import { ParticipantButton } from "../connection-bar/ParticipantButton";
import { DeliveryLine } from "./DeliveryLine";

const typingFor = 5000;
/** Bubbles drawn in one window; drawing thousands stalls the app. Raw has them all. */
const bubbleLimit = 200;
/** Characters shown in a bubble; the details have the whole message. */
const bubbleText = 1000;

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
  const { bubbles: all, typing } = chatOf(rows, index);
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
    <section aria-label={`Chat of ${name}`} className="flex min-w-56 flex-1 flex-col rounded-card bg-surface-container">
      <header className="flex min-w-0 items-center gap-2 border-b border-outline-variant px-3 py-1 text-xs whitespace-nowrap">
        <Avatar name={name} index={index} size={20} />
        <h2 className="min-w-0 truncate text-sm font-semibold">{name}</h2>
        <span className="text-on-surface-variant">{live ? "Online" : "Offline"}</span>
        {several ? (
          <span className="ml-auto shrink-0">
            <ParticipantButton
              compact
              connectionId={connectionId}
              index={index}
              name={name}
              status={status}
              running={isOpen(session.status)}
            />
          </span>
        ) : null}
      </header>
      <div
        ref={list}
        role="group"
        tabIndex={0}
        aria-label={`Messages of ${name}`}
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2 focus-visible:-outline-offset-2"
      >
        {bubbles.length === 0 ? <p className="text-center text-sm text-on-surface-variant">No messages yet.</p> : null}
        {all.length > bubbles.length ? (
          <p className="text-center text-xs text-on-surface-variant">{all.length - bubbles.length} earlier messages are in Raw</p>
        ) : null}
        {bubbles.map((bubble) => (
          <Fragment key={bubble.sequence}>
          <button
            type="button"
            aria-pressed={selected === bubble.sequence}
            onClick={() => onSelect(bubble.sequence)}
            className={`max-w-[85%] shrink-0 rounded-card px-3 py-1 text-left text-sm break-words whitespace-pre-wrap aria-pressed:outline-2 aria-pressed:outline-primary ${
              bubble.own
                ? "self-end bg-primary-container text-on-primary-container"
                : "self-start bg-surface-highest"
            }`}
          >
            <span className="block text-xs font-medium">{bubble.sender}</span>
            {bubble.text.length > bubbleText ? `${bubble.text.slice(0, bubbleText)}…` : bubble.text}
          </button>
          {bubble.own && deliveries.has(bubble.sequence) ? (
            <DeliveryLine deliveries={deliveries.get(bubble.sequence) ?? []} names={names} />
          ) : null}
          </Fragment>
        ))}
        {isTyping && typing ? <p className="text-xs text-on-surface-variant">{typing.sender} is typing…</p> : null}
      </div>
      {error ? (
        <p role="alert" className={`px-2 text-xs ${errorTextClass}`}>
          {error}
        </p>
      ) : null}
      <form
        className="flex items-center gap-1 p-2"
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
          className={`min-w-0 flex-1 ${fieldClass}`}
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
    <div className="flex h-full min-h-0 gap-2 overflow-x-auto p-2">
      {(props.names.length > 1 ? props.names : ["You"]).map((_, index) => (
        // Told apart by place, as their sockets are.
        // oxlint-disable-next-line react/no-array-index-key
        <ChatWindow key={index} {...props} index={index} deliveries={deliveries} />
      ))}
    </div>
  );
}
