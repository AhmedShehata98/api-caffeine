import type { Failure } from "../failure";

export type { Failure };

/** Outcome of a command: the UI never sees a raw IPC error. */
export type Result<T> = { ok: true; value: T } | { ok: false; failure: Failure };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = (failure: Failure): Result<never> => ({ ok: false, failure });

const isFailure = (e: unknown): e is Failure =>
  typeof e === "object" &&
  e !== null &&
  "kind" in e &&
  "message" in e &&
  typeof (e as { message: unknown }).message === "string";

/** Anything that is not a `Failure` from Rust becomes a generic one. */
export function toFailure(error: unknown): Failure {
  if (isFailure(error)) return error;
  return { kind: "storage", message: "Something went wrong. Please try again." };
}
