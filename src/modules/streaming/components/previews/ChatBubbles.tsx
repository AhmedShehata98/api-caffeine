import { Fragment } from "react";

import type { Delivery } from "../../services/delivery";
import type { Bubble, ConnectionLine } from "../../services/chat";
import { personColour } from "../Avatar";
import { DeliveryLine } from "./DeliveryLine";

/** Characters shown in a bubble; the details have the whole message. */
const bubbleText = 1000;

interface Props {
  bubbles: Bubble[];
  lines: ConnectionLine[];
  /** The participant whose window this is. */
  index: number;
  names: string[];
  startedAt: number;
  selected: number | null;
  deliveries: Map<number, Delivery[]>;
  onSelect: (sequence: number) => void;
}

type Entry = { bubble: Bubble; first: boolean; last: boolean } | { line: ConnectionLine };

/** Bubbles and connection lines in order; a group is one sender's bubbles with nothing between. */
function entriesOf(bubbles: Bubble[], lines: ConnectionLine[]): Entry[] {
  const all = [...bubbles, ...lines].toSorted((a, b) => a.sequence - b.sequence);
  const sameSender = (a: (typeof all)[number] | undefined, b: Bubble) =>
    a !== undefined && "sender" in a && a.sender === b.sender && a.own === b.own;
  return all.map((one, i) =>
    "sender" in one
      ? { bubble: one, first: !sameSender(all[i - 1], one), last: !sameSender(all[i + 1], one) }
      : { line: one },
  );
}

const corners = (own: boolean, first: boolean, last: boolean) =>
  own
    ? `self-end rounded-l-[1.125rem] rounded-r-md ${first ? "rounded-tr-[1.125rem]" : ""} ${last ? "rounded-br-[1.125rem]" : ""}`
    : `self-start rounded-r-[1.125rem] rounded-l-md ${first ? "rounded-tl-[1.125rem]" : ""} ${last ? "rounded-bl-[1.125rem]" : ""}`;

export function ChatBubbles({ bubbles, lines, index, names, startedAt, selected, deliveries, onSelect }: Props) {
  return entriesOf(bubbles, lines).map((entry) => {
    if ("line" in entry) {
      return (
        <p key={`line-${entry.line.sequence}`} className="shrink-0 py-1.5 text-center text-xs text-on-surface-variant">
          {entry.line.connected ? "Connected" : "Disconnected"}
        </p>
      );
    }
    const { bubble, first, last } = entry;
    const sender = names.indexOf(bubble.sender);
    // A sender who is not a participant has no colour of its own.
    const colour = bubble.own ? personColour(index) : sender < 0 ? "var(--c-outline)" : personColour(sender);
    return (
      <Fragment key={bubble.sequence}>
        <button
          type="button"
          aria-pressed={selected === bubble.sequence}
          onClick={() => onSelect(bubble.sequence)}
          className={`max-w-[86%] shrink-0 px-3.5 py-2 text-left text-sm break-words whitespace-pre-wrap aria-pressed:outline-2 aria-pressed:outline-offset-2 aria-pressed:outline-on-surface ${corners(bubble.own, first, last)} ${bubble.own ? "" : "bg-stream-raise"}`}
          style={
            bubble.own
              ? { background: `color-mix(in srgb, ${colour} 30%, var(--stream-well))` }
              : { boxShadow: `inset 3px 0 0 ${colour}` }
          }
        >
          <span className="sr-only">{bubble.sender} </span>
          {bubble.text.length > bubbleText ? `${bubble.text.slice(0, bubbleText)}…` : bubble.text}
        </button>
        {bubble.own && deliveries.has(bubble.sequence) ? (
          <DeliveryLine deliveries={deliveries.get(bubble.sequence) ?? []} names={names} />
        ) : null}
        {last ? (
          <p className={`shrink-0 px-1.5 pb-2 text-[0.6875rem] leading-4 text-on-surface-variant tabular-nums ${bubble.own ? "self-end" : "self-start"}`}>
            {bubble.own ? null : <span aria-hidden>{bubble.sender} · </span>}
            {new Date(startedAt + bubble.atMs).toLocaleTimeString()}
          </p>
        ) : null}
      </Fragment>
    );
  });
}
