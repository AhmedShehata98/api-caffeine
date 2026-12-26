import type { AuthChangeEvent, Session, SupabaseClient } from "@supabase/supabase-js";
import { AuthError } from "@supabase/supabase-js";

import type { Failure } from "../../../lib/failure";
import { fail, ok, type Result } from "../../../lib/ipc/result";
import { authRedirectUrl } from "../../../lib/supabase/client";
import { mapSupabaseError, withTimeout } from "../../../lib/supabase/mapError";
import { mapAuthError, mapEmailAuthError } from "./errors";
import { toAuthUser, type AuthUser, type AvatarImage, type EmailCodePurpose } from "./models";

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
  signUp(input: { fullName: string; email: string; password: string }): Promise<Result<void>>;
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

/** How long to wait for the user to finish in the browser. */
export const browserTimeoutMs = 5 * 60 * 1000;
/** A plain Supabase auth call may take this long before it counts as a network failure. */
const requestTimeoutMs = 20_000;
/** A picture upload can be slower. */
const uploadTimeoutMs = 60_000;
const avatarBucket = "avatars";

const emailTaken: Failure = {
  kind: "auth",
  message: "That email already has an account. Log in instead.",
};

const mimeTypes: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

const otpType = (purpose: EmailCodePurpose) => (purpose === "signUp" ? "signup" : "recovery");

const isExpired = (session: Session | null) =>
  session?.expires_at != null && session.expires_at * 1000 <= Date.now();

export interface AuthRepositoryOptions {
  /** Opens the system browser. Returns false when it could not. */
  openBrowser(url: string): Promise<boolean>;
}

interface Pending {
  resolve(result: Result<AuthUser>): void;
  timer: ReturnType<typeof setTimeout>;
}

export class SupabaseAuthRepository implements AuthRepository {
  private pending: Pending | null = null;
  private readonly callbackListeners = new Set<(failure: Failure) => void>();
  private bufferedErrors: Failure[] = [];
  private user: AuthUser | null = null;

  constructor(
    private readonly client: SupabaseClient,
    private readonly options: AuthRepositoryOptions,
  ) {
    // Keep `currentUser` fresh from the start, like the Flutter listener.
    client.auth.onAuthStateChange((_event, session) => {
      this.user = toAuthUser(session?.user);
    });
  }

  get currentUser(): AuthUser | null {
    return this.user;
  }

  async restoreSession(): Promise<Result<AuthUser | null>> {
    try {
      const first = await withTimeout(this.client.auth.getSession(), requestTimeoutMs);
      let session = first.data.session;
      if (first.error && !session) {
        // GoTrue clears sessions it rejects before reporting the error.
        return first.error instanceof AuthError && !isRetryable(first.error)
          ? ok(null)
          : fail(mapAuthError(first.error));
      }
      if (isExpired(session)) {
        const refreshed = await withTimeout(this.client.auth.refreshSession(), requestTimeoutMs).catch(
          (error: unknown) => ({ data: { session: null }, error }),
        );
        if (refreshed.error) {
          const now = (await this.client.auth.getSession()).data.session;
          if (!now && refreshed.error instanceof AuthError && !isRetryable(refreshed.error)) return ok(null);
          if (!now || isExpired(now)) return fail(mapAuthError(refreshed.error));
          session = now;
        } else {
          session = refreshed.data.session;
        }
      }
      this.user = toAuthUser(session?.user);
      return ok(this.user);
    } catch (error) {
      return fail(mapAuthError(error));
    }
  }

  onUserChange(listener: (user: AuthUser | null) => void): () => void {
    let last: string | undefined;
    const { data } = this.client.auth.onAuthStateChange((event: AuthChangeEvent, session) => {
      // An expired session is not a user change; sign-out always is.
      if (event !== "SIGNED_OUT" && (!session || isExpired(session))) return;
      const user = toAuthUser(session?.user);
      const key = JSON.stringify(user);
      if (key === last) return;
      last = key;
      listener(user);
    });
    return () => data.subscription.unsubscribe();
  }

  onCallbackError(listener: (failure: Failure) => void): () => void {
    this.callbackListeners.add(listener);
    for (const failure of this.bufferedErrors) listener(failure);
    this.bufferedErrors = [];
    return () => this.callbackListeners.delete(listener);
  }

  private reportCallbackError(failure: Failure) {
    if (this.callbackListeners.size === 0) this.bufferedErrors.push(failure);
    for (const listener of this.callbackListeners) listener(failure);
  }

  async handleCallback(url: URL): Promise<void> {
    if (url.host !== "auth-callback") return;
    // Supabase puts the result in the query, and in the fragment for implicit flows.
    const params = new URLSearchParams(url.search);
    for (const [key, value] of new URLSearchParams(url.hash.replace(/^#/, ""))) {
      if (!params.has(key)) params.set(key, value);
    }
    const reason = params.get("error");
    const description = params.get("error_description");
    if (reason || description) {
      const code = params.get("error_code") ?? reason ?? undefined;
      const failure = mapAuthError(new AuthError(description ?? reason ?? "", undefined, code));
      if (this.pending) this.finish(fail(failure));
      else this.reportCallbackError(failure);
      return;
    }
    const code = params.get("code");
    if (!code) return;
    try {
      const { data, error } = await withTimeout(this.client.auth.exchangeCodeForSession(code), requestTimeoutMs);
      if (error) throw error;
      const user = toAuthUser(data.user);
      if (user && !user.isAnonymous) this.finish(ok(user));
    } catch (error) {
      const failure = mapAuthError(error);
      if (this.pending) this.finish(fail(failure));
      else this.reportCallbackError(failure);
    }
  }

  signUp(input: { fullName: string; email: string; password: string }): Promise<Result<void>> {
    return this.guardEmail(async () => {
      const { data, error } = await withTimeout(
        this.client.auth.signUp({
          email: input.email,
          password: input.password,
          options: { data: { full_name: input.fullName } },
        }),
        requestTimeoutMs,
      );
      if (error) throw error;
      // For a registered email Supabase reports success, sends no code and returns
      // a user without identities. Waiting for a code would be a dead end.
      if (data.user?.identities?.length === 0) return fail(emailTaken);
      return ok(undefined);
    });
  }

  sendPasswordReset(email: string): Promise<Result<void>> {
    return this.send(() => this.client.auth.resetPasswordForEmail(email));
  }

  resendEmailCode(input: { email: string; purpose: EmailCodePurpose }): Promise<Result<void>> {
    if (input.purpose === "passwordReset") return this.sendPasswordReset(input.email);
    return this.send(() => this.client.auth.resend({ type: "signup", email: input.email }));
  }

  verifyEmailCode(input: { email: string; code: string; purpose: EmailCodePurpose }): Promise<Result<AuthUser>> {
    return this.fetchUser(async () =>
      (
        await this.client.auth.verifyOtp({
          email: input.email,
          token: input.code,
          type: otpType(input.purpose),
        })
      ),
    );
  }

  signInWithPassword(input: { email: string; password: string }): Promise<Result<AuthUser>> {
    return this.fetchUser(() => this.client.auth.signInWithPassword(input));
  }

  updatePassword(password: string): Promise<Result<AuthUser>> {
    return this.fetchUser(async () => {
      const { data, error } = await this.client.auth.updateUser({ password });
      return { data: { user: data.user }, error };
    });
  }

  async uploadAvatar(image: AvatarImage): Promise<Result<AuthUser>> {
    const userId = this.user?.id ?? (await this.client.auth.getUser()).data.user?.id;
    if (!userId) return fail({ kind: "auth", message: "No active session." });
    const bucket = this.client.storage.from(avatarBucket);
    // A new name per upload, so a replaced picture is never served from cache.
    const path = `${userId}/${Date.now()}.${image.extension}`;
    try {
      const { error } = await withTimeout(
        bucket.upload(path, image.bytes, { contentType: mimeTypes[image.extension] ?? "application/octet-stream" }),
        uploadTimeoutMs,
      );
      if (error) throw error;
    } catch (error) {
      return fail(mapEmailAuthError(error));
    }
    const url = bucket.getPublicUrl(path).data.publicUrl;
    return this.fetchUser(async () => {
      const { data, error } = await this.client.auth.updateUser({ data: { avatar_url: url } });
      return { data: { user: data.user }, error };
    });
  }

  signInWithGitHub(): Promise<Result<AuthUser>> {
    return this.viaBrowser(async () => {
      const { data, error } = await this.client.auth.signInWithOAuth({
        provider: "github",
        options: { redirectTo: authRedirectUrl, skipBrowserRedirect: true },
      });
      if (error) throw error;
      return data.url;
    });
  }

  cancelPendingGitHub(): void {
    this.finish(fail({ kind: "auth", message: "GitHub sign-in was cancelled." }));
  }

  async signOut(): Promise<Result<void>> {
    try {
      const { error } = await withTimeout(this.client.auth.signOut(), requestTimeoutMs);
      if (error) throw error;
      this.user = null;
      return ok(undefined);
    } catch (error) {
      return fail(mapAuthError(error));
    }
  }

  /** Runs an email call whose answer carries nothing the app needs. */
  private send(call: () => PromiseLike<{ error: unknown }>): Promise<Result<void>> {
    return this.guardEmail(async () => {
      const { error } = await withTimeout(call(), requestTimeoutMs);
      if (error) throw error;
      return ok(undefined);
    });
  }

  private async guardEmail<T>(run: () => Promise<Result<T>>): Promise<Result<T>> {
    try {
      return await run();
    } catch (error) {
      return fail(mapEmailAuthError(error));
    }
  }

  /** Runs an email or password call that answers with the session user. */
  private async fetchUser(
    call: () => PromiseLike<{ data: { user: Parameters<typeof toAuthUser>[0] }; error: unknown }>,
  ): Promise<Result<AuthUser>> {
    return this.guardEmail(async () => {
      const { data, error } = await withTimeout(call(), requestTimeoutMs);
      if (error) throw error;
      const user = toAuthUser(data.user);
      return user ? ok(user) : fail({ kind: "unexpected", message: "Something went wrong." });
    });
  }

  /** Opens the browser, then waits for the deep link that returns the code. */
  private async viaBrowser(start: () => Promise<string>): Promise<Result<AuthUser>> {
    this.cancelPendingGitHub();
    const result = new Promise<Result<AuthUser>>((resolve) => {
      const timer = setTimeout(
        () => this.finish(fail({ kind: "auth", message: "GitHub sign-in timed out. Try again." })),
        browserTimeoutMs,
      );
      this.pending = { resolve, timer };
    });
    try {
      const url = await start();
      if (!(await this.options.openBrowser(url))) {
        this.finish(fail({ kind: "auth", message: "Could not open your browser." }));
      }
    } catch (error) {
      this.finish(fail(mapAuthError(error)));
    }
    return result;
  }

  private finish(result: Result<AuthUser>): void {
    const pending = this.pending;
    this.pending = null;
    if (!pending) return;
    clearTimeout(pending.timer);
    pending.resolve(result);
  }
}

function isRetryable(error: AuthError): boolean {
  return mapSupabaseError(error).kind === "network";
}
