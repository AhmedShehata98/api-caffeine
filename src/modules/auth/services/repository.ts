import type { Failure } from "../../../lib/failure";
import type { Result } from "../../../lib/ipc/result";
import type { AuthUser, AvatarImage, EmailCodePurpose } from "./models";

/** What the session store needs from Supabase. Services depend on this, not on the SDK. */
export interface AuthRepository {
  readonly currentUser: AuthUser | null;
  restoreSession(): Promise<Result<AuthUser | null>>;
  /** Calls back whenever the session user changes; returns an unsubscribe function. */
  onUserChange(listener: (user: AuthUser | null) => void): () => void;
  /** Failures from a GitHub redirect that no sign-in call is waiting for. Early ones are kept. */
  onCallbackError(listener: (failure: Failure) => void): () => void;
  /** Feeds a `api-caffeine-beta://auth-callback` link from the OS to the pending sign-in. */
  handleCallback(url: URL): Promise<void>;
  /** The user when sign-up opened a session, or null when the server emailed a code to confirm first. */
  signUp(input: { fullName: string; email: string; password: string }): Promise<Result<AuthUser | null>>;
  sendPasswordReset(email: string): Promise<Result<void>>;
  resendEmailCode(input: { email: string; purpose: EmailCodePurpose }): Promise<Result<void>>;
  verifyEmailCode(input: { email: string; code: string; purpose: EmailCodePurpose }): Promise<Result<AuthUser>>;
  signInWithPassword(input: { email: string; password: string }): Promise<Result<AuthUser>>;
  updatePassword(password: string): Promise<Result<AuthUser>>;
  uploadAvatar(image: AvatarImage): Promise<Result<AuthUser>>;
  signInWithGitHub(): Promise<Result<AuthUser>>;
  cancelPendingGitHub(): void;
  signOut(): Promise<Result<void>>;
}

export interface AuthRepositoryOptions {
  /** Opens the system browser. Returns false when it could not. */
  openBrowser(url: string): Promise<boolean>;
}
