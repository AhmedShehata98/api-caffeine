import { AuthError, isAuthRetryableFetchError } from "@supabase/supabase-js";

import type { Failure } from "../failure";

/** Raised by `withTimeout`; counts as a network failure. */
export class TimeoutError extends Error {
  constructor() {
    super("The request timed out.");
    this.name = "TimeoutError";
  }
}

function isFailureLike(error: unknown): boolean {
  return typeof error === "object" && error !== null && "kind" in error && "message" in error;
}

/** Without a limit a blocked connection leaves the app loading forever. */
export function withTimeout<T>(promise: PromiseLike<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError()), ms);
    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        // A `Failure` thrown by a repository must reach `guard` as it is.
        reject(error instanceof Error || isFailureLike(error) ? error : new Error(String(error)));
      },
    );
  });
}

const offlineMessage = "Cannot reach the server. Check your connection.";
export const permissionDeniedMessage = "Permission denied for this action";
const errorCode = /^[a-z][a-z0-9_]*$/;

interface PostgrestLike {
  message: string;
  code: string;
  details?: string | null;
}

function isPostgrest(error: unknown): error is PostgrestLike {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: unknown }).name === "PostgrestError"
  );
}

/** `fetch` rejects with a TypeError when the network is down. */
function isNetworkError(error: unknown): boolean {
  return (
    error instanceof TimeoutError ||
    error instanceof TypeError ||
    (error instanceof DOMException && (error.name === "AbortError" || error.name === "TimeoutError"))
  );
}

/**
 * 42501 comes from Row Level Security (raw text, whose detail can quote the
 * rejected row) or from an RPC that raised a friendly message with a snake_case
 * `details` code. Only the latter is shown as is.
 */
function permission(error: PostgrestLike): Failure {
  const detail = error.details;
  if (typeof detail === "string" && errorCode.test(detail)) {
    return { kind: "permission", message: error.message, code: detail };
  }
  return { kind: "permission", message: permissionDeniedMessage, code: "permission_denied" };
}

/** Maps anything the Supabase client can throw to a `Failure`. */
export function mapSupabaseError(error: unknown): Failure {
  if (isAuthRetryableFetchError(error)) return { kind: "network", message: offlineMessage };
  if (error instanceof AuthError) return { kind: "auth", message: error.message };
  if (isPostgrest(error)) {
    if (error.code === "42501") return permission(error);
    const details = error.details;
    return typeof details === "string" && details.length > 0
      ? { kind: "storage", message: error.message, reason: details }
      : { kind: "storage", message: error.message };
  }
  if (isNetworkError(error)) return { kind: "network", message: offlineMessage };
  return { kind: "unexpected", message: "Something went wrong." };
}
