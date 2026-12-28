import { create, type StoreApi, type UseBoundStore } from "zustand";

import type { Failure } from "../../../lib/failure";
import { fail, ok, type Result } from "../../../lib/ipc/result";
import type { AuthUser, AvatarImage, EmailCodePurpose } from "../services/models";
import type { AuthRepository } from "../services/repository";

export type SessionState =
  | { status: "loading"; user: null }
  | { status: "error"; user: null; failure: Failure }
  | { status: "ready"; user: AuthUser | null };

/** What sign-up led to: an open session, or a code to confirm the email first. */
export type SignUpOutcome =
  | { status: "ready"; pictureFailure: Failure | null }
  | { status: "confirmEmail" };

/** Port of `SessionNotifier`. The user is null when signed out. */
export interface SessionStore {
  session: SessionState;
  start: () => void;
  retry: () => void;
  signInWithGitHub: () => Promise<Result<AuthUser>>;
  cancelGitHub: () => void;
  signInWithPassword: (input: { email: string; password: string }) => Promise<Result<AuthUser>>;
  signUp: (input: {
    fullName: string;
    email: string;
    password: string;
    avatar?: AvatarImage | null;
  }) => Promise<Result<SignUpOutcome>>;
  /** The failure of a picture that could not be stored is the success value. */
  completeSignUp: (input: {
    email: string;
    code: string;
    purpose: EmailCodePurpose;
    avatar?: AvatarImage | null;
  }) => Promise<Result<Failure | null>>;
  sendPasswordReset: (email: string) => Promise<Result<void>>;
  resendEmailCode: (input: { email: string; purpose: EmailCodePurpose }) => Promise<Result<void>>;
  resetPassword: (input: { email: string; code: string; password: string }) => Promise<Result<AuthUser>>;
  abandonCode: () => Promise<void>;
  signOut: () => Promise<Result<void>>;
}

export type UseSessionStore = UseBoundStore<StoreApi<SessionStore>>;

export function createSessionStore(repository: AuthRepository): UseSessionStore {
  // True while sign-up or an emailed code started a session that is not ready yet (the
  // picture or the new password is still to be saved). Session changes are ignored
  // meanwhile, so the app does not open halfway.
  let held = false;
  // Codes work once, so a retry after a later step failed must not send it again.
  let codeAccepted = false;
  let unsubscribe: (() => void) | undefined;
  let run = 0;

  const acceptCode = async (input: { email: string; code: string; purpose: EmailCodePurpose }) => {
    const current = repository.currentUser;
    if (codeAccepted && current) return ok(current);
    held = true;
    const result = await repository.verifyEmailCode(input);
    codeAccepted = result.ok;
    if (!result.ok) held = false;
    return result;
  };

  return create<SessionStore>()((set, get) => {
    const setUser = (user: AuthUser | null) => set({ session: { status: "ready", user } });

    const adopt = async (pending: Promise<Result<AuthUser>>) => {
      const result = await pending;
      if (result.ok) setUser(result.value);
      return result;
    };

    const open = (user: AuthUser) => {
      held = false;
      codeAccepted = false;
      setUser(user);
    };

    /** Opens the app for a new account. A picture that cannot be stored never blocks it. */
    const openNewAccount = async (user: AuthUser, avatar?: AvatarImage | null) => {
      const uploaded = avatar ? await repository.uploadAvatar(avatar) : null;
      open(uploaded?.ok ? uploaded.value : user);
      return uploaded && !uploaded.ok ? uploaded.failure : null;
    };

    const load = async () => {
      const mine = ++run;
      set({ session: { status: "loading", user: null } });
      unsubscribe?.();
      unsubscribe = repository.onUserChange((user) => {
        if (held) return;
        if (user) setUser(user);
        else if (get().session.status === "ready" && repository.currentUser === null) setUser(null);
      });
      const restored = await repository.restoreSession();
      if (mine !== run) return;
      if (restored.ok) setUser(repository.currentUser ?? restored.value);
      else set({ session: { status: "error", user: null, failure: restored.failure } });
    };

    return {
      session: { status: "loading", user: null },
      start: () => void load(),
      retry: () => void load(),
      signInWithGitHub: () => adopt(repository.signInWithGitHub()),
      cancelGitHub: () => repository.cancelPendingGitHub(),
      signInWithPassword: (input) => adopt(repository.signInWithPassword(input)),

      async signUp({ avatar, ...details }) {
        held = true;
        const result = await repository.signUp(details);
        if (result.ok && result.value) {
          return ok({ status: "ready", pictureFailure: await openNewAccount(result.value, avatar) });
        }
        held = false;
        return result.ok ? ok({ status: "confirmEmail" }) : result;
      },

      async completeSignUp({ email, code, purpose, avatar }) {
        const ready = await acceptCode({ email, code, purpose });
        if (!ready.ok) return fail(ready.failure);
        return ok(await openNewAccount(ready.value, avatar));
      },

      sendPasswordReset: (email) => repository.sendPasswordReset(email),
      resendEmailCode: (input) => repository.resendEmailCode(input),

      async resetPassword({ email, code, password }) {
        const accepted = await acceptCode({ email, code, purpose: "passwordReset" });
        if (!accepted.ok) return accepted;
        const updated = await repository.updatePassword(password);
        if (updated.ok) open(updated.value);
        return updated;
      },

      // Leaves a code step. If its code was already accepted, that half-finished session is closed.
      async abandonCode() {
        if (!codeAccepted) return;
        await repository.signOut();
        held = false;
        codeAccepted = false;
        setUser(repository.currentUser);
      },

      async signOut() {
        const result = await repository.signOut();
        if (repository.currentUser === null) setUser(null);
        return result;
      },
    };
  });
}
