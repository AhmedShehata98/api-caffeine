import type { LlmAnswerInfo } from "../../../../lib/ipc/llm";
import type { StreamProblem } from "../../../../lib/ipc/stream";
import { endedEarly } from "./conversation";

/** The one next step offered beside what went wrong. */
export type AnswerAction = "retry" | "key" | "setup" | "answerSettings";

export interface AnswerNote {
  tone: "error" | "warn" | "quiet";
  title: string;
  detail: string;
  action: AnswerAction | null;
}

/** What to say under an answer that is not simply complete; `null` when it is. */
export function noteFor(info: LlmAnswerInfo, problem: StreamProblem | null, local: string | null): AnswerNote | null {
  if (info.error !== null) {
    const status = problem?.reply?.status;
    const note = (title: string, action: AnswerAction, detail = info.error ?? ""): AnswerNote => ({ tone: "error", title, detail, action });
    if (problem?.reason === "unauthorized") return note("The key was refused", "key");
    if (problem?.reason === "missingSecret") return note("The key is needed", "key");
    if (status === 404) return note("The address or the model was not found", "setup");
    if (local && (problem?.reason === "noAnswer" || problem?.reason === "timedOut")) return note(`Is ${local} running?`, "retry");
    if (problem?.reason === "missingVariable" || problem?.reason === "invalidAddress") return note("It could not be sent", "setup");
    return note("No answer", "retry");
  }
  const { stop } = info;
  if (stop?.type === "length") return { tone: "warn", title: "Cut off at the output limit", detail: "", action: "answerSettings" };
  if (stop?.type === "refused") return { tone: "warn", title: "The model refused", detail: stop.reason, action: null };
  if (stop?.type === "toolCall") return { tone: "warn", title: "The model asked for a tool", detail: "Tools are not run here.", action: null };
  if (info.stoppedByUser) return { tone: "quiet", title: "Stopped", detail: "", action: "retry" };
  if (endedEarly(info)) return { tone: "warn", title: "The answer ended early", detail: "", action: "retry" };
  return null;
}
