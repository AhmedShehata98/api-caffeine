import { QueryClient } from "@tanstack/react-query";

import type { Failure } from "./failure";
import type { Result } from "./ipc/result";

/** Server data lives in TanStack Query (D13). No retries: the UI offers a manual Retry. */
export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: false } },
});

/** A `Failure` travelling through a promise rejection. */
export class FailureError extends Error {
  constructor(readonly failure: Failure) {
    super(failure.message);
    this.name = "FailureError";
  }
}

/** Query functions throw; repositories return `Result`. */
export async function unwrap<T>(pending: Promise<Result<T>>): Promise<T> {
  const result = await pending;
  if (result.ok) return result.value;
  throw new FailureError(result.failure);
}

/** What the UI shows for a failed query: its message, never a raw error. */
export function failureMessage(error: unknown): string {
  return error instanceof FailureError ? error.failure.message : "Something went wrong.";
}
