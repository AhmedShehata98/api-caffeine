import { vi } from "vitest";

import type { Failure } from "../lib/failure";
import { fail, ok, type Result } from "../lib/ipc/result";
import type { AuthUser } from "../modules/auth/services/models";
import type { AuthRepository } from "../modules/auth/services/repository";

export const maya: AuthUser = {
  id: "u-1",
  isAnonymous: false,
  email: "maya@acme.dev",
  fullName: "Maya Lin",
  avatarUrl: null,
};

type Listener = (user: AuthUser | null) => void;

/** An in-memory `AuthRepository`. Every call is a spy; override one to script a case. */
export function fakeAuthRepository(initial: AuthUser | null = maya) {
  let user = initial;
  const listeners = new Set<Listener>();
  const errorListeners = new Set<(f: Failure) => void>();
  let pendingGitHub: ((r: Result<AuthUser>) => void) | null = null;

  const emit = (next: AuthUser | null) => {
    user = next;
    for (const l of listeners) l(next);
  };

  const repo = {
    get currentUser() {
      return user;
    },
    restoreSession: vi.fn(async (): Promise<Result<AuthUser | null>> => ok(user)),
    onUserChange: vi.fn((l: Listener) => {
      listeners.add(l);
      return () => listeners.delete(l);
    }),
    onCallbackError: vi.fn((l: (f: Failure) => void) => {
      errorListeners.add(l);
      return () => errorListeners.delete(l);
    }),
    handleCallback: vi.fn(async () => {}),
    signUp: vi.fn(async (): Promise<Result<AuthUser | null>> => {
      emit(maya);
      return ok(maya);
    }),
    sendPasswordReset: vi.fn(async (): Promise<Result<void>> => ok(undefined)),
    resendEmailCode: vi.fn(async (): Promise<Result<void>> => ok(undefined)),
    verifyEmailCode: vi.fn(async (): Promise<Result<AuthUser>> => {
      emit(maya);
      return ok(maya);
    }),
    signInWithPassword: vi.fn(async (): Promise<Result<AuthUser>> => ok(maya)),
    updatePassword: vi.fn(async (): Promise<Result<AuthUser>> => ok(maya)),
    uploadAvatar: vi.fn(async (): Promise<Result<AuthUser>> => ok({ ...maya, avatarUrl: "http://x/a.png" })),
    signInWithGitHub: vi.fn(
      () =>
        new Promise<Result<AuthUser>>((resolve) => {
          pendingGitHub = resolve;
        }),
    ),
    cancelPendingGitHub: vi.fn(() => {
      pendingGitHub?.(fail({ kind: "auth", message: "GitHub sign-in was cancelled." }));
      pendingGitHub = null;
    }),
    signOut: vi.fn(async (): Promise<Result<void>> => {
      emit(null);
      return ok(undefined);
    }),
  } satisfies AuthRepository;

  return {
    repo,
    emit,
    reportCallbackError: (f: Failure) => errorListeners.forEach((l) => l(f)),
    finishGitHub: (r: Result<AuthUser>) => {
      pendingGitHub?.(r);
      pendingGitHub = null;
    },
  };
}
