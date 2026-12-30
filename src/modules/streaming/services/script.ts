import type { StreamPayload } from "../../../lib/ipc/stream";
import { isRow, optNumber, optString } from "../../../lib/supabase/rows";

/** A message as it was typed and sent, and how long after the one before it (FR-94). */
export interface ScriptStep {
  gapMs: number;
  participant: number;
  payload: StreamPayload;
}

/** The longest a run waits between two messages. */
export const maxGapMs = 10_000;
export const maxSteps = 200;

/** The script with one more message; `since` is `null` when it is the first thing done. */
export function withStep(
  steps: ScriptStep[],
  since: number | null,
  at: number,
  participant: number,
  payload: StreamPayload,
): ScriptStep[] {
  if (steps.length >= maxSteps) return steps;
  const gapMs = since === null ? 0 : Math.min(maxGapMs, Math.max(0, at - since));
  return [...steps, { gapMs, participant, payload }];
}

function payloadFromJson(value: unknown): StreamPayload | null {
  if (!isRow(value)) return null;
  const text = optString(value, "text");
  const data = optString(value, "data");
  const name = optString(value, "name");
  const args = value["args"];
  if (value["type"] === "text" && text !== null) return { type: "text", text };
  if (value["type"] === "base64" && data !== null) return { type: "base64", data };
  if (value["type"] === "event" && name !== null && Array.isArray(args) && args.every((a) => typeof a === "string"))
    return { type: "event", name, args, ack: value["ack"] === true };
  return null;
}

/** The stored script; a step that cannot be read is left out. */
export function scriptFromJson(value: unknown): ScriptStep[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, maxSteps).flatMap((step) => {
    if (!isRow(step)) return [];
    const payload = payloadFromJson(step["payload"]);
    if (!payload) return [];
    const gapMs = Math.min(maxGapMs, Math.max(0, optNumber(step, "gapMs") ?? 0));
    return [{ gapMs, participant: optNumber(step, "participant") ?? 0, payload }];
  });
}
