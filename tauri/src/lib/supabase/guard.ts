import { PostgrestError } from "@supabase/postgrest-js";

import type { Failure } from "../failure";
import { fail, ok, type Result } from "../ipc/result";
import { mapSupabaseError, withTimeout } from "./mapError";

export const requestTimeoutMs = 20_000;

/** postgrest-js returns `{ data, error }`; this turns the error into a throw. */
export function must<T>(response: { data: T; error: unknown }): T {
  const { error } = response;
  if (error) throw isPlainPostgrestError(error) ? new PostgrestError(error) : error;
  return response.data;
}

type PostgrestShape = ConstructorParameters<typeof PostgrestError>[0];

/** The client hands back the error as a plain object, not an `Error`. */
function isPlainPostgrestError(error: unknown): error is PostgrestShape {
  return (
    typeof error === "object" &&
    error !== null &&
    !(error instanceof Error) &&
    typeof (error as { message?: unknown }).message === "string" &&
    typeof (error as { code?: unknown }).code === "string"
  );
}

/** Runs a Supabase call: timeout, then infrastructure errors become `Failure`s. */
export async function guard<T>(run: () => PromiseLike<T>, timeoutMs = requestTimeoutMs): Promise<Result<T>> {
  try {
    return ok(await withTimeout(run(), timeoutMs));
  } catch (error) {
    return fail(isFailure(error) ? error : mapSupabaseError(error));
  }
}

/** Repositories may throw a `Failure` themselves (for example "No project found."). */
export function isFailure(error: unknown): error is Failure {
  return (
    typeof error === "object" &&
    error !== null &&
    "kind" in error &&
    "message" in error &&
    typeof (error as { message: unknown }).message === "string"
  );
}
