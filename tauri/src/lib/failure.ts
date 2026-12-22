/**
 * Application-level failure, the TypeScript twin of `lib/core/error/failure.dart`.
 * Rust sends only `validation` and `storage`; the Supabase layer produces the rest.
 * The UI never sees a raw infrastructure error.
 */
export type Failure =
  | {
      kind:
        | "validation"
        | "network"
        | "auth"
        | "emailNotConfirmed"
        | "githubAccountExists"
        | "conflict"
        | "resourceLimit"
        | "unexpected";
      message: string;
    }
  | { kind: "storage"; message: string; reason?: string }
  | { kind: "permission"; message: string; code: string };

export const unexpectedFailure = (message = "Something went wrong."): Failure => ({
  kind: "unexpected",
  message,
});
export const authFailure = (message: string): Failure => ({ kind: "auth", message });
export const validationFailure = (message: string): Failure => ({ kind: "validation", message });
export const conflictFailure = (message = "This item was changed by someone else."): Failure => ({
  kind: "conflict",
  message,
});
export const storageFailure = (message: string): Failure => ({ kind: "storage", message });
