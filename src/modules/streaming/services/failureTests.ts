import { showFailure } from "../../../components/toast/toast";
import { faultStream, type StreamFault, type StreamPayload, type StreamPracticeAct } from "../../../lib/ipc/stream";
import type { Result } from "../../../lib/ipc/result";
import { useStreamSessions } from "../store/sessions";
import { sendChat } from "./chat";
import { drop, dropOne, join, sendMessage } from "./connect";
import { defaultEvent } from "./models";

/** How long "Stop reading" lasts. */
export const stallMs = 10_000;
/** How long the dropped participant stays away. */
export const awayMs = 3000;
const burstSize = 50;

/** A way to break the connection on purpose, with what to look for (S13). */
export interface FailureTest {
  label: string;
  detail: string;
  run: () => void;
}

interface Options {
  connectionId: string;
  socketIo: boolean;
  /** The messages are read as a chat, so the burst is written as chat messages. */
  chat: boolean;
  /** Each participant, or the single user, with whether it is connected. */
  people: { name: string; live: boolean }[];
}

const report = (sent: Promise<Result<void>>) =>
  void sent.then((result) => {
    if (!result.ok) showFailure(result.failure);
  });

const numberOf = (id: string) => useStreamSessions.getState().sessions[id]?.number ?? null;

/** The tests of a live event stream; the practice server can also be asked to misbehave. */
export function eventStreamTests(connectionId: string, address: string): FailureTest[] {
  const ask = (act: StreamPracticeAct) =>
    faultStream(connectionId, numberOf(connectionId) ?? 0, 0, { type: "practice", act });
  // The other example ends by itself.
  const practice = /^\s*practice:(notifications|values)\s*$/.exec(address)?.[1];
  const tests: (FailureTest | false)[] = [
    {
      label: "Drop and resume",
      detail: "Cuts the connection and reconnects with Last-Event-ID. Lost and repeated IDs are listed",
      run: () => void drop(connectionId),
    },
    practice !== undefined && {
      label: "Go silent",
      detail: "The practice server sends nothing for 8 s. A silence check should fail",
      run: () => report(ask("delay")),
    },
    practice === "notifications" && {
      label: "Skip an ID",
      detail: "The practice server leaves one number out. It should be listed as lost",
      run: () => report(ask("skipId")),
    },
    practice !== undefined && {
      label: "Close early",
      detail: "The practice server ends the stream. It resumes only when reconnecting is on",
      run: () => report(ask("closeEarly")),
    },
    practice !== undefined && {
      label: "Refuse the reconnect",
      detail: "Cuts the connection, and the practice server answers 503. The session should fail and say why",
      // Asked before the cut, or the reconnect could be answered first.
      run: () => void ask("refuse").then((asked) => (asked.ok ? drop(connectionId) : showFailure(asked.failure))),
    },
  ];
  return tests.filter((test) => test !== false);
}

export function failureTests({ connectionId, socketIo, chat, people }: Options): FailureTest[] {
  const connected = people.flatMap((person, index) => (person.live ? [index] : []));
  const first = connected[0] ?? 0;
  const second = connected[1];
  const send = (payload: StreamPayload) => sendMessage(connectionId, first, payload);
  const fault = (value: StreamFault) =>
    connected.forEach((participant) => report(faultStream(connectionId, numberOf(connectionId) ?? 0, participant, value)));

  // One after another, so the order sent is the order the server should keep.
  const burst = async () => {
    for (let i = 1; i <= burstSize; i++) {
      const text = `Burst ${i} of ${burstSize}`;
      const result = await (chat
        ? sendChat(connectionId, first, text)
        : send(socketIo ? { type: "event", name: defaultEvent, args: [JSON.stringify(text)], ack: false } : { type: "text", text }));
      // The rest would fail the same way.
      if (!result.ok) {
        showFailure(result.failure);
        break;
      }
    }
  };

  const recover = (participant: number) => {
    const session = numberOf(connectionId);
    void dropOne(connectionId, participant);
    setTimeout(() => {
      // Only the session that was dropped from is joined again.
      if (numberOf(connectionId) === session) void join(connectionId, participant);
    }, awayMs);
  };

  const tests: (FailureTest | false)[] = [
    socketIo &&
      second !== undefined && {
        label: `Drop and recover ${people[second]!.name}`,
        detail: "Away for 3 s. With state recovery, what was missed arrives on return",
        run: () => recover(second),
      },
    !socketIo &&
      second !== undefined && {
        label: `Drop ${people[second]!.name}`,
        detail: "Cuts one user without a close. The others should be told",
        run: () => void dropOne(connectionId, second),
      },
    socketIo
      ? {
          label: "Unknown event",
          detail: "An event nothing handles. Its acknowledgement should never come",
          run: () => report(send({ type: "event", name: "api-caffeine:unknown", args: ["{}"], ack: true })),
        }
      : {
          label: "Invalid JSON",
          detail: "The server should answer with an error and stay up",
          run: () => report(send({ type: "text", text: '{"type":"message",' })),
        },
    { label: `Burst of ${burstSize}`, detail: "Order and delivery should hold", run: () => void burst() },
    {
      label: "Stop reading for 10 s",
      detail: "Messages pile up, and pings go unanswered. The server should cope",
      run: () => fault({ type: "stopReading", ms: stallMs }),
    },
    socketIo && {
      label: "Stop answering pings",
      detail: "The server should notice and close the connection",
      run: () => fault({ type: "ignorePings" }),
    },
    {
      label: "Drop all",
      detail: "No close message. The server should notice and clean up",
      run: () => void drop(connectionId),
    },
  ];
  return tests.filter((test) => test !== false);
}
