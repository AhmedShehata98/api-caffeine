import type { LlmAnswerInfo, LlmMessage, LlmTurn } from "../../../../lib/ipc/llm";
import type { LlmOptions } from "./options";

const titleLength = 60;

/** The start of the first question, on one line. */
export function titleOf(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line === "") return "Image";
  return line.length <= titleLength ? line : `${line.slice(0, titleLength - 1)}…`;
}

export const emptyAnswer = ({ api, model }: Pick<LlmOptions, "api" | "model">): LlmAnswerInfo => ({
  api,
  model,
  reasoning: "",
  usage: null,
  stop: null,
  ended: false,
  stoppedByUser: false,
  error: null,
  firstTextMs: null,
  totalMs: null,
});

/** What the next question is sent with: failed and empty answers are left out. */
export function turnsOf(messages: LlmMessage[]): LlmTurn[] {
  return messages
    .filter((m) => m.role === "user" || (m.text !== "" && !m.answer?.error))
    .map(({ role, text, images }) => ({ role, text, images }));
}

/** Whether the connection closed before the format's end. */
export const endedEarly = ({ ended, stoppedByUser, error, api }: LlmAnswerInfo): boolean =>
  !ended && !stoppedByUser && !error && api !== "gemini";
